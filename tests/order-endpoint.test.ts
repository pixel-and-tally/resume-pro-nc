// The whole order, end to end: the Sarah Johnson test client posts the form, and we look at what
// Nancy's email carries, what the client's receipt says, and what lands in the pickup.
import { mkdirSync, writeFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "../src/pages/api/order";
import { resetLimits } from "../src/lib/ratelimit";
import { memoryStore, useStore, type Store } from "../src/lib/store";
import { sarahForm } from "./helpers/sarah";
import { validOrder } from "./helpers/order-form";

type Sent = { to: string[]; subject: string; text: string; attachments?: { filename: string; content: string }[] };
let sent: Sent[];
let s: Store;

const post = (form: FormData, headers: Record<string, string> = {}) =>
  (POST as unknown as (c: unknown) => Promise<Response>)({
    request: new Request("https://example.test/api/order", { method: "POST", body: form, headers: { accept: "application/json", ...headers } }),
    redirect: (to: string) => new Response(null, { status: 303, headers: { location: to } }),
  });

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

const decode = (a: { content: string }) => Buffer.from(a.content, "base64").toString("utf-8");

describe("POST /api/order with the Sarah Johnson test order", () => {
  it("emails Nancy everything, attaches intake.md and the renamed resume, and fills the pickup", async () => {
    const res = await post(sarahForm());
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true });

    const toNancy = sent.find((m) => m.to[0] === "nancy@example.test")!;
    // Her copy has the contact details, for her own use.
    expect(toNancy.text).toContain("Name: Sarah Johnson");
    expect(toNancy.text).toContain("Email: sarah.johnson@example.com");
    expect(toNancy.text).toContain("Phone: (303) 555-1234");
    expect(toNancy.text).toContain("Address: 4821 Maple Ridge Drive Denver, CO 80203");
    expect(toNancy.text).toContain("LinkedIn: https://www.linkedin.com/in/sarah-johnson-123");
    expect(toNancy.attachments?.map((a) => a.filename)).toEqual(["Sarah J - intake.md", "Sarah J - current resume.docx"]);
    expect(decode(toNancy.attachments![1])).toBe("resume bytes");

    // The client still gets the receipt with the payment link.
    expect(sent.some((m) => m.to[0] === "sarah.johnson@example.com")).toBe(true);

    // The attached intake.md is the scrubbed one, and the pickup holds the same text.
    const intake = decode(toNancy.attachments![0]);
    expect(intake).not.toMatch(/johnson|@|555|4821|80203|fake123|linkedin\.com/i);
    const files = await s.listFiles("pickup/");
    expect(files.map((f) => f.key.split("/").slice(2).join("/")).sort()).toEqual(["Sarah J - current resume.docx", "Sarah J - intake.md", "Sarah J - name.txt"]);
    const intakeKey = files.find((f) => f.key.endsWith("intake.md"))!.key;
    expect(new TextDecoder().decode((await s.getFile(intakeKey))!.data)).toBe(intake);

    if (process.env.INTAKE_DUMP) {
      mkdirSync(process.env.INTAKE_DUMP, { recursive: true });
      writeFileSync(`${process.env.INTAKE_DUMP}/Sarah J - intake.md`, intake, "utf-8");
      writeFileSync(`${process.env.INTAKE_DUMP}/email-to-nancy.txt`, `Subject: ${toNancy.subject}\nAttachments: ${toNancy.attachments!.map((a) => a.filename).join(", ")}\n\n${toNancy.text}`, "utf-8");
    }
  });

  it("puts the files in the pickup even when the email can't be sent", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response("nope", { status: 500 })));
    const res = await post(validOrder());
    expect(res.status).toBe(502);
    expect(await s.listFiles("pickup/")).toHaveLength(2);
  });

  it("rejects an incomplete order and stores nothing", async () => {
    const res = await post(validOrder({ phone: "", lastName: "" }));
    expect(res.status).toBe(422);
    expect(((await res.json()) as { invalid: string[] }).invalid).toEqual(expect.arrayContaining(["lastName", "phone"]));
    expect(await s.listFiles("pickup/")).toHaveLength(0);
    expect(sent).toHaveLength(0);
  });

  it("ignores spam (honeypot) without storing or sending anything", async () => {
    const res = await post(validOrder({ "company-website": "http://spam.example" }));
    expect(res.status).toBe(200);
    expect(await s.listFiles("pickup/")).toHaveLength(0);
    expect(sent).toHaveLength(0);
  });

  it("does not record the caller's IP address anywhere in what it keeps", async () => {
    await post(validOrder(), { "cf-connecting-ip": "203.0.113.77" });
    const everything = JSON.stringify(sent) + (await s.listKeys("")).join(" ") + JSON.stringify(await s.getJSON((await s.listKeys("order/"))[0]));
    expect(everything).not.toContain("203.0.113.77");
  });

  it("turns away a caller who posts far too often", async () => {
    let last = 0;
    for (let i = 0; i < 22; i++) last = (await post(validOrder({ "company-website": "x" }), { "cf-connecting-ip": "198.51.100.9" })).status;
    expect(last).toBe(429);
  });
});
