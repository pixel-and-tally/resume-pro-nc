// A complete, valid order form, for tests. Pass overrides to change or blank a field.
export const validOrder = (over: Record<string, string | string[] | File> = {}): FormData => {
  const base: Record<string, string | string[] | File> = {
    firstName: "Sam",
    lastName: "Lee",
    email: "sam@example.com",
    phone: "704-555-0123",
    linkedin: "N/A",
    street: "12 Main St",
    city: "Belmont",
    state: "NC",
    zip: "28012",
    resumeLevel: "management",
    careerLevel: "Manager",
    careerChange: "No",
    objective: "Operations manager",
    strengths: "Leading teams",
    education: "BS in business, UNC Charlotte",
    gradDate: "May 2010",
    gpa: "N/A",
    development: "N/A",
    certifications: "PMP",
    organizations: "N/A",
    computer: "Excel",
    languages: "Spanish",
    achievements: "Cut costs 15%",
    job1: "Operations manager at Acme, 2018 to now",
    rush: "N/A",
  };
  const f = new FormData();
  for (const [k, v] of Object.entries({ ...base, ...over })) {
    if (Array.isArray(v)) v.forEach((x) => f.append(k, x));
    else f.set(k, v);
  }
  return f;
};
