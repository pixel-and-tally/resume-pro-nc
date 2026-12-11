// The "<First> <L> - intake.md" file that goes to Nancy's AI drafting assistant. It holds the
// client's answers and NOTHING that identifies or reaches them: no email, phone, street address,
// ZIP, LinkedIn or other link, password, or last name. Every answer goes through scrub() first.
// (The job posting links are the one thing kept, on purpose.)
import { localDateString } from "./schedule";
import type { OrderValue } from "./forms";

const TIME_ZONE = "America/New_York";

export type ScrubContext = {
  lastName: string;
  /** The client's own street address and ZIP, removed wherever they turn up. */
  street?: string;
  zip?: string;
};

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const EMAIL = /[A-Za-z0-9._%+'-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;

// Links with a scheme or www, plus bare domains like linkedin.com/in/someone or acme.com.
const URL_SOURCE = String.raw`\b(?:https?:\/\/|www\.)[^\s<>"]+|\b(?:[a-z0-9-]+\.)+(?:com|org|edu|gov|io|co|us|me)\b(?:\/[^\s<>"]*)?`;

// US phone numbers in any usual format (also glued to a word, like "Johnson303-555-1234"), and 7-digit local numbers.
const PHONE_10 = /(?<!\d)(?:\+?1[\s.-]?)?(?:\(\d{3}\)\s?|\d{3}[\s.-]?)\d{3}[\s.-]?\d{4}(?!\d)/g;
const PHONE_7 = /(?<![\d$.,/-])\d{3}[-.]\d{4}(?!\d)/g;

const SUFFIX = String.raw`(?:Street|St|STREET|ST|Avenue|Ave|AVENUE|AVE|Road|Rd|ROAD|RD|Drive|Dr|DRIVE|DR|Lane|Ln|LANE|LN|Boulevard|Blvd|BOULEVARD|BLVD|Court|Ct|CT|Circle|Cir|Way|Place|Pl|Parkway|Pkwy|Highway|Hwy|Terrace|Ter|Trail|Trl)`;
const UNIT = String.raw`(?:,?\s+(?:Apt|Apartment|Suite|Ste|Unit)\.?\s*#?[\w-]+|,?\s+#\s*[\w-]+)?`;
// "123 Oak Ridge Rd", "4567 N Main Street Apt 2". Needs a number, at least one capitalized word, then a street word.
const ADDRESS_CAPITALIZED = new RegExp(String.raw`\b\d{1,6}\s+(?:[A-Z0-9][\w.'-]*\s+){1,3}${SUFFIX}\b\.?${UNIT}`, "g");
// "123 oak street", typed in lowercase. Only the long street words, so "20 people on the road" is left alone.
const ADDRESS_LOWER = /\b\d{1,6}\s+(?:[a-z0-9.'-]+\s+){1,2}(?:street|avenue|boulevard|parkway|highway|terrace)\b|\b\d{1,6}\s+(?:[a-z0-9.'-]+\s+){1,2}(?:st|ave|blvd|rd|ln|dr)\./gi;
const PO_BOX = /\bP\.?\s?O\.?\s*Box\s+\d+/gi;

const STATES =
  "AL|AK|AZ|AR|CA|CO|CT|DE|DC|FL|GA|HI|ID|IL|IN|IA|KS|KY|LA|ME|MD|MA|MI|MN|MS|MO|MT|NE|NV|NH|NJ|NM|NY|NC|ND|OH|OK|OR|PA|RI|SC|SD|TN|TX|UT|VT|VA|WA|WV|WI|WY";
const ZIP_AFTER_STATE = new RegExp(String.raw`\b(${STATES})(,?\s+)\d{5}(?:-\d{4})?\b`, "g");
const ZIP_LABELED = /\b(zip(?:\s*code)?\s*[:#]?\s*)\d{5}(?:-\d{4})?\b/gi;
const ZIP_PLUS_FOUR = /\b\d{5}-\d{4}\b/g;

// "password is x", "login: x", "username = x": the value after it goes.
const SECRET = /\b(password|passcode|passwd|username|login)\b(\s*(?:(?:is|was)\s*[:=]?|[:=]))\s*(?:"[^"]*"|'[^']*'|\S+?(?=[,;]?(?:\s|$)))/gi;

/** Every spelling of the last name we should catch: the whole thing, without spaces, and its longer parts. */
function lastNamePatterns(lastName: string): { re: RegExp; short: boolean }[] {
  const full = lastName.trim().replace(/\s+/g, " ");
  if (!full) return [];
  const variants = new Set<string>([full, full.replace(/[\s'’-]+/g, "")]);
  for (const part of full.split(/[\s'’-]+/)) if (part.length >= 4) variants.add(part);
  return [...variants]
    .filter((v) => v.length >= 2)
    .sort((a, b) => b.length - a.length)
    .map((v) => ({ re: new RegExp(escape(v).replace(/\s+/g, "\\s+"), "gi"), short: v.length <= 4 }));
}

const isLetter = (c: string | undefined) => !!c && /\p{L}/u.test(c);
const isLower = (c: string | undefined) => !!c && c !== c.toUpperCase();
const isUpper = (c: string | undefined) => !!c && c !== c.toLowerCase();

export const initialOf = (lastName: string) => `${[...lastName.trim()][0]?.toUpperCase() ?? ""}.`;

/** Cuts trailing punctuation off a matched link or address so the sentence around it stays intact. */
const keepTail = (match: string, replacement: string) => {
  const tail = match.match(/[).,;:!?'"]+$/)?.[0] ?? "";
  return replacement + tail;
};

function scrubPlain(input: string, ctx: ScrubContext, links: boolean): string {
  let t = input;
  t = t.replace(SECRET, (_m, word: string, joiner: string) => `${word}${joiner.trimEnd()} [REMOVED]`);
  t = t.replace(EMAIL, "[EMAIL]");
  if (links) t = t.replace(new RegExp(URL_SOURCE, "gi"), (m) => keepTail(m, "[URL]"));
  t = t.replace(PHONE_10, "[PHONE]").replace(PHONE_7, "[PHONE]");
  if (ctx.street && ctx.street.trim().length >= 5) t = t.replace(new RegExp(escape(ctx.street.trim()).replace(/\s+/g, "\\s+"), "gi"), "[ADDRESS]");
  t = t.replace(ADDRESS_CAPITALIZED, "[ADDRESS]").replace(ADDRESS_LOWER, "[ADDRESS]").replace(PO_BOX, "[ADDRESS]");
  t = t.replace(ZIP_AFTER_STATE, "$1$2[ZIP]").replace(ZIP_LABELED, "$1[ZIP]").replace(ZIP_PLUS_FOUR, "[ZIP]");
  if (ctx.zip && /^\d{5}/.test(ctx.zip.trim())) t = t.replace(new RegExp(`(?<!\\d)${escape(ctx.zip.trim().slice(0, 5))}(?:-\\d{4})?(?!\\d)`, "g"), "[ZIP]");

  const initial = initialOf(ctx.lastName);
  for (const { re, short } of lastNamePatterns(ctx.lastName)) {
    t = t.replace(re, (m, offset: number, whole: string) => {
      if (short) {
        // A short name ("Lee") also sits inside ordinary words ("Fleet", "Parked"). Only replace it
        // standing alone or glued to another name or number ("SarahLee", "Lee303").
        const before = whole[offset - 1];
        const after = whole[offset + m.length];
        const startsWord = !isLetter(before) || (isLower(before) && isUpper(m[0]));
        if (!startsWord || isLower(after)) return m;
      }
      return initial;
    });
  }
  return t;
}

/** Removes everything that identifies or reaches the client from one answer. `keepLinks` leaves web links alone (job postings). */
export function scrub(input: string, ctx: ScrubContext, opts: { keepLinks?: boolean } = {}): string {
  if (!opts.keepLinks) return scrubPlain(input, ctx, true);
  // Work around the links, so a number in a posting address isn't taken for a phone number.
  const parts = input.split(new RegExp(`(${URL_SOURCE})`, "gi"));
  return parts.map((p, i) => (i % 2 ? p : scrubPlain(p, ctx, false))).join("");
}

/** "N/A", "None" and the like carry no information for the writer, so they are left out of intake.md. */
const nothing = (s: string) => !s || /^(n\/?a|none|not applicable|nothing)[.!]?$/i.test(s.trim());

/** Letters, numbers, spaces, apostrophes and hyphens only, so it is safe in a file name. */
const nameSafe = (s: string) => s.normalize("NFC").replace(/[^\p{L}\p{N} '-]/gu, "").replace(/\s+/g, " ").trim().slice(0, 40);

/** "Sarah J": the first name and the first letter of the last name, used to name every file for a client. */
export function clientTag(firstName: string, lastName: string): string {
  const initial = [...nameSafe(lastName)][0]?.toUpperCase() ?? "";
  return [nameSafe(firstName), initial].filter(Boolean).join(" ") || "Client";
}

export type IntakeFile = { filename: string; text: string };

export function buildIntake(v: OrderValue, now: Date, tag = clientTag(v.firstName, v.lastName)): IntakeFile {
  const ctx: ScrubContext = { lastName: v.lastName, street: v.street, zip: v.zip };
  const clean = (s: string, keepLinks = false) => {
    const out = scrub(s, ctx, { keepLinks }).trim();
    return nothing(out) ? "" : out;
  };

  const out: string[] = [];
  /** "Label: answer" on one line, or the label then the answer underneath when it runs over several lines. */
  const add = (label: string, value: string) => {
    const t = clean(value);
    if (t) out.push(t.includes("\n") ? `${label}:\n${t}` : `${label}: ${t}`);
  };
  const heading = (h: string) => out.push("", h);
  const q = (id: string) => v.answers[id] ?? "";

  const first = clean(v.firstName) || tag;
  out.push(`# ${first} ${initialOf(v.lastName)} - intake`, `Submitted: ${localDateString(now, TIME_ZONE)}`);

  heading("## Location");
  add("City", v.city);
  add("State", v.state);

  heading("## Goals");
  add("Target job titles", q("objective"));
  add("Career change", v.careerChange);
  const postings = v.postings.map((p) => clean(p, true)).filter(Boolean);
  if (postings.length) out.push(`Job posting links:\n${postings.join("\n")}`);

  heading("## Background");
  add("Career level", v.careerLevel);

  heading("## Employment history");
  v.jobs
    .map((j) => clean(j))
    .filter(Boolean)
    .forEach((j, i) => out.push(`### Job ${i + 1}`, j, ""));
  if (out[out.length - 1] === "") out.pop();

  const achievements = clean(q("achievements"));
  if (achievements) out.push("", "## Achievements & quantifiable results", achievements);

  heading("## Education & training");
  out.push("### 1");
  add("Degree/program", q("education"));
  add("Graduation date", q("gradDate"));
  add("GPA", q("gpa"));
  add("Relevant coursework", q("coursework"));
  add("Academic projects", q("projects"));
  add("Certifications & licensures", q("certifications"));
  add("Professional development", q("development"));

  heading("## Strengths & skills");
  add("Strengths & skills", q("strengths"));
  add("Computer skills / software", q("computer"));
  add("Foreign languages", q("languages"));

  heading("## Extras");
  add("Community & volunteer activities", q("community"));
  add("Professional organizations & affiliations", q("organizations"));
  add("Publications / presentations", q("publications"));

  heading("## Files");
  out.push(`Existing resume uploaded: ${v.resume ? "Yes" : "No"}`);

  return { filename: `${tag} - intake.md`, text: `${out.join("\n")}\n` };
}
