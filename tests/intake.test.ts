import { describe, expect, it } from "vitest";
import { parseOrder } from "../src/lib/forms";
import { buildIntake, clientTag, scrub } from "../src/lib/intake";
import { questionnaire } from "../src/lib/forms";
import { services } from "../src/site";
import { sarahAnswers, sarahForm } from "./helpers/sarah";
import { validOrder } from "./helpers/order-form";

const now = new Date("2026-12-10T15:00:00Z");
const ctx = { lastName: "Johnson", street: "4821 Maple Ridge Drive", zip: "80203" };
const intakeFor = (form: FormData) => {
  const r = parseOrder(form, services);
  if (!r.ok) throw new Error(`invalid order: ${JSON.stringify(r)}`);
  return buildIntake(r.value, now);
};

describe("intake.md for Sarah Johnson", () => {
  const { filename, text } = intakeFor(sarahForm());

  it("is named and headed with the first name and last initial", () => {
    expect(filename).toBe("Sarah J - intake.md");
    expect(text.startsWith("# Sarah J. - intake\nSubmitted: 2026-12-10\n")).toBe(true);
  });

  it("has no email, phone, street address, ZIP, LinkedIn, password or last name, in any capitalization", () => {
    expect(text).not.toMatch(/johnson/i);
    expect(text).not.toMatch(/@/);
    expect(text).not.toMatch(/555/);
    expect(text).not.toMatch(/\b303\b/);
    expect(text).not.toMatch(/linkedin\.com/i);
    expect(text).not.toMatch(/fake123|sj_login99|sjohnson42/i);
    expect(text).not.toMatch(/4821|maple ridge|80203|80309/i);
    expect(text).not.toMatch(/SarahJohnson_Resume|resume\.docx/i);
    expect(text).not.toMatch(/https?:\/\/(?!jobs\.example\.com|careers\.example\.org)/);
  });

  it("replaces each kind of private detail with its marker", () => {
    expect(text).toContain("[EMAIL]");
    expect(text).toContain("[PHONE]");
    expect(text).toContain("[URL]");
    expect(text).toContain("[ADDRESS]");
    expect(text).toContain("[ZIP]");
    expect(text).toContain("password is [REMOVED]");
    expect(text).toContain("username is [REMOVED]");
    expect(text).toContain("login: [REMOVED]");
    expect(text).toContain("the J. account grew 40%");
    expect(text).toContain("J.[PHONE]"); // "Johnson303-555-1234"
    expect(text).toContain("SarahJ."); // "SarahJohnson"
  });

  it("leaves ordinary numbers alone", () => {
    expect(text).toContain("Saved $250,000 a year across 12000 orders.");
    expect(text).toContain("Managed 14 reps.");
  });

  it("keeps the job posting links exactly, even with numbers and query strings", () => {
    expect(text).toContain("Job posting links:\nhttps://jobs.example.com/posting/1234567890\nhttps://careers.example.org/openings/777?ref=abc");
  });

  it("follows the intake layout", () => {
    const headings = text.split("\n").filter((l) => l.startsWith("#"));
    expect(headings).toEqual([
      "# Sarah J. - intake",
      "## Location",
      "## Goals",
      "## Background",
      "## Employment history",
      "### Job 1",
      "### Job 2",
      "## Achievements & quantifiable results",
      "## Education & training",
      "### 1",
      "## Strengths & skills",
      "## Extras",
      "## Files",
    ]);
    expect(text).toContain("City: Denver\nState: CO");
    expect(text).toContain("Career change: Yes");
    expect(text).toContain("Career level: Manager");
    expect(text).toContain("Existing resume uploaded: Yes");
    expect(text.endsWith("\n")).toBe(true);
  });

  it("keeps the Employment history job text as written, with the promotion note", () => {
    expect(text).toContain("### Job 1\nSales manager, Mountain Foods, Denver CO, 2018 to now. Managed 14 reps. Promoted from rep to manager in 2020. Contact: [PHONE].");
  });
});

describe("intake.md layout details", () => {
  it("leaves out blank answers, N/A and None, but keeps the section headings", () => {
    const { text } = intakeFor(validOrder({ gpa: "N/A", organizations: "None", languages: "n/a", publications: "", community: "" }));
    expect(text).not.toContain("GPA");
    expect(text).not.toContain("Professional organizations");
    expect(text).not.toContain("Foreign languages");
    expect(text).toContain("## Extras");
    expect(text).toContain("Existing resume uploaded: No");
    expect(text).not.toContain("Job posting links");
  });

  it("puts a multi-line answer under its label, and a one-line answer after it", () => {
    const { text } = intakeFor(validOrder({ achievements: "Cut costs 15%\nTrained 40 people", computer: "Excel" }));
    expect(text).toContain("## Achievements & quantifiable results\nCut costs 15%\nTrained 40 people");
    expect(text).toContain("Computer skills / software: Excel");
  });

  it("includes student questions only when they were asked", () => {
    const student = intakeFor(validOrder({ careerLevel: "Entry level", coursework: "Statistics", projects: "Sales model" })).text;
    expect(student).toContain("Relevant coursework: Statistics");
    expect(student).toContain("Academic projects: Sales model");
    expect(student).toContain("Graduation date: May 2010");
    expect(intakeFor(validOrder()).text).not.toContain("coursework");
  });

  it("maps every question on the form into the file", () => {
    const answers = Object.fromEntries(questionnaire.map((q) => [q.id, `answer for ${q.id}`]));
    const { text } = intakeFor(validOrder({ ...answers, careerLevel: "Entry level" }));
    for (const q of questionnaire) expect(text, q.id).toContain(`answer for ${q.id}`);
  });

  it("never puts section A (contact) in the file", () => {
    const { text } = intakeFor(validOrder());
    expect(text).not.toContain("sam@example.com");
    expect(text).not.toContain("704-555-0123");
    expect(text).not.toContain("12 Main St");
    expect(text).not.toContain("28012");
    expect(text).not.toMatch(/Lee/);
  });
});

