/**
 * enrichedProfile — the one public-profile → card mapping shared by the
 * sponsor deck and the Profile preview:
 *   1. tolerates JSON strings, arrays and comma lists
 *   2. leaves unshipped fields null rather than inventing them
 *   3. maps the sponsor side for applicants' role cards
 */

import type { PublicProfileResponse } from "@/lib/api";
import { enrichedFromPublicProfile, sponsorFromPublicProfile } from "../enrichedProfile";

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
    expect(e.experiences).toEqual([{ company: "Acme" }]);
    expect(e.education).toEqual([{ school: "UT" }]);
    expect(e.certifications).toEqual([]);
    expect(e.skills).toEqual(["Go", "Kafka"]);
    expect(e.workPreferences).toEqual(["Remote", "Full-time"]);
    expect(e.yearsExperience).toBe(7);
    expect(e.city).toBe("Austin");
    expect(e.bio).toBe("Hi.");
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
