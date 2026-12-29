import { candidateLocation, referralCandidate } from "../referralCandidate";

const shown = {
  currentRole: "Data Engineer",
  experiences: [
    { title: "Data Engineer", meta: "Acme · Current" },
    { title: "Analyst", meta: "Globex · 2021" },
  ],
  education: [{ title: "B.S. Statistics", meta: "Ohio State" }],
};

it("reads rows edited in the app", () => {
  expect(
    referralCandidate({
      PROFESSIONAL_EXPERIENCES: [
        { jobTitle: "Data Engineer", company: "Acme", startDate: "2022", endDate: "", current: true, description: "" },
        { jobTitle: "Analyst", company: "Globex", startDate: "2019", endDate: "2021", current: false, description: "" },
      ],
      EDUCATION_ENTRIES: [
        { degree: "B.S. Statistics", major: "", university: "Ohio State", graduationYear: "2019", gpa: "" },
      ],
    }),
  ).toEqual(shown);
});

it("reads rows the résumé reader wrote", () => {
  expect(
    referralCandidate({
      PROFESSIONAL_EXPERIENCES: [
        { title: "Data Engineer", company: "Acme", dates: "2022 - Present" },
        { title: "Analyst", company: "Globex", dates: "2019 - 2021" },
      ],
      EDUCATION_ENTRIES: [
        { degree: "B.S. Statistics", school: "Ohio State", year: "2015 - 2019" },
      ],
    }),
  ).toEqual(shown);
});

it("drops blank rows and survives a missing profile", () => {
  const empty = { currentRole: "", experiences: [], education: [] };
  expect(referralCandidate(null)).toEqual(empty);
  expect(
    referralCandidate({
      PROFESSIONAL_EXPERIENCES: [{ jobTitle: "", company: "", current: false }],
      EDUCATION_ENTRIES: null,
    }),
  ).toEqual(empty);
});

it("prefers the current role they set themselves", () => {
  expect(referralCandidate({ CURRENT_ROLE: "Staff Engineer" }).currentRole).toBe(
    "Staff Engineer",
  );
});

it("finds the location sign-up saved", () => {
  expect(candidateLocation({ LOCATION: "Austin, TX", CITY: null, STATE: null })).toBe("Austin, TX");
  expect(candidateLocation({ LOCATION: null, CITY: "Austin", STATE: "TX" })).toBe("Austin, TX");
  expect(candidateLocation({ LOCATION: " ", CITY: "Austin" })).toBe("Austin");
  expect(candidateLocation(null)).toBe("");
});
