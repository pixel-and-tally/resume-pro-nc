// Two storefronts, one Worker: resumepronc.com (Nancy) and resume-pro.com
// (Brenda's name, photo and contact details). The request's host picks the brand;
// src/site.ts reads it so every page, form email and client email shows the
// right name. Orders from both land in Nancy's one dashboard, tagged by brand.
import { AsyncLocalStorage } from "node:async_hooks";

export type BrandId = "nc" | "pro";

const hosts: Record<string, BrandId> = {
  "resume-pro.com": "pro",
  "www.resume-pro.com": "pro",
  // Local preview: http://resume-pro.localhost:4321
  "resume-pro.localhost": "pro",
};

export const brandForHost = (host: string): BrandId => hosts[host.toLowerCase()] ?? "nc";

const store = new AsyncLocalStorage<BrandId>();

/** The brand of the request (or dashboard action) being handled; resumepronc.com when none. */
export const currentBrand = (): BrandId => store.getStore() ?? "nc";

/** Runs fn with the given brand, so site.ts values inside it are that brand's. */
export const withBrand = <T>(brand: BrandId | undefined, fn: () => T): T => store.run(brand ?? "nc", fn);

/**
 * The December 2026 wording and questionnaire-only order form. On resume-pro.com
 * first; once it's approved there, make this return true (and then drop the old
 * wording) to bring it to resumepronc.com too.
 */
export const refreshed = (): boolean => currentBrand() === "pro";

/** Shown in Nancy's dashboard and on her notification emails. */
export const brandLabel = (brand: BrandId | undefined) => (brand === "pro" ? "resume-pro.com" : "");
