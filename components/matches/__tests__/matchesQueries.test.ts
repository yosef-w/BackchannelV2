import * as api from "@/lib/api";
import {
  interestedApplicantsQuery,
  matchesQuery,
  sponsorRequestsQuery,
  waitlistedJobsQuery,
} from "../matchesQueries";
import {
  clearSponsorRequestCache,
  markSponsorRequestAccepted,
} from "@/utils/sponsorRequestCache";

jest.mock("@react-native-async-storage/async-storage", () =>
  require("@react-native-async-storage/async-storage/jest/async-storage-mock"),
);
jest.mock("@/lib/analytics/mixpanel", () => new Proxy({}, { get: () => jest.fn() }));
jest.mock("@/lib/api");
const mocked = api as jest.Mocked<typeof api>;
const returns = (fn: unknown, value: unknown) =>
  (fn as jest.Mock).mockResolvedValue(value);

beforeEach(() => jest.clearAllMocks());

const request = (over: object) => ({
  REQUEST_ID: "q1",
  APPLICANT_USER_ID: "ap1",
  JOB_ID: "ats1",
  JOB_TITLE: "Data Lead",
  JOB_COMPANY: "Acme",
  COMPANY: "Acme",
  ...over,
});

describe("sponsorRequestsQuery", () => {
  it("drops only the request they accepted, closed roles and expired listings", async () => {
    await markSponsorRequestAccepted("q1");
    returns(mocked.getSponsorRequests, {
      requests: [
        request({}),
        request({ REQUEST_ID: "other-person", APPLICANT_USER_ID: "ap2" }),
        request({ REQUEST_ID: "q2", JOB_ID: "ats2" }),
        request({ REQUEST_ID: "q3", JOB_ID: "ats3", JOB_TITLE: "Acme role", JOB_COMPANY: null }),
      ],
    });
    returns(mocked.getMyJobs, {
      jobs: [
        { JOB_ID: "p1", REFERENCE_JOB_ID: "ats1", IS_ACTIVE: true },
        { JOB_ID: "p2", REFERENCE_JOB_ID: "ats2", IS_ACTIVE: false },
      ],
    });
    const rows = await sponsorRequestsQuery("sponsor").queryFn();
    // Someone else who asked for the same role is still waiting.
    expect(rows.map((r) => r.requestId)).toEqual(["other-person"]);
    await clearSponsorRequestCache();
  });

  it("still lists requests when the sponsor's own jobs can't be read", async () => {
    returns(mocked.getSponsorRequests, { requests: [request({})] });
    (mocked.getMyJobs as jest.Mock).mockRejectedValue(new Error("500"));
    expect(await sponsorRequestsQuery("sponsor").queryFn()).toHaveLength(1);
  });
});

describe("waitlistedJobsQuery", () => {
  it("drops roles they've already answered", async () => {
    const job = { waitlist_id: "w1", job_id: "ats1", title: "Data Lead", is_now_sponsored: true };
    returns(mocked.getWaitlistedJobs, {
      jobs: [
        { ...job, sponsored_job_id: "p1" },
        { ...job, sponsored_job_id: "p2" },
        { ...job, waitlist_id: "w2", is_now_sponsored: false, sponsored_job_id: null },
      ],
    });
    returns(mocked.getLikedJobs, [{ JOB_ID: "p2" }]);
    const rows = await waitlistedJobsQuery("applicant").queryFn();
    expect(rows.map((r) => r.waitlist_id)).toEqual(["w2"]);
  });
});

it("reads the role an applicant wants, not their account type", async () => {
  returns(mocked.getMyJobs, { jobs: [{ JOB_ID: "p1", SPONSOR_ID: "s", IS_ACTIVE: true, TITLE: "T", COMPANY: "C" }] });
  const row = { STATUS: "ACTIVE", FIRST_NAME: "Bo", ROLE_TYPE: "Applicant", LIKED_AT: "2026-12-01T00:00:00" };
  returns(mocked.getJobApplicantsLikes, {
    applicants: [
      { ...row, APPLICANT_USER_ID: "a", POSITIONS: '["Designer", "PM"]' },
      { ...row, APPLICANT_USER_ID: "b", POSITIONS: "null" },
    ],
  });
  const rows = await interestedApplicantsQuery("sponsor").queryFn();
  expect(rows.map((r) => r.roleType)).toEqual(["Designer", ""]);
});

it("keeps a match's date as ISO so rows can sort and format it", async () => {
  returns(mocked.getMatches, { job_matches: [{ LIKE_ID: "l", MATCHED_AT: "2026-12-28T11:00:08+00:00" }] });
  expect((await matchesQuery("applicant").queryFn())[0].date).toBe("2026-12-28T11:00:08+00:00");
});
