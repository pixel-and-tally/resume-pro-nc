// The "pickup" for the Resume Helper on Nancy's laptop. When an order comes in, its intake file,
// the client's name and their uploaded resume wait here under pickup/<order id>/. The laptop
// lists them, downloads each, then deletes it. Nothing else is stored here: no email, phone,
// address or payment details. Files delete themselves after 30 days if the laptop never comes.
//
// Kept in the same Workers KV namespace as the dashboard (the files are at most a few MB, so no
// extra service to set up), under their own prefix.
import { createHash, timingSafeEqual } from "node:crypto";
import { buildIntake, clientTag } from "./intake";
import type { OrderValue } from "./forms";
import { callerOf, count, record } from "./ratelimit";
import type { Store } from "./store";

export const pickupPrefix = "pickup/";
export const pickupDays = 30;
const failWindowMs = 10 * 60_000;
const maxFailures = 10;

const sha = (s: string) => createHash("sha256").update(s).digest();

export const pickupToken = () => process.env.PICKUP_TOKEN ?? "";

/** Compares in constant time. An unset token never matches. */
export function tokenMatches(given: string, expected: string): boolean {
  if (!expected) return false;
  return timingSafeEqual(sha(given), sha(expected));
}

const bearer = (request: Request) => /^Bearer\s+(.+)$/i.exec(request.headers.get("authorization") ?? "")?.[1]?.trim() ?? "";

const deny = (status: number, headers: Record<string, string> = {}) =>
  new Response(null, { status, headers: { "Cache-Control": "no-store", ...headers } });

/** Returns a response to send back when the caller isn't allowed in, or null when they are. */
export function guard(request: Request): Response | null {
  const caller = `pickup:${callerOf(request)}`;
  if (count(caller, failWindowMs) >= maxFailures) return deny(429, { "Retry-After": "600" });
  if (tokenMatches(bearer(request), pickupToken())) return null;
  if (!pickupToken()) console.error("Pickup: PICKUP_TOKEN is not set, so every request is refused");
  record(caller, failWindowMs);
  return deny(401, { "WWW-Authenticate": "Bearer" });
}

/** An id looks like "<order id>/<file name>". Anything that could climb out of pickup/ is refused. */
export function keyFor(id: string | null): string | null {
  if (!id || id.length > 300) return null;
  if (id.includes("..") || id.includes("\\") || /[\u0000-\u001f]/.test(id) || id.startsWith("/")) return null;
  if (!/^[^/]+\/[^/]+$/.test(id)) return null;
  return pickupPrefix + id;
}

const withoutPrefix = (key: string) => key.slice(pickupPrefix.length);
const tagOfFile = (name: string) => name.replace(/ - (intake\.md|name\.txt|current resume\..*)$/, "");

/** Puts one order's files in the pickup. Returns the names used. */
export async function storePickup(s: Store, orderId: string, v: OrderValue, now: Date): Promise<string[]> {
  // Two different clients waiting with the same "Sarah J" get "Sarah J 2", "Sarah J 3"...
  const waiting = await s.listFiles(pickupPrefix);
  const taken = new Set(waiting.filter((f) => !withoutPrefix(f.key).startsWith(`${orderId}/`)).map((f) => tagOfFile(withoutPrefix(f.key).split("/")[1] ?? "")));
  const base = clientTag(v.firstName, v.lastName);
  let tag = base;
  for (let n = 2; taken.has(tag); n++) tag = `${base} ${n}`;

  const intake = buildIntake(v, now, tag);
  const enc = new TextEncoder();
  const ttl = pickupDays * 86_400;
  const put = async (filename: string, data: ArrayBuffer | Uint8Array, type: string) => {
    const buf = data instanceof Uint8Array ? (data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer) : data;
    await s.setFile(`${pickupPrefix}${orderId}/${filename}`, { data: buf, type, filename }, { ttl });
  };

  // The intake file goes in last. It is the one the laptop acts on, so when it shows up in the
  // list, the name and the resume are already there.
  const names: string[] = [];
  if (v.resume) {
    const ext = (v.resume.name.match(/\.[A-Za-z0-9]{1,8}$/)?.[0] ?? "").toLowerCase();
    const filename = `${tag} - current resume${ext}`;
    await put(filename, await v.resume.arrayBuffer(), "application/octet-stream");
    names.push(filename);
  }
  // The full name stays on the laptop, which uses it to hide that name from the AI.
  await put(`${tag} - name.txt`, enc.encode(`${v.firstName} ${v.lastName}`.trim()), "text/plain");
  names.push(`${tag} - name.txt`);
  await put(intake.filename, enc.encode(intake.text), "text/markdown");
  names.push(intake.filename);
  return names;
}

const noStore = { "Cache-Control": "no-store" };

/** GET /api/pickup */
export async function listPickup(s: Store): Promise<Response> {
  const files = (await s.listFiles(pickupPrefix)).map((f) => {
    const id = withoutPrefix(f.key);
    return { id, name: id.split("/")[1] ?? id, size: f.size };
  });
  return Response.json({ files }, { headers: noStore });
}

/** GET /api/pickup/file?id=... */
export async function readPickup(s: Store, id: string | null): Promise<Response> {
  const key = keyFor(id);
  if (!key) return deny(400);
  const file = await s.getFile(key);
  if (!file) return deny(404);
  return new Response(file.data, { headers: { "Content-Type": "application/octet-stream", "Content-Length": String(file.data.byteLength), ...noStore } });
}

/** DELETE /api/pickup/file?id=... (deleting a file that is already gone is fine, so the laptop can retry) */
export async function removePickup(s: Store, id: string | null): Promise<Response> {
  const key = keyFor(id);
  if (!key) return deny(400);
  await s.deleteFile(key);
  return deny(204);
}
