/**
 * enrichedProfile — the one public-profile → card mapping shared by the
 * sponsor deck and the Profile preview:
 *   1. tolerates JSON strings, arrays and comma lists
 *   2. leaves unshipped fields null rather than inventing them
 *   3. maps the sponsor side for applicants' role cards
 */

import type { PublicProfileResponse } from "@/lib/api";
import type { ProfileDeckCard } from "@/types/profiles";
import { enrichedFromPublicProfile, sponsorFromPublicProfile } from "../enrichedProfile";
import { buildApplicantFacts } from "../facts";

const pub = (over: Record<string, unknown>) => over as unknown as PublicProfileResponse;

describe("enrichedFromPublicProfile", () => {
  it("parses every shape the backend sends", () => {
    const e = enrichedFromPublicProfile(
      pub({
        BIO: "Hi.",
        CITY: "Austin",
        STATE: "TX",
        applicant_profile: {
          PROFESSIONAL_EXPERIENCES: JSON.stringify([{ company: "Acme" }]),
          EDUCATION_ENTRIES: [{ school: "UT" }],
          CERTIFICATIONS: "not json",
          LANGUAGES: [],
          INSIGHTS: "[]",
          SKILLS: "Go, Kafka",
          WORK_PREFERENCES: '["Remote","Full-time"]',
          YEARS_EXPERIENCE: "7",
        },
      }),
    );
    expect(e.experiences).toHaveLength(1);
    expect(e.experiences[0]).toMatchObject({ company: "Acme" });
    expect(e.education).toHaveLength(1);
    expect(e.education[0]).toMatchObject({ university: "UT" });
    expect(e.certifications).toEqual([]);
    expect(e.skills).toEqual(["Go", "Kafka"]);
    expect(e.workPreferences).toEqual(["Remote", "Full-time"]);
    expect(e.yearsExperience).toBe(7);
    expect(e.city).toBe("Austin");
    expect(e.bio).toBe("Hi.");
  });

  // The same person, as the app saves them and as the résumé reader does.
  it.each([
    [
      "app-edited",
      {
        PROFESSIONAL_EXPERIENCES: [
          { jobTitle: "Staff Engineer", company: "Acme", startDate: "Jan 2022", endDate: "", current: true, description: "Led feeds." },
          { jobTitle: "Engineer", company: "Beta", startDate: "2018", endDate: "2021", current: false, description: "" },
          { jobTitle: "", company: "", startDate: "", endDate: "", current: false, description: "" },
        ],
        EDUCATION_ENTRIES: [{ degree: "BS", major: "", university: "UT Austin", graduationYear: "2018", gpa: "" }],
        CERTIFICATIONS: [{ name: "AWS", organization: "", year: "" }],
        LANGUAGES: [{ language: "Spanish", proficiency: "Fluent" }],
      },
    ],
    [
      "résumé-filled",
      {
        PROFESSIONAL_EXPERIENCES: [
          { title: "Staff Engineer", company: "Acme", dates: "Jan 2022 – Present", description: "Led feeds." },
          { title: "Engineer", company: "Beta", dates: "2018 - 2021", description: "" },
        ],
        EDUCATION_ENTRIES: [{ degree: "BS", school: "UT Austin", year: "2014 - 2018" }],
        CERTIFICATIONS: ["AWS"],
        LANGUAGES: ["Spanish (Fluent)"],
      },
    ],
  ])("puts %s rows on the sponsor's card", (_shape, rows) => {
    const e = enrichedFromPublicProfile(pub({ applicant_profile: rows }));
    expect(e.certifications).toEqual([{ name: "AWS", organization: "", year: "" }]);
    expect(e.languages).toEqual([{ language: "Spanish", proficiency: "Fluent" }]);

    const f = buildApplicantFacts({ USER_ID: "u1", name: "Ana One" } as ProfileDeckCard, e, new Date(2026, 5, 15));
    expect(f).toMatchObject({ currentTitle: "Staff Engineer", currentCompany: "Acme", years: 8 });
    expect(f.experienceGroups.map((g) => [g.company, g.roles[0].title, g.roles[0].dateLabel])).toEqual([
      ["Acme", "Staff Engineer", "Jan 2022 - Present · 4 yrs 6 mos"],
      ["Beta", "Engineer", "2018 - 2021 · 3 yrs"],
    ]);
    expect(f.education).toMatchObject([{ school: "UT Austin", degree: "BS", years: "2018" }]);
  });

  it("keeps unshipped fields empty", () => {
    const e = enrichedFromPublicProfile(pub({}));
    expect(e.targetComp).toBeNull();
    expect(e.startAvailability).toBeNull();
    expect(e.level).toBeNull();
    expect(e.workPreferences).toEqual([]);
    expect(e.experiences).toEqual([]);
  });
});

describe("sponsorFromPublicProfile", () => {
  it("maps insights, referral companies and the verified flag", () => {
    const s = sponsorFromPublicProfile(
      pub({
        BIO: "Design lead.",
        sponsor_profile: {
          INSIGHTS: JSON.stringify([{ question: "Q", answer: "A" }]),
          COMPANIES_CAN_REFER_TO: ["Acme"],
          WORK_EMAIL_VERIFIED: true,
        },
      }),
    );
    expect(s).toEqual({
      bio: "Design lead.",
      insights: [{ question: "Q", answer: "A" }],
      companiesCanReferTo: ["Acme"],
      verified: true,
    });
    expect(sponsorFromPublicProfile(pub({})).verified).toBe(false);
  });
});
