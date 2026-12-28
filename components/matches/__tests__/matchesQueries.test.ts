import * as api from "@/lib/api";
import {
  fetchSponsoredJobEnrichment,
  interestedApplicantsQuery,
  likedJobsQuery,
  matchesQuery,
  pendingWithdrawals,
  referralsQuery,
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

describe("interestedApplicantsQuery across roles", () => {
  const like = (id: string) => ({ STATUS: "ACTIVE", APPLICANT_USER_ID: id, FIRST_NAME: "Bo", LIKED_AT: "2026-12-01T00:00:00" });
  const jobs = [
    { JOB_ID: "p1", SPONSOR_ID: "s", IS_ACTIVE: true, TITLE: "One", COMPANY: "C" },
    { JOB_ID: "p2", SPONSOR_ID: "s", IS_ACTIVE: true, TITLE: "Two", COMPANY: "C" },
  ];
  const answers = (byJob: Record<string, () => Promise<unknown>>) => {
    returns(mocked.getMyJobs, { jobs });
    (mocked.getJobApplicantsLikes as jest.Mock).mockImplementation((id: string) => byJob[id]());
  };
  const run = () => interestedApplicantsQuery("sponsor").queryFn();

  it("lists someone once for each role they liked", async () => {
    answers({
      p1: async () => ({ applicants: [like("a"), like("a")] }),
      p2: async () => ({ applicants: [like("a")] }),
    });
    expect((await run()).map((r) => [r.applicantUserId, r.jobId]).sort()).toEqual([["a", "p1"], ["a", "p2"]]);
  });

  it("says so when one role's people couldn't be read", async () => {
    answers({
      p1: async () => ({ applicants: [like("a")] }),
      p2: async () => { throw new Error("Server error"); },
    });
    expect((await run()).map((r) => r.listIncomplete)).toEqual([true]);
    answers({
      p1: async () => ({ applicants: [] }),
      p2: async () => { throw new Error("Server error"); },
    });
    await expect(run()).rejects.toThrow("Server error");
  });

  it("a role closed a moment ago isn't a failure", async () => {
    answers({
      p1: async () => ({ applicants: [like("a")] }),
      p2: async () => { throw new Error("Not found"); },
    });
    expect((await run()).some((r) => r.listIncomplete)).toBe(false);
  });
});

it("a hybrid role isn't placed in Remote, and one name is enough", async () => {
  returns(mocked.getLikedJobs, [
    { LIKE_ID: "l1", JOB_ID: "p1", TITLE: "T", COMPANY: "C", LOCATION: null, REMOTE_OPTION: true, WORK_ARRANGEMENT: "Hybrid", SPONSOR_FIRST_NAME: "Sam", SPONSOR_LAST_NAME: null },
  ]);
  const [row] = await likedJobsQuery("applicant").queryFn();
  expect(row.location).toBe("");
  expect(row.sponsorInfo.name).toBe("Sam");
});

it("a referral being withdrawn stays withdrawn through a refetch", async () => {
  returns(mocked.listReferrals, { referrals: [{ REFERRAL_ID: "r1", STATUS: "REFERRED", CREATED_AT: "2026-12-01T00:00:00" }] });
  pendingWithdrawals.add("r1");
  expect((await referralsQuery("sponsor").queryFn())[0].status).toBe("WITHDRAWN");
  // The chat reads this list too: a short one offers "Refer" twice.
  expect(mocked.listReferrals).toHaveBeenCalledWith(expect.objectContaining({ limit: 200 }));
  pendingWithdrawals.delete("r1");
  expect((await referralsQuery("sponsor").queryFn())[0].status).toBe("REFERRED");
});

it("finds a posting whose stored title still has web codes in it", async () => {
  const stored = { JOB_ID: "p1", TITLE: "Senior R&amp;D Lead", COMPANY: "AT&amp;T", DESCRIPTION: "Build it" };
  // The server searches the text as stored, ignoring case.
  mocked.getSponsoredJobs.mockImplementation((async (f: { title?: string; company?: string }) => ({
    jobs: [stored].filter((j) => j.TITLE.includes(f.title ?? "") && j.COMPANY.includes(f.company ?? "")),
  })) as never);
  const found = await fetchSponsoredJobEnrichment({ jobId: "p1", title: "Senior R&D Lead", company: "AT&T" });
  expect(found).toMatchObject({ title: "Senior R&D Lead", company: "AT&T", description: "Build it" });
});
