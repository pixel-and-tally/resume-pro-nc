// Field checks for the three forms (order, free review, contact), shared by the
// browser script and the server endpoints. Each returns the clean values or the
// list of bad fields, which the page shows inline.
import { isBookable, type Availability } from "./schedule";
import { priceOrder, type Priced } from "./order";
import type { Service } from "../site";

/** Hidden field that only bots fill in. */
export const honeypotField = "company-website";
export const maxUploadBytes = 4 * 1024 * 1024;
export const uploadTypes = [".pdf", ".doc", ".docx", ".txt", ".rtf", ".odt", ".pages"];
export const maxJobs = 8;
export const maxPostings = 10;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE = /^[\d\s().+-]{7,20}$/;

const text = (form: FormData, key: string, max = 5000) => String(form.get(key) ?? "").trim().slice(0, max);

export type Upload = { filename: string; content: string } | null;

export type Result<T> =
  | { ok: true; value: T }
  | { ok: false; spam: true }
  | { ok: false; spam: false; invalid: string[] };

function upload(form: FormData, key: string): { file: File | null; bad: boolean } {
  const f = form.get(key);
  if (!(f instanceof File) || f.size === 0) return { file: null, bad: false };
  const okType = uploadTypes.some((ext) => f.name.toLowerCase().endsWith(ext));
  return { file: f, bad: !okType || f.size > maxUploadBytes };
}

export async function toAttachment(file: File | null): Promise<Upload> {
  if (!file) return null;
  return { filename: file.name.replace(/[^\w.\- ]/g, "_").slice(0, 120), content: Buffer.from(await file.arrayBuffer()).toString("base64") };
}

function basics(form: FormData, invalid: string[]) {
  const v = { name: text(form, "name", 200), email: text(form, "email", 200), phone: text(form, "phone", 40) };
  if (!v.name) invalid.push("name");
  if (!EMAIL.test(v.email)) invalid.push("email");
  if (v.phone && !PHONE.test(v.phone)) invalid.push("phone");
  return v;
}

// ---------- Contact (with optional free phone consultation) ----------

export type ContactValue = { name: string; email: string; phone: string; subject: string; message: string; callDate: string; callTime: string };

export function parseContact(form: FormData, availability: Availability, now: Date): Result<ContactValue> {
  if (text(form, honeypotField)) return { ok: false, spam: true };
  const invalid: string[] = [];
  const b = basics(form, invalid);
  const value: ContactValue = {
    ...b,
    subject: text(form, "subject", 200),
    message: text(form, "message"),
    callDate: text(form, "callDate", 10),
    callTime: text(form, "callTime", 5),
  };
  const wantsCall = Boolean(value.callDate || value.callTime);
  if (wantsCall) {
    if (!isBookable(value.callDate, value.callTime, availability, now)) invalid.push("callTime");
    if (!value.phone) invalid.push("phone");
  }
  // Always needed, so Nancy has some background before she replies or calls.
  if (value.message.length < 20) invalid.push("message");
  return invalid.length ? { ok: false, spam: false, invalid } : { ok: true, value };
}

// ---------- Free resume review ----------

export type ReviewValue = { name: string; email: string; phone: string; target: string; notes: string; resume: File };

export function parseReview(form: FormData): Result<ReviewValue> {
  if (text(form, honeypotField)) return { ok: false, spam: true };
  const invalid: string[] = [];
  const b = basics(form, invalid);
  const up = upload(form, "resume");
  if (!up.file || up.bad) invalid.push("resume");
  const value = { ...b, target: text(form, "target", 300), notes: text(form, "notes"), resume: up.file as File };
  return invalid.length ? { ok: false, spam: false, invalid } : { ok: true, value };
}

// ---------- Order + questionnaire ----------

/** Nancy (Dec 10, 2026): everything on the order form is required except publications, community
 *  and volunteer activities, the resume upload and the job posting links. A question that doesn't
 *  apply is answered with "N/A". */
export type Question = {
  id: string;
  label: string;
  /** Defaults to true. */
  required?: boolean;
  /** One line instead of a box. */
  short?: boolean;
  /** Only asked (and only required) for students and entry level. */
  studentOnly?: boolean;
  hint?: string;
  error?: string;
};

export const questionnaire: readonly Question[] = [
  { id: "objective", label: "Position or career objective", hint: "The job title or kind of role you want next.", error: "Tell me the kind of job you're going for." },
  { id: "strengths", label: "Strengths and skills" },
  { id: "education", label: "Education and training", hint: "Degree or program, school, and city and state." },
  { id: "gradDate", label: "Graduation date (month/year), or expected date if still in school", short: true, hint: "For example: May 2026." },
  { id: "gpa", label: "GPA", short: true },
  { id: "coursework", label: "Relevant coursework", studentOnly: true },
  { id: "projects", label: "Academic projects", studentOnly: true, hint: "The name, then one or two lines on what you did and the result." },
  { id: "development", label: "Professional development" },
  { id: "certifications", label: "Professional certifications and licensures" },
  { id: "organizations", label: "Professional organizations and affiliations" },
  { id: "publications", label: "Publications and presentations", required: false },
  { id: "computer", label: "Computer skills" },
  { id: "languages", label: "Foreign languages" },
  { id: "community", label: "Community and volunteer activities", required: false },
  {
    id: "achievements",
    label: "Career achievements and measurable results",
    hint: "Vital information, and the most important part. Numbers help: dollars saved, sales grown, people trained, awards won.",
  },
];

