// Sponsor links in the Referrals tab: a role asked for through someone's
// link reads "Asked via <First>'s link" instead of "Interest sent". The
// liked-jobs fields are additive — a backend without them changes nothing.

jest.mock("@/lib/analytics/mixpanel", () => ({ trackApiError: jest.fn() }));
jest.mock("@/lib/sentry", () => ({
  logBreadcrumb: jest.fn(),
  captureApiServerError: jest.fn(),
  Sentry: {},
}));
jest.mock("@/stores/useAuthStore", () => ({
  useAuthStore: { getState: () => ({ accessToken: null, role: null }) },
}));
jest.mock("@react-native-async-storage/async-storage", () =>
  require("@react-native-async-storage/async-storage/jest/async-storage-mock"),
);

import { buildReferralRows, likedWhat } from "../referralRows";
import { likeSourceFields, type JobOpportunity } from "../../matches/matchesQueries";

const job = (over: Partial<JobOpportunity> = {}): JobOpportunity => ({
  id: "lj1",
  title: "Senior Product Designer",
  company: "Lumen",
  location: "New York",
  salary: "",
  type: "",
  image: "",
  description: "",
  skills: [],
  benefits: [],
  status: "PENDING",
  likedAt: "2026-12-12T10:00:00Z",
  sponsorInfo: { name: "", role: "", image: "", canRefer: false },
  ...over,
});

describe("likeSourceFields", () => {
  it("reads a link like and its sponsor's first name", () => {
    expect(likeSourceFields({ SOURCE: "link", SPONSOR_FIRST_NAME: "Yosef" })).toEqual({
      likeSource: "link",
      linkSponsorFirstName: "Yosef",
    });
    expect(likeSourceFields({ SOURCE: " LINK ", SPONSOR_FIRST_NAME: "Mary Ann" })).toEqual({
      likeSource: "link",
      linkSponsorFirstName: "Mary",
    });
  });
  it("is empty when the backend predates the field, or sends junk", () => {
    expect(likeSourceFields({})).toEqual({});
    expect(likeSourceFields({ SOURCE: null })).toEqual({});
    expect(likeSourceFields({ SOURCE: "carrier-pigeon" })).toEqual({});
  });
  it("never names a sponsor for a deck like", () => {
    expect(likeSourceFields({ SOURCE: "deck", SPONSOR_FIRST_NAME: "Yosef" })).toEqual({
      likeSource: "deck",
    });
  });
});

describe("liked rows", () => {
  it("say where a link request came from", () => {
    expect(likedWhat(job({ likeSource: "link", linkSponsorFirstName: "Yosef" }))).toBe(
      "Asked via Yosef's link",
    );
    expect(likedWhat(job({ likeSource: "link" }))).toBe("Asked via their link");
  });
  it("keep today's line otherwise", () => {
    expect(likedWhat(job())).toBe("Interest sent");
    expect(likedWhat(job({ likeSource: "deck" }))).toBe("Interest sent");
  });
  it("land in Waiting with the subtitle", () => {
    const rows = buildReferralRows({
      role: "applicant",
      conversations: [],
      matches: [],
      referrals: [],
      likedJobs: [
        job({ likeSource: "link", linkSponsorFirstName: "Yosef" }),
        job({ id: "lj2", title: "Design Lead", likedAt: "2026-12-11T10:00:00Z" }),
      ],
      now: Date.parse("2026-12-17T12:00:00Z"),
    });
    const waiting = rows.filter((r) => r.group === "waiting");
    expect(waiting.map((r) => [r.title, r.what])).toEqual([
      ["Senior Product Designer", "Asked via Yosef's link"],
      ["Design Lead", "Interest sent"],
    ]);
  });
});
