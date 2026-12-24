// Turns each form into a plain-text email to Nancy and sends it through Resend.
// Reply-To is the visitor, so hitting Reply answers them.
import { buildCallIcs, formatDate, formatTime, type Availability } from "./schedule";
import { site } from "../site";
import { refreshed } from "./brand";
import { brandLabel, currentBrand } from "./brand";
import { money } from "./order";
import { questionnaire, toAttachment, type ContactValue, type OrderValue, type ReviewValue } from "./forms";
import { buildIntake, clientTag } from "./intake";

/** Marks Nancy's notification emails for resume-pro.com so she knows which name to answer as. */
const tagged = (subject: string) => (brandLabel(currentBrand()) ? `[${brandLabel(currentBrand())}] ${subject}` : subject);

export type SendConfig = { apiKey: string; to: string; from: string };
type Attachment = { filename: string; content: string };
export type Email = { subject: string; text: string; html?: string; replyTo: string; attachments?: Attachment[]; /** Shown as the sender instead of the name in CONTACT_FROM_EMAIL. */ fromName?: string };

const dashboardLine = (url: string) => (url ? ["", `Open it in your dashboard: ${url}`] : []);
const section = (title: string, body: string) => (body ? `${title}\n${body}\n` : "");

export const callLabel = (v: Pick<ContactValue, "callDate" | "callTime">) =>
  v.callDate ? `${formatDate(v.callDate)} at ${formatTime(v.callTime)} Eastern` : "";

export function contactEmail(v: ContactValue, availability: Availability, now: Date, dashboardUrl = "", calendarUrl = ""): Email {
  const call = callLabel(v);
  const lines = [
    `Name: ${v.name}`,
    `Email: ${v.email}`,
    `Phone: ${v.phone || "Not given"}`,
    `Free phone consultation: ${call || "Not requested"}`,
    ...(v.subject ? [`Subject: ${v.subject}`] : []),
    "",
    v.message || "(No message)",
    ...(call
      ? [
          "",
          "The call isn't confirmed until you reply.",
          ...(calendarUrl ? [`Add it to your phone's calendar (tap, then Add to Calendar): ${calendarUrl}`] : []),
          "The attached consultation.ics file does the same on a computer.",
        ]
      : []),
    ...dashboardLine(dashboardUrl),
  ];
  return {
    subject: tagged(call ? `Phone consultation request: ${v.name}, ${call}` : `Website message: ${v.subject || v.name}`),
    text: lines.join("\n"),
    replyTo: v.email,
    attachments: call
      ? [
          {
            filename: "consultation.ics",
            content: Buffer.from(
              buildCallIcs(
                {
                  uid: `${now.getTime()}-${v.email}@resumepronc.com`,
                  date: v.callDate,
                  time: v.callTime,
                  summary: `Free phone consultation: ${v.name}`,
                  description: `Call ${v.phone}\n${v.email}\n\n${v.message}`,
                },
                availability,
                now,
              ),
            ).toString("base64"),
          },
        ]
      : undefined,
  };
}

export async function reviewEmail(v: ReviewValue, dashboardUrl = ""): Promise<Email> {
  const file = await toAttachment(v.resume);
  return {
    subject: tagged(`Free resume review: ${v.name}`),
    replyTo: v.email,
    text: [
      `Name: ${v.name}`,
      `Email: ${v.email}`,
      `Phone: ${v.phone || "Not given"}`,
      `Target job: ${v.target || "Not given"}`,
      "",
      v.notes,
      "",
      "Their resume is attached.",
      ...dashboardLine(dashboardUrl),
    ].join("\n"),
    attachments: file ? [file] : undefined,
  };
}

