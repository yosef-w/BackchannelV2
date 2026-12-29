import { toMs } from "@/utils/serverTime";
import {
  buildReferralRows,
  findReferralFor,
  groupRows,
  needsCheckIn,
  stageInfo,
  threadFromRow,
  type RowInputs,
  type ThreadLike,
} from "../referralRows";
import type { Match, Referral, WaitlistedJob } from "../../matches/matchesQueries";
import type { ConversationRow } from "@/lib/api";

const NOW = Date.parse("2026-12-08T12:00:00Z");
const daysAgo = (d: number) => new Date(NOW - d * 86_400_000).toISOString();

const thread = (over: Partial<ThreadLike> & { id: string }): ThreadLike => ({
  status: "ACTIVE",
  otherParticipant: { id: "sp1", name: "Alex Lee", profileImageUrl: null },
  lastMessage: { content: "Hi there", createdAt: daysAgo(1) },
  unreadCount: 0,
  jobContext: { jobId: "job1", jobTitle: "Backend Engineer", company: "Plaid" },
  ...over,
});

const referral = (over: Partial<Referral> = {}): Referral => ({
  referralId: "r1",
  jobId: "job1",
  applicantUserId: "ap1",
  sponsorUserId: "sp1",
  status: "REFERRED",
  referralNote: null,
  createdAt: daysAgo(2),
  applicantFirstName: "Dana",
  applicantLastName: "Ng",
  applicantPhotoUrl: null,
  sponsorFirstName: "Alex",
  sponsorLastName: "Lee",
  sponsorPhotoUrl: null,
  jobTitle: "Backend Engineer",
  jobCompany: "Plaid",
  checkInStage: null,
  checkInUpdatedAt: null,
  lastLocalCheckInAt: null,
  ...over,
});

const match = (over: Partial<Match> = {}): Match => ({
  id: "m1",
  name: "Alex Lee",
  role: "Staff Engineer",
  company: "Plaid",
  image: "",
  status: "MATCHED",
  date: daysAgo(3),
  appliedRole: "Backend Engineer",
  experience: "",
  skills: [],
  jobId: "job1",
  sponsorUserId: "sp1",
  applicantUserId: "ap1",
  ...over,
});

const build = (over: Partial<RowInputs>) =>
  buildReferralRows({
    role: "applicant",
    conversations: [],
    matches: [],
    referrals: [],
    now: NOW,
    ...over,
  });

describe("stageInfo", () => {
  it("maps every backend stage onto the four steps", () => {
    expect(stageInfo(null)).toMatchObject({ step: 0, label: "Matched" });
    expect(stageInfo(referral())).toMatchObject({ step: 1, label: "Referred" });
    expect(stageInfo(referral({ checkInStage: "HM Interview" }))).toMatchObject({
      step: 2,
      closed: false,
    });
    expect(stageInfo(referral({ checkInStage: "Offer" }))).toMatchObject({
      step: 3,
      closed: false,
    });
    expect(stageInfo(referral({ checkInStage: "Hired" }))).toMatchObject({
      tone: "won",
      closed: true,
    });
    expect(
      stageInfo(referral({ checkInStage: "Didn't move forward" })),
    ).toMatchObject({ tone: "off", closed: true });
    expect(
      stageInfo(referral({ checkInStage: "No Longer Active" })),
    ).toMatchObject({ tone: "off", closed: true });
    expect(stageInfo(referral({ status: "WITHDRAWN" }))).toMatchObject({
      label: "Withdrawn",
      closed: true,
    });
  });
});

describe("needsCheckIn", () => {
  it("asks after a quiet week at Referred, two at an interview stage", () => {
    expect(needsCheckIn(referral({ createdAt: daysAgo(6) }), NOW)).toBe(false);
    expect(needsCheckIn(referral({ createdAt: daysAgo(8) }), NOW)).toBe(true);
    const interviewing = referral({
      createdAt: daysAgo(30),
      checkInStage: "HM Interview",
      checkInUpdatedAt: daysAgo(10),
    });
    expect(needsCheckIn(interviewing, NOW)).toBe(false);
    expect(
      needsCheckIn({ ...interviewing, checkInUpdatedAt: daysAgo(15) }, NOW),
    ).toBe(true);
  });

  it("is reset by either side's update, or this device's", () => {
    const old = referral({ createdAt: daysAgo(20) });
    expect(needsCheckIn({ ...old, checkInUpdatedAt: daysAgo(1) }, NOW)).toBe(false);
    expect(needsCheckIn({ ...old, lastLocalCheckInAt: daysAgo(1) }, NOW)).toBe(false);
  });

  it("never asks about a closed or withdrawn referral", () => {
    expect(
      needsCheckIn(referral({ createdAt: daysAgo(40), status: "WITHDRAWN" }), NOW),
    ).toBe(false);
    expect(
      needsCheckIn(
        referral({ createdAt: daysAgo(40), checkInStage: "Hired" }),
        NOW,
      ),
    ).toBe(false);
  });
});

