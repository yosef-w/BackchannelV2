import {
  buildReferralRows,
  daysQuiet,
  stageInfo,
  stageWhat,
  type RowInputs,
  type ThreadLike,
} from "../referralRows";
import {
  fitLines,
  orderQueue,
  quickCheckInChips,
  upNextContent,
} from "../upNext";
import type {
  InterestedApplicant,
  InterestedSponsor,
  Referral,
  WaitlistedJob,
} from "../../matches/matchesQueries";
import { setThreadIntent, takeThreadIntent } from "../../messages/threadIntent";
import { suggestedOpener } from "../../messages/conversationStarters";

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

const sponsor = (over: Partial<InterestedSponsor> = {}): InterestedSponsor => ({
  likeId: "l1",
  userId: "sp9",
  likedAt: daysAgo(1),
  name: "Maya Chen",
  firstName: "Maya",
  role: "Staff Engineer",
  company: "Stripe",
  image: "",
  jobId: "job9",
  jobTitle: "Product Designer",
  jobCompany: "Stripe",
  ...over,
});

const applicant = (over: Partial<InterestedApplicant> = {}): InterestedApplicant => ({
  applicantUserId: "ap9",
  likedAt: daysAgo(1),
  name: "Jordan Park",
  image: "",
  roleType: "Frontend",
  location: "Austin, TX",
  industry: "Fintech",
  skills: ["React", "TypeScript", "Figma"],
  jobId: "job5",
  jobTitle: "Frontend Engineer",
  jobCompany: "Plaid",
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

describe("row kinds: one meaning, one plain line, one verb", () => {
  it("names every applicant-side row", () => {
    const rows = build({
      conversations: [
        thread({ id: "c1", unreadCount: 1 }),
        thread({
          id: "c2",
          otherParticipant: { id: "sp2", name: "Sam Ruiz", profileImageUrl: null },
          jobContext: { jobId: "job2", jobTitle: "PM", company: "Ramp" },
          lastMessage: undefined,
        }),
      ],
      interestedSponsors: [sponsor()],
    });
    const byKey = Object.fromEntries(rows.map((r) => [r.key, r]));
    expect(byKey["thread:c1"]).toMatchObject({
      kind: "message",
      what: "Sent you a message",
      verb: "Reply",
    });
    expect(byKey["thread:c2"]).toMatchObject({ kind: "match", verb: "Say hi" });
    expect(byKey["interest:l1"]).toMatchObject({
      kind: "refer",
      what: "Wants to refer you",
      verb: "Connect",
    });
  });

  it("a quiet referral says how long it's been quiet", () => {
    const rows = build({
      conversations: [thread({ id: "c1" })],
      referrals: [referral({ createdAt: daysAgo(9) })],
    });
    expect(rows[0]).toMatchObject({
      kind: "quiet",
      what: "No update in 9 days",
      verb: "Update",
      quietDays: 9,
    });
  });

  it("moving rows read their stage in plain words, from each side", () => {
    const r = referral({ checkInStage: "HM Interview" });
    const rows = build({ conversations: [thread({ id: "c1" })], referrals: [r] });
    expect(rows[0]).toMatchObject({
      kind: "stage",
      what: "Interviewing · HM Interview",
    });
    expect(stageWhat(stageInfo(referral()), "sponsor")).toBe(
      "Referred · with the company",
    );
    expect(stageWhat(stageInfo(null), "sponsor")).toBe(
      "Matched · not referred yet",
    );
  });

  it("closed rows say how they ended", () => {
    const rows = build({
      conversations: [thread({ id: "c1" })],
      referrals: [referral({ checkInStage: "Hired" })],
    });
    expect(rows[0]).toMatchObject({ kind: "closed", what: "Hired" });
  });

  it("sponsor side: requests and interested applicants", () => {
    const rows = buildReferralRows({
      role: "sponsor",
      conversations: [],
      matches: [],
      referrals: [],
      now: NOW,
      interestedApplicants: [applicant()],
      sponsorRequests: [
        {
          requestId: "q1",
          applicantUserId: "ap3",
          applicantName: "Lee Wu",
          applicantPhoto: null,
          jobId: "job3",
          jobTitle: "Data Analyst",
          jobCompany: "Plaid",
          createdAt: daysAgo(1),
        },
      ],
    });
    const kinds = rows.map((r) => [r.kind, r.verb]);
    expect(kinds).toEqual(
      expect.arrayContaining([
        ["refer", "Connect"],
        ["request", "Review"],
      ]),
    );
  });

  it("daysQuiet never says zero", () => {
    expect(daysQuiet(referral({ createdAt: daysAgo(0) }), NOW)).toBe(1);
  });
});

describe("quickCheckInChips", () => {
  it("offers the next real step, and the right ending for each side", () => {
    expect(quickCheckInChips("Referred", "applicant")).toEqual([
      { label: "Still waiting", stage: "Referred" },
      { label: "Interviewing", stage: "Recruiter Screen" },
      { label: "Got an offer", stage: "Offer" },
      { label: "It ended", stage: "Didn't move forward" },
    ]);
    expect(quickCheckInChips("HM Interview", "sponsor")).toEqual([
      { label: "No change", stage: "HM Interview" },
      { label: "Next round", stage: "Final Round" },
      { label: "Got an offer", stage: "Offer" },
      { label: "It ended", stage: "No Longer Active" },
    ]);
    expect(quickCheckInChips("Final Round", "applicant").map((c) => c.label)).toEqual([
      "Still waiting",
      "Got an offer",
      "It ended",
    ]);
    expect(quickCheckInChips("Offer", "applicant").map((c) => c.stage)).toEqual([
      "Offer",
      "Hired",
      "Didn't move forward",
    ]);
  });
});

describe("fitLines", () => {
  it("leads with the skills the role actually lists", () => {
    expect(
      fitLines(applicant(), ["typescript", "React", "GraphQL"]),
    ).toEqual([
      "Has 2 skills your role lists: React, TypeScript",
      "Looking for Frontend roles",
      "Based in Austin, TX",
    ]);
  });
  it("falls back to their skills when nothing overlaps", () => {
    expect(fitLines({ skills: ["Go"] }, ["Rust"])).toEqual(["Skills: Go"]);
    expect(fitLines({ skills: [] })).toEqual([]);
  });
});

describe("orderQueue", () => {
  const rows = build({
    interestedSponsors: [
      sponsor({ likeId: "a", likedAt: daysAgo(1) }),
      sponsor({ likeId: "b", likedAt: daysAgo(2) }),
      sponsor({ likeId: "c", likedAt: daysAgo(3) }),
    ],
  });
  const keys = (list: { key: string }[]) => list.map((r) => r.key);

  it("Not now sends a row to the back, in snooze order", () => {
    expect(keys(orderQueue(rows, ["interest:a"]))).toEqual([
      "interest:b",
      "interest:c",
      "interest:a",
    ]);
  });
  it("a tapped row comes to the front", () => {
    expect(keys(orderQueue(rows, [], "interest:c"))[0]).toBe("interest:c");
  });
  it("ignores keys that are gone", () => {
    expect(orderQueue(rows, ["interest:zzz"])).toHaveLength(3);
  });
});

describe("upNextContent", () => {
  it("applicant: a sponsor's interest is one Connect away", () => {
    const [row] = build({ interestedSponsors: [sponsor()] });
    const c = upNextContent(row, "applicant");
    expect(c.headline).toBe("Maya wants to refer you");
    expect(c.explain).toContain("Maya works at Stripe");
    expect(c.primary).toEqual({ label: "Connect", action: "connect" });
  });

  it("sponsor: the math is done — why they fit comes with the ask", () => {
    const rows = buildReferralRows({
      role: "sponsor",
      conversations: [],
      matches: [],
      referrals: [],
      now: NOW,
      interestedApplicants: [applicant()],
    });
    const c = upNextContent(rows[0], "sponsor", { roleSkills: ["React"] });
    expect(c.headline).toBe("Jordan wants a referral for Frontend Engineer");
    expect(c.fit?.[0]).toBe("Has React, which your role lists");
    expect(c.primary?.action).toBe("connect");
  });

  it("sponsor: an unread thread with no referral offers Refer", () => {
    const rows = buildReferralRows({
      role: "sponsor",
      conversations: [
        thread({
          id: "c1",
          unreadCount: 1,
          otherParticipant: { id: "ap1", name: "Dana Ng", profileImageUrl: null },
        }),
      ],
      matches: [],
      referrals: [],
      now: NOW,
    });
    const c = upNextContent(rows[0], "sponsor");
    expect(c.quote).toBe("Hi there");
    expect(c.primary?.action).toBe("reply");
    expect(c.secondary).toEqual({ label: "Refer Dana", action: "refer" });
  });

  it("quiet referral: one-tap chips plus a way to the full sheet", () => {
    const rows = build({
      conversations: [thread({ id: "c1" })],
      referrals: [referral({ createdAt: daysAgo(9) })],
    });
    const c = upNextContent(rows[0], "applicant");
    expect(c.headline).toBe("Any news on Backend Engineer?");
    expect(c.chips?.[0]).toEqual({ label: "Still waiting", stage: "Referred" });
    expect(c.secondary?.action).toBe("moreOptions");
    expect(c.primary).toBeUndefined();
  });

  it("waitlisted role got a sponsor: names the company, never the city", () => {
    const headline = (organization: string) => {
      const [row] = buildReferralRows({
        role: "applicant",
        conversations: [],
        matches: [],
        referrals: [],
        waitlistedJobs: [
          {
            waitlist_id: "w1",
            job_id: "job5",
            status: "WAITLISTED",
            waitlisted_at: daysAgo(3),
            title: "Data Analyst",
            organization,
            location: "Austin, TX",
            employment_type: null,
            is_remote: false,
            experience_level: null,
            is_now_sponsored: true,
            sponsored_job_id: "job6",
          } as WaitlistedJob,
        ],
        now: NOW,
      });
      return upNextContent(row, "applicant").headline;
    };
    expect(headline("Stripe")).toBe("Someone at Stripe can refer you");
    expect(headline("")).toBe("Someone can refer you now");
  });

  it("new match: Say hi", () => {
    const rows = build({ conversations: [thread({ id: "c1", lastMessage: undefined })] });
    expect(upNextContent(rows[0], "applicant").primary).toEqual({
      label: "Say hi",
      action: "sayHi",
    });
  });
});

describe("thread intents", () => {
  it("only the named conversation takes it, and only once", () => {
    setThreadIntent("c1", { draft: "Hi!" });
    expect(takeThreadIntent("c2")).toBeNull();
    expect(takeThreadIntent("c1")).toEqual({ draft: "Hi!", openReferral: undefined });
    expect(takeThreadIntent("c1")).toBeNull();
  });
  it("expires after a minute", () => {
    const spy = jest.spyOn(Date, "now").mockReturnValue(1_000);
    setThreadIntent("c1", { openReferral: true });
    spy.mockReturnValue(1_000 + 61_000);
    expect(takeThreadIntent("c1")).toBeNull();
    spy.mockRestore();
  });
  it("the suggested opener greets them and asks the first starter", () => {
    expect(
      suggestedOpener("Alex", { jobContext: { jobTitle: "PM", company: "Ramp" } }, "applicant"),
    ).toBe("Hi Alex! What's the team culture like at Ramp?");
  });
});

describe("awkward data", () => {
  it("keeps a title that contains the separator whole", () => {
    const [row] = build({
      conversations: [
        thread({
          id: "c1",
          lastMessage: undefined,
          jobContext: { jobId: "job1", jobTitle: "Engineer · Platform", company: "Plaid" },
        }),
      ],
    });
    expect(row).toMatchObject({ jobTitle: "Engineer · Platform", jobCompany: "Plaid" });
    expect(upNextContent(row, "applicant").explain).toContain("matched on Engineer · Platform.");
  });

  it("reads naturally when the other person has no name", () => {
    const nameless = [
      referral({
        createdAt: daysAgo(9),
        sponsorFirstName: null,
        sponsorLastName: null,
        applicantFirstName: null,
        applicantLastName: null,
      }),
    ];
    const [a] = build({ referrals: nameless });
    expect(upNextContent(a, "applicant").explain).toContain("keeps your sponsor in the loop");
    const [s] = build({ role: "sponsor", referrals: nameless });
    expect(upNextContent(s, "sponsor").headline).toBe("Any news on this applicant?");
  });

  it("a waitlisted role that found a sponsor connects from the card", () => {
    const [row] = build({
      waitlistedJobs: [
        { waitlist_id: "w1", job_id: "j", title: "Data Lead", organization: "Acme", is_now_sponsored: true, sponsored_job_id: "p1" } as WaitlistedJob,
      ],
    });
    const c = upNextContent(row, "applicant");
    expect(c.primary).toEqual({ label: "Connect", action: "connect" });
    expect(c.explain).not.toContain("today's roles");
  });
});
