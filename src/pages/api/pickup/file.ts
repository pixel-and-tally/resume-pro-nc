// GET /api/pickup/file?id=...    downloads one waiting file.
// DELETE /api/pickup/file?id=... removes it (the laptop does this after it has saved the file).
// Same bearer token as /api/pickup. See src/lib/pickup.ts.
import type { APIContext } from "astro";
import { guard, readPickup, removePickup } from "../../../lib/pickup";
import { store } from "../../../lib/store";

export const prerender = false;

export async function GET({ request, url }: APIContext) {
  return guard(request) ?? (await readPickup(store(), url.searchParams.get("id")));
}

export async function DELETE({ request, url }: APIContext) {
  return guard(request) ?? (await removePickup(store(), url.searchParams.get("id")));
}

export const ALL = () => new Response(null, { status: 405, headers: { Allow: "GET, DELETE" } });