describe("toMs", () => {
  it("reads zone-less backend timestamps as UTC", () => {
    expect(toMs("2026-12-01T10:00:00")).toBe(Date.parse("2026-12-01T10:00:00Z"));
    expect(toMs("2026-12-01T10:00:00+02:00")).toBe(
      Date.parse("2026-12-01T08:00:00Z"),
    );
    // A bare day is that day on this phone.
    expect(toMs("2026-12-01")).toBe(new Date(2026, 11, 1).getTime());
    expect(toMs(null)).toBe(0);
    expect(toMs("garbage")).toBe(0);
  });
});

describe("buildReferralRows", () => {
  it("makes one row per relationship: thread + match + referral collapse", () => {
    const rows = build({
      conversations: [thread({ id: "c1" })],
      matches: [match()],
      referrals: [referral({ checkInStage: "Recruiter Screen" })],
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      group: "progress",
      title: "Alex Lee",
      context: "Backend Engineer · Plaid",
    });
    expect(rows[0].stage).toMatchObject({ step: 2, label: "Recruiter Screen" });
  });

  it("puts unread, brand-new, and gone-quiet threads under Action needed", () => {
    const rows = build({
      conversations: [
        thread({ id: "quiet", jobContext: { jobId: "jq", jobTitle: "A", company: "X" } }),
        thread({ id: "new", lastMessage: undefined, jobContext: { jobId: "jn", jobTitle: "B", company: "Y" } }),
        thread({ id: "unread", unreadCount: 1, jobContext: { jobId: "ju", jobTitle: "C", company: "Z" } }),
      ],
      referrals: [referral({ jobId: "jq", createdAt: daysAgo(9) })],
    });
    const action = groupRows(rows).action;
    // Unread first, then the new match, then the check-in.
    expect(action.map((r) => r.key)).toEqual([
      "thread:unread",
      "thread:new",
      "thread:quiet",
    ]);
    expect(action[1].reason).toBe("New match. Say hello");
    expect(action[2]).toMatchObject({ cta: "Update", checkInReferralId: "r1" });
  });

  it("closes unmatched threads and finished referrals", () => {
    const rows = build({
      conversations: [
        thread({ id: "gone", status: "CLOSED" }),
        thread({ id: "hired", otherParticipant: { id: "sp2", name: "Bo", profileImageUrl: null } }),
      ],
      referrals: [referral({ sponsorUserId: "sp2", checkInStage: "Hired" })],
    });
    const closed = groupRows(rows).closed;
    expect(closed.map((r) => r.chip?.label).sort()).toEqual(["Hired", "Unmatched"]);
    expect(closed.find((r) => r.chip?.label === "Hired")?.chip?.tone).toBe("active");
  });

  it("pairs from the sponsor's side by applicant id", () => {
    const rows = build({
      role: "sponsor",
      conversations: [
        thread({
          id: "c1",
          otherParticipant: { id: "ap1", name: "Dana Ng", profileImageUrl: null },
        }),
      ],
      referrals: [referral({ sponsorUserId: "" })],
    });
    expect(rows).toHaveLength(1);
    expect(rows[0].stage?.label).toBe("Referred");
  });

  it("keeps referrals and matches that have no loaded thread", () => {
    const rows = build({
      matches: [match({ id: "m9", jobId: "j9", sponsorUserId: "sp9" })],
      referrals: [referral({ referralId: "r7", jobId: "j7", sponsorUserId: "sp7" })],
    });
    expect(rows.map((r) => r.source.kind).sort()).toEqual(["match", "referral"]);
  });

  it("turns interest into actions and liked roles into waiting (applicant)", () => {
    const rows = build({
      interestedSponsors: [
        {
          likeId: "l1",
          userId: "sp5",
          likedAt: daysAgo(1),
          name: "Priya S",
          firstName: "Priya",
          role: "Designer",
          company: "Stripe",
          image: "",
          jobTitle: "Product Designer",
          jobCompany: "Stripe",
        },
      ],
      likedJobs: [
        { id: "lj1", title: "Data Analyst", company: "Linear", location: "Remote", salary: "", type: "", image: "", description: "", skills: [], benefits: [], status: "PENDING", sponsorInfo: { name: "", role: "", image: "", canRefer: false } },
        { id: "lj2", title: "Matched role", company: "Ramp", location: "", salary: "", type: "", image: "", description: "", skills: [], benefits: [], status: "MATCHED", sponsorInfo: { name: "", role: "", image: "", canRefer: false } },
      ],
    });
    const g = groupRows(rows);
    expect(g.action[0]).toMatchObject({ reason: "Wants to refer you", cta: "View" });
    // The matched liked role is already a conversation — not repeated.
    expect(g.waiting.map((r) => r.title)).toEqual(["Data Analyst"]);
  });

  it("turns sponsor requests and interested applicants into actions (sponsor)", () => {
    const rows = build({
      role: "sponsor",
      sponsorRequests: [
        {
          requestId: "q1",
          applicantUserId: "ap3",
          applicantName: "Sam Rivera",
          applicantPhoto: null,
          jobId: "j3",
          jobTitle: "PM",
          jobCompany: "Acme",
          createdAt: daysAgo(1),
        },
      ],
    });
    expect(rows[0]).toMatchObject({
      group: "action",
      cta: "Review",
      reason: "Asked you to sponsor this role",
    });
  });
});

