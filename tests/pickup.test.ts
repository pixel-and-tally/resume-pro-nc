import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET as list } from "../src/pages/api/pickup";
import { DELETE as remove, GET as download } from "../src/pages/api/pickup/file";
import { parseOrder } from "../src/lib/forms";
import { keyFor, pickupDays, storePickup, tokenMatches } from "../src/lib/pickup";
import { resetLimits } from "../src/lib/ratelimit";
import { memoryStore, useStore, type Store } from "../src/lib/store";
import { services } from "../src/site";
import { sarahForm } from "./helpers/sarah";
import { validOrder } from "./helpers/order-form";

const TOKEN = "test-token-0123456789-abcdefghijklmnopqrstuvwxyz";
const BASE = "https://example.test";
const now = new Date("2026-12-10T15:00:00Z");

const order = (form: FormData) => {
  const r = parseOrder(form, services);
  if (!r.ok) throw new Error(`invalid: ${JSON.stringify(r)}`);
  return r.value;
};
const call = (fn: (c: never) => Promise<Response> | Response, path: string, init: RequestInit & { token?: string | null } = {}) => {
  const headers = new Headers(init.headers);
  if (init.token !== null) headers.set("authorization", `Bearer ${init.token ?? TOKEN}`);
  const request = new Request(`${BASE}${path}`, { ...init, headers });
  return fn({ request, url: new URL(request.url) } as never);
};
const fileUrl = (id: string) => `/api/pickup/file?id=${encodeURIComponent(id)}`;

let s: Store;
beforeEach(() => {
  s = memoryStore();
  useStore(s);
  resetLimits();
  process.env.PICKUP_TOKEN = TOKEN;
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  delete process.env.PICKUP_TOKEN;
});

describe("what goes in the pickup", () => {
  it("stores the intake file, the name and the resume, and nothing else", async () => {
    const names = await storePickup(s, "2026-12-10-abc123", order(sarahForm()), now);
    expect(names.sort()).toEqual(["Sarah J - current resume.docx", "Sarah J - intake.md", "Sarah J - name.txt"]);
    const keys = (await s.listFiles("pickup/")).map((f) => f.key);
    expect(keys.sort()).toEqual(names.map((n) => `pickup/2026-12-10-abc123/${n}`));

    const read = async (n: string) => new TextDecoder().decode((await s.getFile(`pickup/2026-12-10-abc123/${n}`))!.data);
    expect(await read("Sarah J - name.txt")).toBe("Sarah Johnson");
    expect(await read("Sarah J - current resume.docx")).toBe("resume bytes");
    const intake = await read("Sarah J - intake.md");
    expect(intake).toContain("# Sarah J. - intake");
    expect(intake).not.toMatch(/johnson|@|555/i);
    // Nothing else is kept next to it: no email, phone, address or payment details.
    const all = (await Promise.all(names.map(read))).join("\n");
    expect(all).not.toMatch(/sarah\.johnson@|\(303\)|4821|80203|paypal/i);
  });

  it("has no resume file when none was uploaded", async () => {
    const names = await storePickup(s, "2026-12-10-abc123", order(validOrder()), now);
    expect(names.sort()).toEqual(["Sam L - intake.md", "Sam L - name.txt"]);
  });

  it("numbers a second client with the same first name and initial who is waiting at the same time", async () => {
    await storePickup(s, "2026-12-10-aaaaaa", order(validOrder()), now);
    const second = await storePickup(s, "2026-12-10-bbbbbb", order(validOrder({ lastName: "Lopez", email: "other@example.com" })), now);
    expect(second.sort()).toEqual(["Sam L 2 - intake.md", "Sam L 2 - name.txt"]);
    const third = await storePickup(s, "2026-12-10-cccccc", order(validOrder()), now);
    expect(third).toContain("Sam L 3 - intake.md");
  });

  it("deletes itself after 30 days if the laptop never picks it up", async () => {
    expect(pickupDays).toBe(30);
    vi.useFakeTimers();
    vi.setSystemTime(now);
    await storePickup(s, "2026-12-10-abc123", order(validOrder()), now);
    vi.setSystemTime(new Date(now.getTime() + 29 * 86_400_000));
    expect(await s.listFiles("pickup/")).toHaveLength(2);
    vi.setSystemTime(new Date(now.getTime() + 31 * 86_400_000));
    expect(await s.listFiles("pickup/")).toHaveLength(0);
  });
});

