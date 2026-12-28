import { stepIndex } from "../onboardingSteps";
import { passwordProblem } from "../passwordProblem";
import { buildDraftBio } from "../sponsorDraftBio";

describe("stepIndex", () => {
  const all = ["resume", "industry", "currentRole", "seekingPosition", "skills", "insights", "workPreferences", "photo", "location"];
  const filled = all.filter((k) => !["industry", "currentRole", "skills"].includes(k));
  const at = (key: string) => filled[stepIndex(all, filled, key)];

  it("stays on the same question when the résumé fills others in late", () => {
    for (const key of filled) expect(at(key)).toBe(key);
  });

  it("moves to the next unanswered question when its own is dropped", () => {
    expect(at("industry")).toBe("seekingPosition");
    expect(at("currentRole")).toBe("seekingPosition");
    expect(at("skills")).toBe("insights");
  });
});

describe("passwordProblem", () => {
  const own = { firstName: "Maximilian", lastName: "Lee", email: "max.stone@example.com" };
  it.each(["short1", "12345678", "Password", "sunshine1", "maximilian1", "maxstone", "example1"])(
    "refuses %s",
    (p) => expect(passwordProblem(p, own)).toBeTruthy(),
  );
  it.each(["Walkthru-Pw-2026!", "correct horse", "blue-lee-harbor-77"])(
    "accepts %s",
    (p) => expect(passwordProblem(p, own)).toBeNull(),
  );
});

describe("buildDraftBio", () => {
  it("reads as sentences", () => {
    expect(
      buildDraftBio({ 0: "Stripe", 1: "Engineer", 2: "< 1 year", 3: "Yes, absolutely" }),
    ).toBe(
      "Engineer at Stripe. Less than a year at the company. Open to referring qualified candidates.",
    );
    expect(buildDraftBio({ 0: "Stripe", 3: "Not at this time" })).toBe("Works at Stripe.");
  });
});
