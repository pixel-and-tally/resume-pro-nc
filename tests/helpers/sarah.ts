// The fake client from the intake form brief: Sarah Johnson, with her contact details, last name,
// a password and a street address typed inside her answers, and a resume named after her.
import { validOrder } from "./order-form";

export const sarahAnswers = {
  firstName: "Sarah",
  lastName: "Johnson",
  email: "sarah.johnson@example.com",
  phone: "(303) 555-1234",
  linkedin: "https://www.linkedin.com/in/sarah-johnson-123",
  street: "4821 Maple Ridge Drive",
  city: "Denver",
  state: "CO",
  zip: "80203",
  careerLevel: "Manager",
  careerChange: "Yes",
  objective: "Regional sales manager. Reach me at sarah.johnson@example.com.",
  strengths: "Coaching reps. My username is sjohnson42 and my login: sj_login99",
  education: "BS Marketing, University of Colorado, Boulder CO 80309",
  achievements:
    "Call me at 303-555-1234, the Johnson account grew 40%. Also Johnson303-555-1234 and SarahJohnson and JOHNSON. " +
    "My password is Fake123! and my LinkedIn is linkedin.com/in/sarah-johnson-123. I live at 4821 Maple Ridge Drive, Denver, CO 80203. " +
    "Saved $250,000 a year across 12000 orders.",
  job1: "Sales manager, Mountain Foods, Denver CO, 2018 to now. Managed 14 reps. Promoted from rep to manager in 2020. Contact: 555-1234.",
  job2: "Sales rep, Peak Co, 2014 to 2018. Email sjohnson@example.org or visit https://sarahjohnson.example.com",
  postings: "https://jobs.example.com/posting/1234567890\nhttps://careers.example.org/openings/777?ref=abc",
};

export const sarahForm = (over: Record<string, string | string[] | File> = {}) => {
  const f = validOrder({ ...sarahAnswers, ...over });
  f.set("resume", new File(["resume bytes"], "SarahJohnson_Resume.docx"));
  return f;
};
