// resume-pro.com: the same site under Brenda Burtch's name, served by the same Worker.
// The host picks the brand; orders land in Nancy's one dashboard, tagged.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { brandForHost, withBrand } from "../src/lib/brand";
import { clientQuotes, services, site } from "../src/site";
import { finalEmail, paidEmail } from "../src/lib/client-mail";
import type { OrderRecord } from "../src/lib/records";
import { POST } from "../src/pages/api/order";
import { resetLimits } from "../src/lib/ratelimit";
import { memoryStore, useStore, type Store } from "../src/lib/store";
import { validOrder } from "./helpers/order-form";

describe("brand by host", () => {
  it("is resume-pro.com only on its own hosts", () => {
    expect(brandForHost("resume-pro.com")).toBe("pro");
    expect(brandForHost("WWW.Resume-Pro.com")).toBe("pro");
    expect(brandForHost("resume-pro.localhost")).toBe("pro");
    expect(brandForHost("www.resumepronc.com")).toBe("nc");
    expect(brandForHost("resume-pro-nc.blake-499.workers.dev")).toBe("nc");
  });
});

describe("site facts per brand", () => {
  it("are Brenda's on resume-pro.com and Nancy's otherwise", () => {
    expect(site.owner).toBe("Nancy Turner");
    withBrand("pro", () => {
      expect(site.owner).toBe("Brenda Burtch");
      expect(site.firstName).toBe("Brenda");
      expect(site.name).toBe("Resume Pro");
      expect(site.email).toBe("Brenda@Resume-Pro.com");
      expect(site.phones.map((p) => p.number)).toEqual(["904-419-9881"]);
      expect(site.url).toBe("https://www.resume-pro.com");
      expect(site.video).toBe("vTJqWtZnO4Q");
      // Shared: same PayPal account and the same prices.
      expect(site.paypalEmail).toBe("ncturner109@gmail.com");
    });
    expect(site.email).toBe("Nancy@ResumeProNC.com");
  });
  it("share one price list", () => {
    const nc = services.map((s) => s.price);
    expect(withBrand("pro", () => services.map((s) => s.price))).toEqual(nc);
  });
  it("never show Nancy's reviews under Brenda's name", () => {
    expect(clientQuotes().length).toBeGreaterThan(0);
    expect(withBrand("pro", () => clientQuotes())).toEqual([]);
  });
});

const order = (brand?: "pro") =>
  ({ id: "o1", name: "Sam Lee", email: "sam@example.com", total: 250, lines: [{ id: "professional", name: "Professional Resume", price: 250 }], ...(brand ? { brand } : {}) }) as unknown as OrderRecord;

describe("client emails from the dashboard", () => {
  it("are signed by Brenda, with replies to her, for resume-pro.com orders", () => {
    const e = paidEmail(order("pro"), "nancy@example.com");
    expect(e.replyTo).toBe("Brenda@Resume-Pro.com");
    expect(e.text).toContain("Brenda Burtch");
    expect(e.text).toContain("904-419-9881");
    expect(e.text).not.toContain("Nancy");
    expect(e.text).not.toContain("704-998-1088");
  });
  it("stay Nancy's for resumepronc.com orders", () => {
    const e = paidEmail(order(), "nancy@example.com");
    expect(e.replyTo).toBe("nancy@example.com");
    expect(e.text).toContain("Nancy Turner");
  });
  it("leave out Nancy's Google review link on resume-pro.com orders", () => {
    const url = "https://g.page/r/nancy-review";
    expect(finalEmail(order(), "n@x.com", "", [], url).text).toContain(url);
    expect(finalEmail(order("pro"), "n@x.com", "", [], url).text).not.toContain(url);
  });
});

describe("an order placed on resume-pro.com", () => {
  type Sent = { to: string[]; subject: string; text: string };
  let sent: Sent[];
  let s: Store;
  const post = () =>
    (POST as unknown as (c: unknown) => Promise<Response>)({
      request: new Request("https://www.resume-pro.com/api/order", { method: "POST", body: validOrder(), headers: { accept: "application/json" } }),
      redirect: (to: string) => new Response(null, { status: 303, headers: { location: to } }),
    });
  const orders = async () => Promise.all((await s.listKeys("order/")).map((k) => s.getJSON<OrderRecord>(k)));

  beforeEach(() => {
    sent = [];
    s = memoryStore();
    useStore(s);
    resetLimits();
    process.env.RESEND_API_KEY = "re_test";
    process.env.CONTACT_TO_EMAIL = "nancy@example.test";
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: { body: string }) => {
        sent.push(JSON.parse(init.body));
        return new Response("{}", { status: 200 });
      }),
    );
    vi.spyOn(console, "error").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("lands in Nancy's dashboard tagged, with a tagged email to her", async () => {
    expect((await withBrand("pro", post)).status).toBe(200);
    const [o] = await orders();
    expect(o?.brand).toBe("pro");
    const toNancy = sent.find((m) => m.to[0] === "nancy@example.test")!;
    expect(toNancy.subject.startsWith("[resume-pro.com] New order:")).toBe(true);
    const toClient = sent.find((m) => m.to[0] !== "nancy@example.test")!;
    expect(toClient.text).toContain("Brenda Burtch");
    expect(toClient.text).not.toContain("Nancy");
  });
  it("is the only kind that gets a brand", async () => {
    expect((await post()).status).toBe(200);
    const [o] = await orders();
    expect(o && "brand" in o).toBe(false);
    expect(sent.find((m) => m.to[0] === "nancy@example.test")!.subject.startsWith("New order:")).toBe(true);
  });
});