/** Shown on every required box, and what an empty required box says. */
export const naHint = "Type N/A if this doesn't apply.";
export const needAnswer = "Please answer this, or type N/A.";
/** "N/A", "None" and the like: the box was answered, but there is nothing in it (no rush, no GPA). */
export const noAnswer = (s: string) => !s || /^(n\/?a|none|not applicable|nothing)[.!]?$/i.test(s.trim());
/** A rush box answered "N/A", "None" or "No" is not a rush. */
export const isRush = (s: string) => !noAnswer(s) && !/^no[.!]?$/i.test(s.trim());

/** Refreshed wording for Job 1 (used on the order page). */
export const jobHint =
  "Provide name of company, city and state, job title or position, and number of people you supervise. Detail your job functions and level of authority. Be sure to provide accomplishments and results such as new clients acquired, sales revenues, cost reductions, increase in profits, customer ratings, client satisfaction scores, complaints resolved, employee retention, etc. Please provide all positions within each company with job titles and dates for each position.";

export const promotionHint = "Were you promoted? From what to what, and when?";

export const careerLevels = ["Student or recent graduate", "Entry level", "Experienced professional", "Manager", "Senior manager or Director", "Executive"] as const;
/** The levels that get the coursework and academic projects questions. */
export const studentLevels: readonly string[] = ["Student or recent graduate", "Entry level"];
export const careerChangeAnswers = ["Yes", "No"] as const;

export type OrderValue = {
  /** First and last name together, as the rest of the site uses it. */
  name: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  street: string;
  city: string;
  state: string;
  zip: string;
  linkedin: string;
  careerLevel: string;
  careerChange: string;
  rush: string;
  answers: Record<string, string>;
  jobs: string[];
  /** Links (or titles) of the job postings they're applying for. */
  postings: string[];
  priced: Priced;
  resume: File | null;
};

export function parseOrder(form: FormData, services: Service[]): Result<OrderValue> {
  if (text(form, honeypotField)) return { ok: false, spam: true };
  const invalid: string[] = [];

  const firstName = text(form, "firstName", 100);
  const lastName = text(form, "lastName", 100);
  const email = text(form, "email", 200);
  const phone = text(form, "phone", 40);
  if (!firstName) invalid.push("firstName");
  if (!lastName) invalid.push("lastName");
  if (!EMAIL.test(email)) invalid.push("email");
  if (!PHONE.test(phone)) invalid.push("phone");

  const priced = priceOrder({ resume: text(form, "resumeLevel", 40), addons: form.getAll("addons").map(String) }, services);
  if (priced.problems.length) invalid.push("services");

  const addr = { street: text(form, "street", 200), city: text(form, "city", 100), state: text(form, "state", 40), zip: text(form, "zip", 12) };
  if (!addr.street) invalid.push("street");
  if (!addr.city) invalid.push("city");
  if (!addr.state) invalid.push("state");
  if (!addr.zip) invalid.push("zip");

  const linkedin = text(form, "linkedin", 300);
  if (!linkedin) invalid.push("linkedin");
  const rush = text(form, "rush", 300);
  if (!rush) invalid.push("rush");

  const careerLevel = text(form, "careerLevel", 60);
  if (!(careerLevels as readonly string[]).includes(careerLevel)) invalid.push("careerLevel");
  const careerChange = text(form, "careerChange", 10);
  if (!(careerChangeAnswers as readonly string[]).includes(careerChange)) invalid.push("careerChange");

  const student = studentLevels.includes(careerLevel);
  const answers = Object.fromEntries(questionnaire.map((q) => [q.id, text(form, q.id)]));
  for (const q of questionnaire) {
    if ((q.required ?? true) && (!q.studentOnly || student) && !answers[q.id]) invalid.push(q.id);
  }

  // Job 1 is always asked. The later boxes only appear when the client adds them.
  if (!text(form, "job1")) invalid.push("job1");
  const jobs = Array.from({ length: maxJobs }, (_, i) => text(form, `job${i + 1}`)).filter(Boolean);

  const postings = text(form, "postings")
    .split(/\r?\n/)
    .map((l) => l.trim().slice(0, 500))
    .filter(Boolean)
    .slice(0, maxPostings);

  const up = upload(form, "resume");
  if (up.bad) invalid.push("resume");

  const value: OrderValue = {
    name: `${firstName} ${lastName}`.trim(),
    firstName,
    lastName,
    email,
    phone,
    ...addr,
    linkedin,
    careerLevel,
    careerChange,
    rush,
    answers,
    jobs,
    postings,
    priced,
    resume: up.file,
  };
  return invalid.length ? { ok: false, spam: false, invalid } : { ok: true, value };
}
