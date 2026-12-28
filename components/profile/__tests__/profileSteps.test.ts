import {
  ageInWords,
  bioStarter,
  freshnessNudge,
  FRESHNESS_DAYS,
  isoToMs,
  orderSteps,
  profileProgress,
  profileSteps,
  stepCopy,
} from "../profileSteps";

const DAY = 86_400_000;
const NOW = Date.parse("2026-12-10T12:00:00Z");

describe("profileSteps order", () => {
  it("leads with the résumé for an applicant with no résumé and empty background", () => {
    expect(
      profileSteps({
        role: "applicant",
        missing: ["experiences", "entries", "skills", "profileImage", "bio"],
        promptsAnswered: 0,
        hasResume: false,
      }),
    ).toEqual(["resume", "photo", "bio", "prompts"]);
  });

  it("asks for background by hand once a résumé exists but left gaps", () => {
    expect(
      profileSteps({
        role: "applicant",
        missing: ["entries", "skills"],
        promptsAnswered: 2,
        hasResume: true,
      }),
    ).toEqual(["skills", "background"]);
  });

  it("asks for a missing name before anything else, once", () => {
    for (const role of ["sponsor", "applicant"] as const) {
      const steps = profileSteps({
        role,
        missing: ["lastName", "email", "profileImage", "experiences"],
        promptsAnswered: 0,
        hasResume: false,
      });
      expect(steps[0]).toBe("basics");
      expect(steps.filter((s) => s === "basics")).toHaveLength(1);
    }
  });

  it("never asks a sponsor for a résumé or background", () => {
    expect(
      profileSteps({
        role: "sponsor",
        missing: ["city", "email", "skills"],
        promptsAnswered: 1,
        hasResume: false,
      }),
    ).toEqual(["prompts", "city", "basics", "skills"]);
  });

  it("is empty when the card is full", () => {
    expect(
      profileSteps({ role: "sponsor", missing: [], promptsAnswered: 2, hasResume: false }),
    ).toEqual([]);
  });
});

describe("profileProgress", () => {
  it("counts required fields plus prompts as one", () => {
    expect(profileProgress("applicant", 3, 0)).toEqual({ done: 7, total: 11 });
    expect(profileProgress("sponsor", 0, 2)).toEqual({ done: 9, total: 9 });
  });
});

describe("bioStarter", () => {
  it("uses only what the person gave us (applicant)", () => {
    expect(
      bioStarter({
        role: "applicant",
        title: "Product designer",
        years: "4",
        latestCompany: "Stripe",
        skills: ["Figma", "Research", "Prototyping", "Extra"],
      }),
    ).toBe(
      "Product designer with 4 years of experience, most recently at Stripe. I work with Figma, Research and Prototyping.",
    );
  });

  it("leaves out what it doesn't know", () => {
    expect(bioStarter({ role: "applicant", title: "Analyst", skills: ["SQL"] })).toBe("Analyst.");
  });

  it("writes a sponsor's open door", () => {
    expect(bioStarter({ role: "sponsor", title: "Design lead", company: "Capital One" })).toBe(
      "Design lead at Capital One. Happy to talk about how our team hires and what we look for.",
    );
  });

  it("returns null with no title", () => {
    expect(bioStarter({ role: "sponsor", title: "  " })).toBeNull();
  });
});

describe("freshnessNudge", () => {
  const old = NOW - (FRESHNESS_DAYS + 1) * DAY;
  it("stays quiet until the card is complete and old enough", () => {
    expect(freshnessNudge({ role: "sponsor", isComplete: false, hasResume: false, confirmedAt: old, now: NOW })).toBeNull();
    expect(freshnessNudge({ role: "sponsor", isComplete: true, hasResume: false, confirmedAt: NOW - DAY, now: NOW })).toBeNull();
    expect(freshnessNudge({ role: "sponsor", isComplete: true, hasResume: false, confirmedAt: null, now: NOW })).toBeNull();
  });

  it("asks applicants with a résumé about the résumé, everyone else about the role", () => {
    expect(freshnessNudge({ role: "applicant", isComplete: true, hasResume: true, resumeUpdatedAt: old, now: NOW })).toBe("resume");
    expect(freshnessNudge({ role: "applicant", isComplete: true, hasResume: false, confirmedAt: old, now: NOW })).toBe("role");
    expect(freshnessNudge({ role: "sponsor", isComplete: true, hasResume: false, confirmedAt: old, now: NOW })).toBe("role");
  });

  it("a recent résumé upload or confirmation resets the clock", () => {
    expect(
      freshnessNudge({ role: "applicant", isComplete: true, hasResume: true, resumeUpdatedAt: old, confirmedAt: NOW - DAY, now: NOW }),
    ).toBeNull();
  });
});

describe("ageInWords", () => {
  it("reads naturally", () => {
    expect(ageInWords(NOW - 3 * DAY, NOW)).toBe("3 days ago");
    expect(ageInWords(NOW - 240 * DAY, NOW)).toBe("8 months ago");
    expect(ageInWords(NOW - 400 * DAY, NOW)).toBe("over a year ago");
  });
});

describe("orderSteps", () => {
  it("moves snoozed steps to the back and pulls a pinned step to the front", () => {
    const steps = ["photo", "bio", "prompts", "city"] as const;
    expect(orderSteps([...steps], ["photo"])).toEqual(["bio", "prompts", "city", "photo"]);
    expect(orderSteps([...steps], ["photo"], "city")).toEqual(["city", "bio", "prompts", "photo"]);
    expect(orderSteps([...steps], ["skills"], "skills")).toEqual([...steps]);
  });
});

describe("isoToMs", () => {
  it("reads zone-less timestamps as UTC and tolerates junk", () => {
    expect(isoToMs("2026-12-10T12:00:00")).toBe(NOW);
    expect(isoToMs("2026-12-10T12:00:00Z")).toBe(NOW);
    expect(isoToMs("2026-12-10T14:00:00+02:00")).toBe(NOW);
    expect(isoToMs("nope")).toBe(0);
    expect(isoToMs(null)).toBe(0);
  });
});

describe("stepCopy", () => {
  it("names the missing basics", () => {
    expect(stepCopy("basics", "sponsor", { missingBasics: ["Title", "Email"] }).headline).toBe(
      "Add your title and email.",
    );
  });

  it("speaks to the other side", () => {
    expect(stepCopy("photo", "applicant").facts).toMatch(/sponsor/);
    expect(stepCopy("photo", "sponsor").facts).toMatch(/applicant/);
  });
});
