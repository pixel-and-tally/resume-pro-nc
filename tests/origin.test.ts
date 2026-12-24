import { describe, expect, it } from "vitest";
import { crossSiteBlocked } from "../src/lib/origin";

const blocked = (method: string, path: string, headers: Record<string, string> = {}) => {
  const url = new URL(`https://site.test${path}`);
  return crossSiteBlocked(new Request(url, { method, headers }), url);
};

describe("cross-site form check", () => {
  it("lets pages and reads through", () => {
    expect(blocked("GET", "/order/")).toBe(false);
    expect(blocked("HEAD", "/order/")).toBe(false);
  });

  it("blocks form posts from another site or with no origin, and allows our own", () => {
    const form = { "content-type": "multipart/form-data; boundary=x" };
    expect(blocked("POST", "/api/order", { ...form, origin: "https://evil.test" })).toBe(true);
    expect(blocked("POST", "/api/order", form)).toBe(true);
    expect(blocked("POST", "/api/order", { ...form, origin: "https://site.test" })).toBe(false);
    expect(blocked("POST", "/admin/login", { "content-type": "application/x-www-form-urlencoded" })).toBe(true);
  });

  it("blocks body-less writes with no origin, but not JSON", () => {
    expect(blocked("DELETE", "/admin/orders/x")).toBe(true);
    expect(blocked("POST", "/api/x", { "content-type": "application/json" })).toBe(false);
  });

  it("leaves the token-protected pickup API alone, and nothing else", () => {
    expect(blocked("DELETE", "/api/pickup/file?id=a%2Fb")).toBe(false);
    expect(blocked("DELETE", "/api/pickup/file?id=a%2Fb", { origin: "https://evil.test" })).toBe(false);
    expect(blocked("POST", "/api/pickups", { "content-type": "text/plain" })).toBe(true);
  });
});

describe("PayPal payment notices", () => {
  it("lets PayPal post to the site, with or without an Origin header", () => {
    for (const path of ["/api/paypal-ipn", "/api/paypal-ipn/"])
      for (const origin of [undefined, "https://www.paypal.com"]) {
        const url = new URL(`https://www.resume-pro.com${path}`);
        const headers = { "content-type": "application/x-www-form-urlencoded", ...(origin ? { origin } : {}) };
        expect(crossSiteBlocked(new Request(url, { method: "POST", headers }), url)).toBe(false);
      }
  });

  it("still blocks other addresses", () => {
    const url = new URL("https://www.resume-pro.com/api/paypal-ipn-other");
    expect(crossSiteBlocked(new Request(url, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" } }), url)).toBe(true);
  });
});