describe("scrub", () => {
  it("catches the last name however it is written", () => {
    for (const input of ["Johnson", "JOHNSON", "johnson", "Mrs. Johnson's team", "SarahJohnson", "Johnson303-555-1234"]) {
      expect(scrub(input, ctx), input).not.toMatch(/johnson/i);
    }
  });

  it("catches a hyphenated or two-word last name, whole or in part", () => {
    expect(scrub("Maria Smith-Jones and Smith Jones and SmithJones and Jones", { lastName: "Smith-Jones" })).not.toMatch(/smith|jones/i);
    expect(scrub("De La Cruz, delacruz", { lastName: "De La Cruz" })).not.toMatch(/cruz|de la/i);
  });

  it("does not chew up ordinary words when the last name is short", () => {
    const lee = { lastName: "Lee" };
    expect(scrub("Fleet manager at Leeds. Mr. Lee. SarahLee. Lee303.", lee)).toBe("Fleet manager at Leeds. Mr. L.. SarahL.. L.303.");
    expect(scrub("employee, guarantee", lee)).toBe("employee, guarantee");
  });

  it("removes passwords and logins in the usual phrasings", () => {
    expect(scrub("my password is Fake123!", ctx)).toBe("my password is [REMOVED]");
    expect(scrub("Password: hunter2 ok", ctx)).toBe("Password: [REMOVED] ok");
    expect(scrub("username = jdoe, passcode is '1 2 3'", ctx)).toBe("username = [REMOVED], passcode is [REMOVED]");
    expect(scrub("login: me@x.com", ctx)).toBe("login: [REMOVED]");
    expect(scrub("Built a login page. Reset password flow.", ctx)).toBe("Built a login page. Reset password flow.");
  });

  it("finds phone numbers in any US format, and leaves other numbers alone", () => {
    for (const p of ["303-555-1234", "(303) 555-1234", "303.555.1234", "303 555 1234", "3035551234", "+1 303 555 1234", "1-303-555-1234", "555-1234"]) {
      expect(scrub(`call ${p} now`, ctx), p).toBe("call [PHONE] now");
    }
    expect(scrub("2018-2020, 2019 2020 2021, $1,250,000, 40% of 12345 sales", ctx)).toBe("2018-2020, 2019 2020 2021, $1,250,000, 40% of 12345 sales");
  });

  it("finds street addresses, PO boxes and ZIPs", () => {
    expect(scrub("I live at 123 Oak Street, Charlotte, NC 28202", ctx)).toBe("I live at [ADDRESS], Charlotte, NC [ZIP]");
    expect(scrub("45 N Main St Apt 2B", ctx)).toBe("[ADDRESS]");
    expect(scrub("123 oak street", ctx)).toBe("[ADDRESS]");
    expect(scrub("P.O. Box 4410", ctx)).toBe("[ADDRESS]");
    expect(scrub("zip code 28202-1234", ctx)).toBe("zip code [ZIP]");
    expect(scrub("led 40 people in the St. Louis office; 2019 Dr. Smith", { lastName: "Nope" })).toBe("led 40 people in the St. Louis office; 2019 Dr. Smith");
  });

  it("turns links into [URL] unless asked to keep them", () => {
    expect(scrub("see https://acme.com/me, www.acme.com and acme.com/p.", ctx)).toBe("see [URL], [URL] and [URL].");
    expect(scrub("Built with Node.js and ASP.NET", ctx)).toBe("Built with Node.js and ASP.NET");
    expect(scrub("job https://x.com/jobs/1234567890 call 303-555-1234", ctx, { keepLinks: true })).toBe("job https://x.com/jobs/1234567890 call [PHONE]");
  });
});

describe("clientTag", () => {
  it("is the first name and the first letter of the last name, safe for a file name", () => {
    expect(clientTag("Sarah", "johnson")).toBe("Sarah J");
    expect(clientTag("  Mary  Ann ", "O'Brien")).toBe("Mary Ann O");
    expect(clientTag("Zoë/..\\", "Ñuñez")).toBe("Zoë Ñ");
    expect(sarahAnswers.firstName).toBe("Sarah");
  });
});
