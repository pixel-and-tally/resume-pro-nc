import { describe, expect, it, vi } from "vitest";
import { contactEmail, orderEmail, send } from "../src/lib/mail";
import { questionnaireReceived } from "../src/lib/client-mail";
import { parseOrder } from "../src/lib/forms";
import type { Availability } from "../src/lib/schedule";
import { services } from "../src/site";
import { validOrder } from "./helpers/order-form";

const cfg: Availability = { timeZone: "America/New_York", callMinutes: 30, stepMinutes: 30, noticeHours: 18, daysAhead: 7, weekly: { 1: [["09:00", "12:00"]] } };
const now = new Date("2026-10-18T13:00:00Z");

describe("emails", () => {
  it("attaches a calendar file to a call request", () => {
    const e = contactEmail(
      { name: "Sam", email: "sam@example.com", phone: "704-555-0123", subject: "", message: "", callDate: "2026-10-19", callTime: "10:00" },
      cfg,
      now,
    );
    expect(e.subject).toContain("Monday, October 19 at 10 AM Eastern");
    expect(e.attachments?.[0].filename).toBe("consultation.ics");
    expect(e.replyTo).toBe("sam@example.com");
  });

  it("puts the order, answers and resume in the order email, and a receipt for the client", async () => {
    const f = validOrder({ resumeLevel: "entry", objective: "Ops manager", achievements: "Cut costs 15%" });
    f.set("resume", new File(["hello"], "Sam Lee Resume.pdf"));
    const r = parseOrder(f, services);
    if (!r.ok) throw new Error("expected a valid order");
    const e = await orderEmail(r.value, "", now);
    expect(e.subject).toBe("New order: Sam Lee, $295");
    expect(e.text).toContain("Cut costs 15%");
    expect(e.text).toContain("Address: 12 Main St Belmont, NC 28012");
    // intake.md first, then the resume under its new name with the contents untouched.
    expect(e.attachments?.map((a) => a.filename)).toEqual(["Sam L - intake.md", "Sam L - current resume.pdf"]);
    expect(e.attachments?.[1].content).toBe(Buffer.from("hello").toString("base64"));
    expect(Buffer.from(e.attachments![0].content, "base64").toString("utf-8")).toContain("# Sam L. - intake");
    expect(questionnaireReceived("Sam Lee", 295, ["Entry Level Resume"], "nancy@example.com", "").text).toContain("I'll email you an invoice");
    const paid = questionnaireReceived("Sam Lee", 295, ["Entry Level Resume"], "nancy@example.com", "https://paypal.example/x");
    expect(paid.text).toContain("Hi Sam,");
    expect(paid.text).toContain("Pay with PayPal or card: https://paypal.example/x");
    expect(paid.html).toContain('<a href="https://paypal.example/x">');
  });

  it("attaches only intake.md when no resume was uploaded", async () => {
    const r = parseOrder(validOrder(), services);
    if (!r.ok) throw new Error("expected a valid order");
    const e = await orderEmail(r.value, "", now);
    expect(e.attachments?.map((a) => a.filename)).toEqual(["Sam L - intake.md"]);
  });

  it("sends through Resend and throws on failure", async () => {
    const ok = vi.fn().mockResolvedValue(new Response("{}", { status: 200 }));
    await send({ subject: "s", text: "t", replyTo: "a@b.co" }, { apiKey: "k", to: "n@x.co", from: "f@x.co" }, undefined, ok);
    // A sender name on the email replaces the configured one; the address stays.
    for (const from of ["Resume Pro NC <f@x.co>", "f@x.co"]) {
      const named = vi.fn(async (_url: unknown, _init?: RequestInit) => new Response("{}"));
      await send({ subject: "s", text: "t", replyTo: "a@b.co", fromName: "Resume Pro" }, { apiKey: "k", to: "n@x.co", from }, undefined, named as unknown as typeof fetch);
      expect(JSON.parse(String(named.mock.calls[0][1]?.body)).from).toBe("Resume Pro <f@x.co>");
    }
    expect(JSON.parse(ok.mock.calls[0][1].body)).toMatchObject({ to: ["n@x.co"], reply_to: "a@b.co" });
    const bad = vi.fn().mockResolvedValue(new Response("nope", { status: 500 }));
    await expect(send({ subject: "s", text: "t", replyTo: "a@b.co" }, { apiKey: "k", to: "n", from: "f" }, undefined, bad)).rejects.toThrow("500");
  });
});
