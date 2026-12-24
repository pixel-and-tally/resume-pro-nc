// resume-pro.com: the same site under Brenda Burtch's name, served by the same Worker.
// The host picks the brand; orders land in Nancy's one dashboard, tagged.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { brandForHost, withBrand } from "../src/lib/brand";
import { clientQuotes, currentFaqs, currentSteps, orderLabel, services, site } from "../src/site";
import { agenda } from "../src/lib/desk";
import type { SendConfig } from "../src/lib/mail";
import { runMorning } from "../src/lib/morning";
import { finalEmail, paidEmail, paymentLinkEmail } from "../src/lib/client-mail";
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

describe("sender name on client emails", () => {
  it("is Resume Pro for resume-pro.com orders, also from the dashboard, and unchanged for resumepronc.com", () => {
    const order = { name: "Ann Lee", lines: [{ name: "Professional Resume" }], total: 100 } as unknown as OrderRecord;
    expect(paymentLinkEmail({ ...order, brand: "pro" }, "nancy@example.test", "https://x").fromName).toBe("Resume Pro");
    expect(paymentLinkEmail(order, "nancy@example.test", "https://x").fromName).toBeUndefined();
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

describe("the refreshed wording", () => {
  const all = () => JSON.stringify([currentSteps(), currentFaqs(), orderLabel(), services]);
  it("shows on resume-pro.com", () => {
    const pro = withBrand("pro", all);
    for (const s of ["Questionnaire Form", "Receive your final documents", "securing an interview", "Venmo", "(depending on schedule)", "Fill out the questionnaire so", "will accommodate", "and/or LinkedIn", '"Management or supervisory experience"']) {
      expect(pro).toContain(s.replace(/^"|"$/g, ""));
    }
    // Every refreshed answer matched a question.
    const nc = currentFaqs();
    expect(withBrand("pro", currentFaqs).filter((f, i) => f.a !== nc[i].a)).toHaveLength(6);
  });
  it("leaves resumepronc.com as it was", () => {
    expect(orderLabel()).toBe("Start an order");
    expect(all()).not.toContain("Venmo");
    expect(all()).toContain("Pay to get on my schedule");
  });
});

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
    const res = await withBrand("pro", post);
    expect(res.status).toBe(200);
    // No checkout: the just the thank-you page.
    expect(((await res.json()) as { next: string }).next).toBe("/thanks/?form=questionnaire");
    const [o] = await orders();
    expect(o?.brand).toBe("pro");
    const toNancy = sent.find((m) => m.to[0] === "nancy@example.test")!;
    expect(toNancy.subject.startsWith("[resume-pro.com] New order:")).toBe(true);
    const toClient = sent.find((m) => m.to[0] !== "nancy@example.test")!;
    expect(toClient.text).toContain("Brenda Burtch");
    expect(toClient.text).not.toMatch(/paypal|payment|total|\$/i);
    expect(o?.paymentLink).toBe("to-send");
    expect(toNancy.text).toContain("send the payment link");
    const link = paymentLinkEmail(o!, "nancy@example.test", "https://www.paypal.com/x");
    expect(link.text).toContain("https://www.paypal.com/x");
    expect(link.text).toContain("Brenda Burtch");
    // Nancy is told to get in touch right away, in Brenda's name.
    const [task] = agenda([o!], [], new Date());
    expect(task.title).toContain("then send the payment link");
    expect(task.text).toContain("Brenda with Resume Pro.");
    // Nothing about payment goes out on its own, even weeks later.
    const auto: string[] = [];
    await runMorning({ store: s, mail: { apiKey: "x", to: "nancy@example.test", from: "x" } as SendConfig, now: new Date(Date.now() + 20 * 86_400_000), siteUrl: "https://x", dashboardUrl: "https://x/admin/", paypalEmail: "p@x.com", nancy: "nancy@example.test", autoReminderDays: 3, send: async (_e, _c, to) => void auto.push(to) });
    expect(auto).toEqual(["nancy@example.test"]);
    expect(toClient.text).not.toContain("Nancy");
  });
  it("is the only kind that gets a brand", async () => {
    const res = await post();
    expect(res.status).toBe(200);
    expect(((await res.json()) as { next: string }).next).toContain("paypal.com");
    const [o] = await orders();
    expect(o && "brand" in o).toBe(false);
    expect(sent.find((m) => m.to[0] === "nancy@example.test")!.subject.startsWith("New order:")).toBe(true);
  });
});