describe("findReferralFor", () => {
  it("matches on role + person, newest first", () => {
    const refs = [
      referral({ referralId: "new", createdAt: daysAgo(1) }),
      referral({ referralId: "old", createdAt: daysAgo(30) }),
    ];
    expect(findReferralFor(refs, "applicant", "job1", "sp1")?.referralId).toBe("new");
    expect(findReferralFor(refs, "applicant", "job2", "sp1")).toBeUndefined();
  });
});

describe("threadFromRow", () => {
  it("reads a raw conversation from the viewer's side", () => {
    const raw = {
      CONVERSATION_ID: "c1",
      JOB_ID: "j1",
      APPLICANT_USER_ID: "ap1",
      SPONSOR_USER_ID: "sp1",
      STATUS: "ACTIVE",
      APPLICANT_HAS_UNREAD: true,
      SPONSOR_HAS_UNREAD: false,
      APPLICANT_FIRST_NAME: "Dana",
      APPLICANT_LAST_NAME: "Ng",
      SPONSOR_FIRST_NAME: "Alex",
      SPONSOR_LAST_NAME: "Lee",
      TITLE: "Backend Engineer",
      LAST_BODY: "hey",
      LAST_AT: daysAgo(1),
      SPONSOR_PHOTO_URL: null,
      APPLICANT_PHOTO_URL: null,
      SPONSOR_JOB_TITLE: null,
      SPONSOR_COMPANY: null,
      COMPANY: "Plaid",
      APPLICANT_POSITIONS: null,
    } as ConversationRow;
    expect(threadFromRow(raw, "applicant")).toMatchObject({
      otherParticipant: { id: "sp1", name: "Alex Lee" },
      unreadCount: 1,
    });
    expect(threadFromRow(raw, "sponsor")).toMatchObject({
      otherParticipant: { id: "ap1", name: "Dana Ng" },
      unreadCount: 0,
    });
  });
});

describe("a finished referral with a new message", () => {
  it("comes back to Your move until it's read", () => {
    const hired = [referral({ checkInStage: "Hired" })];
    const unread = build({ conversations: [thread({ id: "c1", unreadCount: 1 })], referrals: hired });
    expect(unread[0]).toMatchObject({ group: "action", kind: "message", unread: true, muted: false });
    const read = build({ conversations: [thread({ id: "c1" })], referrals: hired });
    expect(read[0]).toMatchObject({ group: "closed", what: "Hired" });
    // Unmatched chats are shut, so they stay closed either way.
    const gone = build({ conversations: [thread({ id: "c1", status: "CLOSED", unreadCount: 1 })] });
    expect(gone[0]).toMatchObject({ group: "closed", unread: false });
  });
});

describe("waitlisted roles that found a sponsor", () => {
  const waitlisted = (over: Partial<WaitlistedJob> = {}): WaitlistedJob => ({
    waitlist_id: "w1",
    job_id: "ats1",
    status: "SPONSORED",
    waitlisted_at: daysAgo(3),
    title: "Data Lead",
    organization: "Acme",
    location: "Reno, NV",
    employment_type: null,
    is_remote: false,
    experience_level: null,
    is_now_sponsored: true,
    sponsored_job_id: "job1",
    ...over,
  });

  it("shows once when two sponsors pick up the same role", () => {
    const rows = build({ waitlistedJobs: [waitlisted(), waitlisted({ sponsored_job_id: "job2" })] });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ kind: "door", verb: "Connect", jobCompany: "Acme" });
  });

  it("gives way to the conversation or the sponsor's own ask", () => {
    const withThread = build({
      conversations: [thread({ id: "c1" })],
      waitlistedJobs: [waitlisted(), waitlisted({ sponsored_job_id: "job2" })],
    });
    expect(withThread.map((r) => r.kind)).toEqual(["stage"]);
  });

  it("skips an expired listing instead of printing null", () => {
    const expired = { title: null, organization: null, location: null } as unknown as Partial<WaitlistedJob>;
    expect(build({ waitlistedJobs: [waitlisted(expired)] })).toEqual([]);
  });
});