/** The client's resume for Nancy's files: renamed "<First> <L> - current resume.<ext>", contents untouched. */
export async function renamedResume(v: OrderValue, tag = clientTag(v.firstName, v.lastName)): Promise<Attachment | null> {
  if (!v.resume) return null;
  const ext = (v.resume.name.match(/\.[A-Za-z0-9]{1,8}$/)?.[0] ?? "").toLowerCase();
  return { filename: `${tag} - current resume${ext}`, content: Buffer.from(await v.resume.arrayBuffer()).toString("base64") };
}

export async function orderEmail(v: OrderValue, dashboardUrl = "", now = new Date()): Promise<Email> {
  const tag = clientTag(v.firstName, v.lastName);
  const intake = buildIntake(v, now, tag);
  const resume = await renamedResume(v, tag);
  const order = v.priced.lines.map((l) => `  ${l.name}: ${money(l.price)}`).join("\n");
  const answers = questionnaire
    .map((q) => section(`${q.label}:`, v.answers[q.id]))
    .filter(Boolean)
    .join("\n");
  const jobs = v.jobs.map((j, i) => section(`Job ${i + 1}${i === 0 ? " (most recent)" : ""}:`, j)).join("\n");
  const address = [v.street, [v.city, v.state].filter(Boolean).join(", "), v.zip].filter(Boolean).join(" ");
  return {
    subject: tagged(`New order: ${v.name}, ${money(v.priced.total)}`),
    replyTo: v.email,
    text: [
      "ORDER",
      order,
      `  Total: ${money(v.priced.total)}`,
      v.rush ? `  Deadline or rush request: ${v.rush}` : "",
      "",
      refreshed()
        ? "They have not been sent a price or payment link. Get in touch first, then send the payment link from the order in your dashboard."
        : "When the payment comes in, mark it paid in your dashboard. That emails them and puts them on your writing schedule.",
      ...dashboardLine(dashboardUrl),
      "",
      "CONTACT",
      `Name: ${v.name}`,
      `Email: ${v.email}`,
      `Phone: ${v.phone || "Not given"}`,
      `Address: ${address}`,
      `LinkedIn: ${v.linkedin || "Not given"}`,
      `Career level: ${v.careerLevel || "Not answered"}`,
      `Career change: ${v.careerChange || "Not answered"}`,
      "",
      "QUESTIONNAIRE",
      answers,
      jobs ? `EMPLOYMENT HISTORY\n${jobs}` : "",
      v.postings.length ? `JOB POSTINGS THEY'RE APPLYING FOR\n${v.postings.map((p) => `  ${p}`).join("\n")}\n` : "",
      `Attached: "${intake.filename}" (their answers with all contact details removed, for your AI assistant)${resume ? ` and "${resume.filename}" (their current resume, unchanged).` : ". No resume was attached."}`,
    ].join("\n"),
    attachments: [{ filename: intake.filename, content: Buffer.from(intake.text, "utf-8").toString("base64") }, ...(resume ? [resume] : [])],
  };
}

/** "Name <address>" with the name swapped; the address stays the verified one. */
const fromAs = (from: string, name?: string) => (name ? `${name} <${from.match(/<([^>]+)>/)?.[1] ?? from}>` : from);

export async function send(email: Email, cfg: SendConfig, to = cfg.to, fetcher: typeof fetch = fetch) {
  const res = await fetcher("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${cfg.apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: fromAs(cfg.from, email.fromName),
      to: [to],
      reply_to: email.replyTo,
      subject: email.subject,
      text: email.text,
      html: email.html,
      attachments: email.attachments,
    }),
  });
  if (!res.ok) throw new Error(`Resend responded ${res.status}: ${await res.text()}`);
}

export const mailConfig = (): SendConfig => ({
  apiKey: process.env.RESEND_API_KEY ?? "",
  // Nancy can change this in her dashboard (Settings > Send form notes to).
  to: site.notifyEmail || process.env.CONTACT_TO_EMAIL || "",
  from: process.env.CONTACT_FROM_EMAIL || "Resume Pro NC website <onboarding@resend.dev>",
});