describe("the endpoints the laptop uses", () => {
  it("lists, downloads and deletes, and ends up empty", async () => {
    await storePickup(s, "2026-12-10-aaaaaa", order(sarahForm()), now);
    await storePickup(s, "2026-12-10-bbbbbb", order(validOrder()), new Date(now.getTime() + 1000));

    const res = await call(list as never, "/api/pickup");
    expect(res.status).toBe(200);
    const { files } = (await res.json()) as { files: { id: string; name: string; size: number }[] };
    // Sarah's order first (oldest), then Sam's. The intake file is the last one saved for each.
    expect(files.map((f) => f.id.split("/")[0])).toEqual(Array(3).fill("2026-12-10-aaaaaa").concat(Array(2).fill("2026-12-10-bbbbbb")));
    expect(files.map((f) => f.name).sort()).toEqual(["Sam L - intake.md", "Sam L - name.txt", "Sarah J - current resume.docx", "Sarah J - intake.md", "Sarah J - name.txt"]);
    expect(files.find((f) => f.name === "Sarah J - name.txt")).toMatchObject({ id: "2026-12-10-aaaaaa/Sarah J - name.txt", size: "Sarah Johnson".length });

    for (const f of files) {
      const got = await call(download as never, fileUrl(f.id));
      expect(got.status).toBe(200);
      expect(got.headers.get("content-type")).toBe("application/octet-stream");
      expect((await got.arrayBuffer()).byteLength).toBe(f.size);
      expect((await call(remove as never, fileUrl(f.id), { method: "DELETE" })).status).toBe(204);
    }
    expect(await (await call(list as never, "/api/pickup")).json()).toEqual({ files: [] });
  });

  it("lists oldest first", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-10T10:00:00Z"));
    await storePickup(s, "2026-12-10-zzzzzz", order(validOrder()), now);
    vi.setSystemTime(new Date("2026-12-10T11:00:00Z"));
    await storePickup(s, "2026-12-10-aaaaaa", order(validOrder({ firstName: "Ann" })), now);
    const { files } = (await (await call(list as never, "/api/pickup")).json()) as { files: { id: string }[] };
    expect(files[0].id.startsWith("2026-12-10-zzzzzz/")).toBe(true);
    expect(files.at(-1)!.id.startsWith("2026-12-10-aaaaaa/")).toBe(true);
  });

  it("refuses everything without the token (401), with a wrong one, or when no token is set", async () => {
    await storePickup(s, "2026-12-10-aaaaaa", order(validOrder()), now);
    const id = "2026-12-10-aaaaaa/Sam L - intake.md";
    for (const token of [null, "wrong", "", TOKEN + "x"]) {
      resetLimits(); // (the guess limiter has its own test below)
      expect((await call(list as never, "/api/pickup", { token })).status, String(token)).toBe(401);
      expect((await call(download as never, fileUrl(id), { token })).status).toBe(401);
      expect((await call(remove as never, fileUrl(id), { method: "DELETE", token })).status).toBe(401);
    }
    expect((await s.listFiles("pickup/")).length).toBe(2); // nothing was deleted
    delete process.env.PICKUP_TOKEN;
    expect((await call(list as never, "/api/pickup", { token: "" })).status).toBe(401);
    expect((await call(list as never, "/api/pickup", { token: "undefined" })).status).toBe(401);
  });

  it("slows down someone who keeps guessing", async () => {
    for (let i = 0; i < 10; i++) expect((await call(list as never, "/api/pickup", { token: `guess${i}` })).status).toBe(401);
    expect((await call(list as never, "/api/pickup", { token: "guess11" })).status).toBe(429);
    expect((await call(list as never, "/api/pickup")).status).toBe(429); // even the right one, until the window passes
  });

  it("rejects an id that tries to climb out of pickup/ with 400, and says 404 for a missing file", async () => {
    for (const id of ["../something", "2026-12-10-aaaaaa/../../order/x", "..", "a/b/c", "/etc/passwd", "x\\y", "", "nofolder"]) {
      expect((await call(download as never, fileUrl(id))).status, id).toBe(400);
      expect((await call(remove as never, fileUrl(id), { method: "DELETE" })).status, id).toBe(400);
    }
    expect((await call(download as never, "/api/pickup/file")).status).toBe(400); // no id at all
    expect((await call(download as never, "/api/pickup/file?id=%2e%2e%2fsecret")).status).toBe(400); // encoded ../
    expect((await call(download as never, fileUrl("2026-12-10-aaaaaa/missing.md"))).status).toBe(404);
  });

  it("never serves anything outside pickup/", async () => {
    await s.setJSON("order/2026-12-10-aaaaaa", { name: "private" });
    await s.setFile("file/2026-12-10-aaaaaa/resume.pdf", { data: new TextEncoder().encode("x").buffer as ArrayBuffer, type: "x", filename: "resume.pdf" });
    expect(keyFor("2026-12-10-aaaaaa/resume.pdf")).toBe("pickup/2026-12-10-aaaaaa/resume.pdf");
    expect((await call(download as never, fileUrl("file/2026-12-10-aaaaaa"))).status).toBe(404);
    expect(await (await call(list as never, "/api/pickup")).json()).toEqual({ files: [] });
  });

  it("compares the token without leaking its length", () => {
    expect(tokenMatches(TOKEN, TOKEN)).toBe(true);
    expect(tokenMatches("", "")).toBe(false);
    expect(tokenMatches("a", TOKEN)).toBe(false);
  });
});
