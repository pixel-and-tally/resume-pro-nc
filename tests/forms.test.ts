import { describe, expect, it } from "vitest";
import { honeypotField, isRush, maxUploadBytes, parseContact, parseOrder, parseReview } from "../src/lib/forms";
import type { Availability } from "../src/lib/schedule";
import { services } from "../src/site";
import { validOrder } from "./helpers/order-form";

const cfg: Availability = { timeZone: "America/New_York", callMinutes: 30, stepMinutes: 30, noticeHours: 18, daysAhead: 7, weekly: { 1: [["09:00", "12:00"]] } };
const now = new Date("2026-10-18T13:00:00Z"); // Sunday 9 AM Eastern

const form = (fields: Record<string, string | string[] | File>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) {
    if (Array.isArray(v)) v.forEach((x) => f.append(k, x));
    else f.set(k, v);
  }
  return f;
};
const pdf = (bytes = 10) => new File([new Uint8Array(bytes)], "resume.pdf", { type: "application/pdf" });

describe("parseContact", () => {
  const base = { name: "Sam Lee", email: "sam@example.com", message: "Do you write federal resumes?" };
  it("accepts a message", () => expect(parseContact(form(base), cfg, now).ok).toBe(true));
  it("always needs a message with some background", () => {
    expect(parseContact(form({ ...base, message: "" }), cfg, now)).toMatchObject({ invalid: ["message"] });
    expect(parseContact(form({ ...base, message: "Call pls" }), cfg, now)).toMatchObject({ invalid: ["message"] });
  });
  it("needs an open time and a phone number for a call", () => {
    const call = { ...base, callDate: "2026-10-19", callTime: "10:00" };
    expect(parseContact(form(call), cfg, now)).toMatchObject({ invalid: ["phone"] });
    expect(parseContact(form({ ...call, phone: "704-555-0123", message: "" }), cfg, now)).toMatchObject({ invalid: ["message"] });
    expect(parseContact(form({ ...call, phone: "704-555-0123" }), cfg, now).ok).toBe(true);
    expect(parseContact(form({ ...call, phone: "704-555-0123", callTime: "15:00" }), cfg, now)).toMatchObject({ invalid: ["callTime"] });
  });
  it("treats the honeypot as spam", () => {
    expect(parseContact(form({ ...base, [honeypotField]: "x" }), cfg, now)).toEqual({ ok: false, spam: true });
  });
});

describe("parseReview", () => {
  it("needs a resume file of an allowed type and size", () => {
    const base = { name: "Sam", email: "sam@example.com" };
    expect(parseReview(form(base))).toMatchObject({ invalid: ["resume"] });
    expect(parseReview(form({ ...base, resume: new File(["x"], "a.exe") }))).toMatchObject({ invalid: ["resume"] });
    expect(parseReview(form({ ...base, resume: pdf(maxUploadBytes + 1) }))).toMatchObject({ invalid: ["resume"] });
    expect(parseReview(form({ ...base, resume: pdf() })).ok).toBe(true);
  });
});

describe("isRush", () => {
  it("counts only a real deadline as a rush", () => {
    for (const s of ["", "N/A", "na", "None", "No", "no.", " Not applicable "]) expect(isRush(s)).toBe(false);
    for (const s of ["Interview on the 15th", "ASAP", "Nope, but soon"]) expect(isRush(s)).toBe(true);
  });
});

describe("parseOrder", () => {
  it("prices a valid order, joins the two name boxes, and keeps filled jobs in order", () => {
    const r = parseOrder(validOrder({ addons: ["cover-letter"], job3: "Old job" }), services);
    expect(r.ok && r.value.priced.total).toBe(550);
    expect(r.ok && r.value.name).toBe("Sam Lee");
    expect(r.ok && r.value.jobs).toEqual(["Operations manager at Acme, 2018 to now", "Old job"]);
  });

  it("lists every missing field, with first and last name as separate boxes", () => {
    const r = parseOrder(form({ firstName: "", email: "nope", resumeLevel: "" }), services);
    expect(r).toMatchObject({ ok: false, spam: false });
    const invalid = r.ok || r.spam ? [] : r.invalid;
    expect(invalid).toEqual(
      expect.arrayContaining(["firstName", "lastName", "email", "phone", "services", "street", "city", "state", "zip", "linkedin", "rush", "careerLevel", "careerChange", "objective", "strengths", "education", "gradDate", "gpa", "development", "certifications", "organizations", "computer", "languages", "achievements", "job1"]),
    );
  });

  it("needs everything except publications, community activities, the resume upload and job posting links", () => {
    expect(parseOrder(validOrder(), services).ok).toBe(true); // none of the four given
    for (const id of ["publications", "community", "postings"]) expect(parseOrder(validOrder({ [id]: "" }), services).ok).toBe(true);
    for (const id of ["firstName", "lastName", "email", "phone", "linkedin", "street", "city", "state", "zip", "rush", "careerLevel", "careerChange", "objective", "strengths", "education", "gradDate", "gpa", "development", "certifications", "organizations", "computer", "languages", "achievements", "job1"]) {
      expect(parseOrder(validOrder({ [id]: "" }), services), id).toMatchObject({ ok: false, invalid: [id] });
    }
  });

  it("accepts N/A and None as answers", () => {
    const r = parseOrder(validOrder({ gpa: "N/A", organizations: "None", development: "n/a", linkedin: "N/A", rush: "None" }), services);
    expect(r.ok).toBe(true);
  });

  it("asks coursework and academic projects only of students and entry level", () => {
    expect(parseOrder(validOrder({ careerLevel: "Student or recent graduate" }), services)).toMatchObject({ invalid: ["coursework", "projects"] });
    expect(parseOrder(validOrder({ careerLevel: "Entry level", coursework: "Statistics", projects: "Sales model, grew leads 10%" }), services).ok).toBe(true);
    expect(parseOrder(validOrder({ careerLevel: "Executive" }), services).ok).toBe(true);
  });

  it("only requires Job 1; later job boxes are optional until the client adds them", () => {
    expect(parseOrder(validOrder({ job2: "" }), services).ok).toBe(true);
  });

  it("rejects a career level or career change answer that isn't one of the choices", () => {
    expect(parseOrder(validOrder({ careerLevel: "Wizard" }), services)).toMatchObject({ invalid: ["careerLevel"] });
    expect(parseOrder(validOrder({ careerChange: "Maybe" }), services)).toMatchObject({ invalid: ["careerChange"] });
  });

  it("treats the honeypot as spam", () => {
    expect(parseOrder(validOrder({ [honeypotField]: "x" }), services)).toEqual({ ok: false, spam: true });
  });
});
