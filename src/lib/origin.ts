// Blocks form posts from other websites. This is Astro's own "checkOrigin" rule, moved here so the
// pickup API can be left out of it: the Resume Helper on Nancy's laptop is a script, not a browser,
// so it sends no Origin header. The pickup routes are protected by their bearer token instead
// (src/lib/pickup.ts), which a browser never adds by itself, so another site can't use them.
const formTypes = ["application/x-www-form-urlencoded", "multipart/form-data", "text/plain"];
const safeMethods = ["GET", "HEAD", "OPTIONS"];

export const isPickupApi = (pathname: string) => pathname === "/api/pickup" || pathname === "/api/pickup/" || pathname.startsWith("/api/pickup/file");

// PayPal's servers post here when a client pays, with no Origin header. Safe to leave out: every notice is
// checked with PayPal itself before anything happens (verifyIpn in src/lib/paypal.ts).
export const isPaypalNotice = (pathname: string) => pathname === "/api/paypal-ipn" || pathname === "/api/paypal-ipn/";

/** True when this request looks like a form submitted from another site and should get a 403. */
export function crossSiteBlocked(request: Request, url: URL): boolean {
  if (safeMethods.includes(request.method) || isPickupApi(url.pathname) || isPaypalNotice(url.pathname)) return false;
  if (request.headers.get("origin") === url.origin) return false;
  const type = request.headers.get("content-type");
  // With a content type, only form-like ones are checked (JSON from another site can't be sent by a plain form).
  return type ? formTypes.some((t) => type.toLowerCase().includes(t)) : true;
}
