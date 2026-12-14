import { defineMiddleware } from "astro:middleware";
import type { APIContext, MiddlewareNext } from "astro";
import { crossSiteBlocked } from "./lib/origin";
import { loadSettings } from "./lib/settings";
import { brandForHost, withBrand } from "./lib/brand";

// Every page runs in the Worker so what Nancy saves in Settings (phones, prices,
// hours...) shows up right away. public/_headers only covers files, so pages get
// the same safety headers here.
const safety = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "X-Frame-Options": "SAMEORIGIN",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
};

export const onRequest = defineMiddleware(async (ctx, next) => {
  if (ctx.isPrerendered) return next();
  const brand = brandForHost(ctx.url.hostname);
  if (brand === "nc") return handle(ctx, next);
  // resume-pro.com: render the whole page inside the brand, so site.ts answers as
  // Brenda's site even while other requests run in the same Worker.
  // The dashboard lives on resumepronc.com only: under Brenda's brand its Settings
  // page would show (and could save) her contact details as Nancy's.
  if (ctx.url.pathname.startsWith("/admin")) return ctx.redirect(`https://www.resumepronc.com${ctx.url.pathname}${ctx.url.search}`, 302);
  return withBrand(brand, async () => {
    const res = await handle(ctx, next);
    if (!res.headers.get("content-type")?.includes("text/html")) return res;
    return new Response(await res.text(), res);
  });
});

const handle = async (ctx: APIContext, next: MiddlewareNext): Promise<Response> => {
  // Astro's checkOrigin is off (astro.config.mjs) so this can leave the token-protected pickup API out of it.
  if (crossSiteBlocked(ctx.request, ctx.url)) return new Response(`Cross-site ${ctx.request.method} form submissions are forbidden`, { status: 403 });
  await loadSettings();
  const res = await next();
  try {
    for (const [k, v] of Object.entries(safety)) if (!res.headers.has(k)) res.headers.set(k, v);
    if (ctx.url.pathname.startsWith("/admin")) {
      res.headers.set("Cache-Control", "private, no-store");
      res.headers.set("X-Robots-Tag", "noindex, nofollow");
    }
  } catch {
    // Some responses (file downloads) have fixed headers; leave them be.
  }
  return res;
};
