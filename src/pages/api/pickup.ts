// GET /api/pickup: the files waiting for the Resume Helper on Nancy's laptop, oldest first.
// Needs the header "Authorization: Bearer <PICKUP_TOKEN>". See src/lib/pickup.ts.
import type { APIContext } from "astro";
import { guard, listPickup } from "../../lib/pickup";
import { store } from "../../lib/store";

export const prerender = false;

export async function GET({ request }: APIContext) {
  return guard(request) ?? (await listPickup(store()));
}

export const ALL = () => new Response(null, { status: 405, headers: { Allow: "GET" } });
