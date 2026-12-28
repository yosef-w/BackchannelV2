/**
 * The Feed deck's decisions, on the real HomeView and jobs store with its
 * children stubbed: who is on screen, which role a Connect goes to, and
 * what's left after a report, a pass or a failed load.
 */
import React from "react";
import { act, render } from "@testing-library/react-native";
import { AppState } from "react-native";
import { HomeView } from "../HomeView";
import { clearHeldDecision } from "../home/heldDecision";
import { useJobsStore } from "@/stores/useJobsStore";
import { pendingStops } from "@/components/jobs/pendingStops";
import { useToastStore } from "@/stores/useToastStore";
import * as api from "@/lib/api";

// Latest props of each stubbed child; null once it unmounts.
const mockShown: Record<string, any> = {};
function mockStub(name: string) {
  const ReactLib = jest.requireActual("react");
  return function Stub(props: any) {
    const last = ReactLib.useRef(null);
    last.current = mockShown[name] = props;
    ReactLib.useEffect(
      () => () => {
        // A keyed replacement may already have taken the slot.
        if (mockShown[name] === last.current) mockShown[name] = null;
      },
      [],
    );
    return null;
  };
}

jest.mock("@/lib/api");
const mockInvalidate = jest.fn();
jest.mock("@tanstack/react-query", () => ({
  useQueryClient: () => ({ invalidateQueries: mockInvalidate }),
}));
jest.mock("@/lib/analytics/mixpanel", () => new Proxy({}, { get: () => jest.fn() }));
jest.mock("expo-router", () => ({ useRouter: () => ({ navigate: jest.fn() }) }));
jest.mock("expo-image", () => ({ Image: { prefetch: jest.fn() } }));
jest.mock("@/components/ui/icons", () => new Proxy({}, { get: () => () => null }));
jest.mock("@react-native-async-storage/async-storage", () => ({
  __esModule: true,
  default: {
    getItem: jest.fn(async () => null),
    setItem: jest.fn(async () => {}),
    removeItem: jest.fn(async () => {}),
  },
}));
jest.mock("@/stores/useSubscriptionStore", () => {
  const state = { isPremium: false, packages: [] };
  const hook = (sel: (s: typeof state) => unknown) => sel(state);
  hook.getState = () => state;
  return { useSubscriptionStore: hook };
});
const mockProfile: any = { data: null, workEmailVerified: true, lastSyncedAt: 1, userId: "me" };
jest.mock("@/stores/useUserProfileStore", () => {
  const hook = (sel: (s: unknown) => unknown) => sel(mockProfile);
  hook.getState = () => mockProfile;
  return { useUserProfileStore: hook };
});
jest.mock("@/lib/heldLikes", () => ({ getHeldLikes: jest.fn(async () => []) }));
jest.mock("@/lib/dailyLikeLimit", () => ({}));
jest.mock("@/lib/invite", () => ({}));
jest.mock("@/lib/ratingPrompt", () => ({ maybeRequestReview: jest.fn(async () => {}) }));
jest.mock("../home/sponsor", () => ({
  SponsorApplicantCard: mockStub("SponsorCard"),
  DecisionPills: mockStub("Pills"),
  FLOATING_NAV_CLEARANCE: 0,
  floatingActionsBottom: () => 0,
}));
jest.mock("../home/applicant/JobBriefCard", () => ({ JobBriefCard: mockStub("JobCard") }));
jest.mock("../home/AlreadyLikedOverlay", () => ({ AlreadyLikedOverlay: mockStub("Liked") }));
jest.mock("../home/DeckDoneCard", () => ({ DeckDoneCard: mockStub("Done") }));
jest.mock("../home/SkeletonCard", () => ({ SkeletonCard: mockStub("Skeleton") }));
jest.mock("../home/JobSwitcherSheet", () => ({ JobSwitcherSheet: mockStub("Switcher") }));
jest.mock("../home/sponsor/SponsorDivider", () => ({ SponsorDivider: mockStub("Divider") }));
jest.mock("../ui/ReportUserSheet", () => ({ ReportUserSheet: mockStub("Report") }));
jest.mock("../ProfileCompletionModal", () => ({ ProfileCompletionModal: mockStub("Gate") }));
jest.mock("../home/ApplicantProfileCard", () => ({ ApplicantProfileCard: () => null }));
jest.mock("../home/JobCardContent", () => ({ JobCardContent: () => null }));
jest.mock("../home/plates/PlateDeck", () => ({ PlateDeck: () => null }));
jest.mock("../home/VerdictBar", () => ({ VerdictBar: () => null }));
jest.mock("../home/FullBioModal", () => ({ FullBioModal: () => null }));
jest.mock("../home/GateLine", () => ({ GateLine: () => null }));
jest.mock("../home/JobDescriptionModal", () => ({ JobDescriptionModal: () => null }));
jest.mock("../home/LikeLimitGateModal", () => ({ LikeLimitGateModal: () => null }));
jest.mock("../premium/PremiumSheet", () => ({ PremiumSheet: () => null }));
jest.mock("../home/MatchCelebrationModal", () => ({ MatchCelebrationModal: () => null }));
jest.mock("../home/WorkEmailVerificationModal", () => ({ WorkEmailVerificationModal: () => null }));
jest.mock("../ui/CompanyLogo", () => ({ CompanyLogo: () => null }));
jest.mock("../ui/ScreenContainer", () => ({ ScreenContainer: (p: any) => p.children }));
jest.mock("../ui/PressableScale", () => ({ PressableScale: (p: any) => p.children }));
jest.mock("../ui/HomeIntro", () => ({ HomeIntro: () => null, HOME_INTRO_PENDING_KEY: "k" }));
jest.mock("../home/SentNote", () => ({ SentNote: () => null }));
jest.mock("@/components/matches/JobSheetKit", () => ({ QuietAction: () => null }));

const m = api as jest.Mocked<typeof api>;

const person = (id: string, name: string, asked = true) =>
  ({ USER_ID: id, FIRST_NAME: name, LAST_NAME: "X", HAS_LIKED_JOB: asked }) as any;
const pack = (...profiles: any[]) => ({ profiles, total_count: profiles.length });
const role = (id: string, waiting: number) =>
  ({ JOB_ID: id, TITLE: `Role ${id}`, COMPANY: "Co", PENDING_LIKES_COUNT: waiting }) as any;
const apiJob = (id: string, company: string, sponsorId: string | null) =>
  ({
    ID: id,
    TITLE: `T${id}`,
    ORGANIZATION: company,
    DESCRIPTION_TEXT: "d",
    DATE_POSTED: "2026-12-01",
    LOCATIONS_DERIVED: "[]",
    AI_KEY_SKILLS: "[]",
    AI_JOB_HIGHLIGHTS: "[]",
    job_type: sponsorId ? "sponsored" : "ats",
    sponsor: sponsorId ? { user_id: sponsorId, name: "Emily R" } : null,
  }) as any;
const COMPLETE = {
  personal: { firstName: "A", lastName: "B", email: "e", profileImage: "p", address: { city: "x" } },
  professional: { title: "t", summary: "s", experiences: [{ jobTitle: "a", company: "b" }] },
  education: { entries: [{ degree: "d", university: "u", graduationYear: "2020" }] },
  skills: ["x"],
};

const settle = async (ms = 0) => {
  for (let i = 0; i < 4; i++) await act(async () => {});
  if (ms) await act(async () => jest.advanceTimersByTime(ms));
  for (let i = 0; i < 4; i++) await act(async () => {});
};
const mount = async (userType: "sponsor" | "applicant") => {
  const r = render(<HomeView userType={userType} />);
  await settle();
  return r;
};
const tap = async (fn: () => void) => {
  await act(async () => fn());
  await settle(300);
};
const onCard = () => mockShown.SponsorCard?.facts.name ?? null;
const jobOnCard = () => mockShown.JobCard?.facts.company ?? null;
const roleCount = (id: string) =>
  useJobsStore.getState().sponsoredJobs.find((j) => j.jobId === id)?.likesCount;

beforeEach(() => {
  jest.useFakeTimers();
  for (const k of Object.keys(mockShown)) mockShown[k] = null;
  jest.clearAllMocks();
  jest.spyOn(console, "log").mockImplementation(() => {});
  jest.spyOn(console, "warn").mockImplementation(() => {});
  useJobsStore.getState().reset();
  useToastStore.getState().hideToast();
  clearHeldDecision();
  mockProfile.data = COMPLETE;
  m.getMyJobs.mockResolvedValue({ jobs: [role("A", 2), role("B", 1)], total_count: 2 });
  m.getPublicProfile.mockResolvedValue({} as any);
  m.likeProfile.mockResolvedValue({ matched: false } as any);
  m.recordProfileFeedAction.mockResolvedValue({ message: "" });
  m.recordJobFeedAction.mockResolvedValue({ message: "" });
  m.getWaitlistedJobs.mockResolvedValue({ jobs: [], total_count: 0 });
  m.getLikedJobs.mockResolvedValue([]);
  m.reportUser.mockResolvedValue(true);
});
afterEach(() => jest.useRealTimers());

describe("sponsor deck", () => {
  it("never shows the last role's people under a role that hasn't loaded", async () => {
    m.fetchProfilesPack.mockImplementation(async (id) => {
      if (id === "A") return pack(person("u1", "Ana"));
      throw new Error("offline");
    });
    const r = await mount("sponsor");
    expect(onCard()).toBe("Ana X");
    await tap(() => mockShown.Switcher.onSwitch("B"));
    expect(onCard()).toBeNull();
    expect(mockShown.Pills).toBeFalsy();
    expect(r.getByText("Couldn't load applicants")).toBeTruthy();
  });

  it("can connect with the same person for a second role", async () => {
    m.fetchProfilesPack.mockResolvedValue(pack(person("u1", "Ana"), person("u2", "Ben")));
    await mount("sponsor");
    await tap(() => mockShown.Pills.onAccept());
    await tap(() => mockShown.Switcher.onSwitch("B"));
    expect(onCard()).toBe("Ana X");
    expect(mockShown.Liked).toBeFalsy();
    await tap(() => mockShown.Pills.onAccept());
    expect(m.likeProfile.mock.calls).toEqual([["u1", "A"], ["u1", "B"]]);
  });

  it("asks a sponsor without a last name for it before a connect goes out", async () => {
    mockProfile.data = { ...COMPLETE, personal: { ...COMPLETE.personal, lastName: "" } };
    m.fetchProfilesPack.mockResolvedValue(pack(person("u1", "Ana"), person("u2", "Ben")));
    const r = await mount("sponsor");
    await tap(() => mockShown.Pills.onAccept());
    expect(m.likeProfile).not.toHaveBeenCalled();
    expect(mockShown.Gate).toMatchObject({ visible: true, forName: true });
    expect(mockShown.Gate.profileCompletion.missingFields.map((f: any) => f.field)).toEqual(["lastName"]);
    // Named: what they chose goes out by itself.
    mockProfile.data = COMPLETE;
    r.rerender(<HomeView userType="sponsor" />);
    await settle(300);
    expect(m.likeProfile).toHaveBeenCalledWith("u1", "A");
  });

  it("lets a sponsor without a name pass", async () => {
    mockProfile.data = { ...COMPLETE, personal: { ...COMPLETE.personal, firstName: "" } };
    m.fetchProfilesPack.mockResolvedValue(pack(person("u1", "Ana"), person("u2", "Ben")));
    await mount("sponsor");
    await tap(() => mockShown.Pills.onPass());
    expect(mockShown.Gate.visible).toBe(false);
    expect(onCard()).toBe("Ben X");
  });

  it("shows the next person after a report, and drops them from other roles", async () => {
    m.fetchProfilesPack.mockImplementation(async (id) =>
      id === "A"
        ? pack(person("u1", "Ana"), person("u2", "Ben"), person("u3", "Cy"))
        : pack(person("u2", "Ben"), person("u4", "Dee")),
    );
    await mount("sponsor");
    await tap(() => mockShown.Switcher.onSwitch("B"));
    await tap(() => mockShown.Switcher.onSwitch("A"));
    await tap(() => mockShown.Pills.onPass());
    expect(onCard()).toBe("Ben X");
    await tap(() => mockShown.Report.onSubmit("spam", ""));
    expect(onCard()).toBe("Cy X");
    await tap(() => mockShown.Switcher.onSwitch("B"));
    expect(onCard()).toBe("Dee X");
  });

  it("counts only the people still waiting, not those passed on", async () => {
    m.fetchProfilesPack.mockResolvedValue(pack(person("u1", "Ana"), person("u9", "Zed", false)));
    await mount("sponsor");
    // The server said 2 are waiting; the deck holds the one not passed on.
    expect(roleCount("A")).toBe(1);
    await tap(() => mockShown.Pills.onPass());
    await settle(5000);
    expect(roleCount("A")).toBe(0);
    expect(useJobsStore.getState().sponsorDeckLength).toBe(2);
  });

  it("doesn't tell a sponsor to add a role while, or because, theirs didn't load", async () => {
    let fail: (e: Error) => void = () => {};
    m.getMyJobs.mockReturnValueOnce(new Promise((_, rej) => (fail = rej)));
    const r = await mount("sponsor");
    expect(mockShown.Skeleton).toBeTruthy();
    await act(async () => fail(new Error("offline")));
    await settle();
    expect(r.getByText("Couldn't load your roles")).toBeTruthy();
    expect(r.queryByText("Start seeing applicants")).toBeNull();
  });

  it("doesn't bring back a role that was just stopped", async () => {
    m.fetchProfilesPack.mockResolvedValue(pack(person("u1", "Ana")));
    pendingStops.set("A", { timer: setTimeout(() => {}, 0), atsJobId: "", restore: () => {}, commit: () => {} });
    await mount("sponsor");
    pendingStops.clear();
    expect(useJobsStore.getState().sponsoredJobs.map((j) => j.jobId)).toEqual(["B"]);
    expect(m.fetchProfilesPack).not.toHaveBeenCalledWith("A");
  });

  it("moves to another role when theirs is gone, instead of blaming the person", async () => {
    m.fetchProfilesPack.mockResolvedValue(pack(person("u1", "Ana")));
    m.likeProfile.mockRejectedValue(new Error("Job not found or not owned by sponsor"));
    await mount("sponsor");
    await tap(() => mockShown.Pills.onAccept());
    expect(useToastStore.getState().message).toBe("You're no longer sponsoring this role.");
    expect(useJobsStore.getState().activeSponsoredJobId).toBe("B");
  });

  it("a connect marks Referrals out of date, and a match reloads it and the inbox", async () => {
    m.fetchProfilesPack.mockResolvedValue(pack(person("u1", "Ana"), person("u2", "Bo")));
    m.likeProfile.mockResolvedValueOnce({ like_id: "1", matched: false, message: "" });
    await mount("sponsor");
    await tap(() => mockShown.Pills.onAccept());
    expect(mockInvalidate).toHaveBeenCalledWith({ queryKey: ["matchesScreen"], refetchType: "none" });
    expect(mockInvalidate).not.toHaveBeenCalledWith({ queryKey: ["conversations"] });
    await settle(1000);
    m.likeProfile.mockResolvedValueOnce({ like_id: "2", matched: true, message: "" });
    await tap(() => mockShown.Pills.onAccept());
    expect(mockInvalidate).toHaveBeenCalledWith({ queryKey: ["matchesScreen"], refetchType: "active" });
    expect(mockInvalidate).toHaveBeenCalledWith({ queryKey: ["conversations"] });
  });

  it("a connect answered after leaving Home reloads the list that opened meanwhile", async () => {
    let answer: (v: any) => void = () => {};
    m.fetchProfilesPack.mockResolvedValue(pack(person("u1", "Ana"), person("u2", "Bo")));
    m.likeProfile.mockReturnValueOnce(new Promise((r) => (answer = r)));
    const r = await mount("sponsor");
    await tap(() => {
      void mockShown.Pills.onAccept();
    });
    r.unmount();
    await act(async () => answer({ like_id: "1", matched: false, message: "" }));
    expect(mockInvalidate).toHaveBeenCalledWith({ queryKey: ["matchesScreen"], refetchType: "active" });
  });

  it("sends a pass still inside its Undo window when the app goes to the background", async () => {
    const add = AppState.addEventListener as jest.Mock;
    m.fetchProfilesPack.mockResolvedValue(pack(person("u1", "Ana"), person("u2", "Bo")));
    await mount("sponsor");
    await tap(() => mockShown.Pills.onPass());
    expect(m.recordProfileFeedAction).not.toHaveBeenCalled();
    await act(async () =>
      add.mock.calls.filter(([e]) => e === "change").forEach(([, cb]) => cb("background")),
    );
    expect(m.recordProfileFeedAction).toHaveBeenCalledWith("A", "u1", "passed");
  });

  it("asks once for a full profile that fails to load", async () => {
    m.fetchProfilesPack.mockResolvedValue(pack(person("u1", "Ana")));
    m.getPublicProfile.mockRejectedValue(new Error("nope"));
    await mount("sponsor");
    await settle(1000);
    expect(m.getPublicProfile).toHaveBeenCalledTimes(1);
  });

  it("names the person, not a job, when they're gone", async () => {
    m.fetchProfilesPack.mockResolvedValue(pack(person("u1", "Ana"), person("u2", "Ben")));
    m.likeProfile.mockRejectedValue(new Error("Applicant not found or inactive"));
    await mount("sponsor");
    await tap(() => mockShown.Pills.onAccept());
    expect(useToastStore.getState().message).toBe("This person is no longer available.");
  });
});

describe("applicant deck", () => {
  beforeEach(() => {
    m.fetchJobsPack.mockResolvedValue([
      apiJob("1", "Stripe", "s1"),
      apiJob("2", "Acme", null),
      apiJob("3", "Figma", "s1"),
      apiJob("4", "Zed", "s2"),
    ]);
    m.likeJob.mockResolvedValue({ matched: false } as any);
  });

  it("a report takes every role from that sponsor out of the deck", async () => {
    await mount("applicant");
    await tap(() => mockShown.Report.onSubmit("spam", ""));
    expect(jobOnCard()).toBe("Acme");
    expect(useJobsStore.getState().jobs.map((j) => j.company)).toEqual(["Acme", "Zed"]);
    expect(useJobsStore.getState()).toMatchObject({ currentIndex: 0, progress: 1 });
  });

  it("never sends an interest they held and then passed on", async () => {
    mockProfile.data = { ...COMPLETE, skills: [] };
    const r = await mount("applicant");
    await tap(() => mockShown.Pills.onAccept());
    expect(mockShown.Gate.visible).toBe(true);
    await tap(() => mockShown.Pills.onPass());
    r.unmount();
    mockProfile.data = COMPLETE;
    await mount("applicant");
    expect(m.likeJob).not.toHaveBeenCalled();
  });

  it("still sends a held interest they didn't take back", async () => {
    mockProfile.data = { ...COMPLETE, skills: [] };
    const r = await mount("applicant");
    await tap(() => {
      void mockShown.Pills.onAccept();
    });
    r.unmount();
    mockProfile.data = COMPLETE;
    await mount("applicant");
    expect(m.likeJob).toHaveBeenCalledWith("1");
  });

  it("moves on when the role was already liked", async () => {
    m.getLikedJobs.mockRejectedValue(new Error("500"));
    m.likeJob.mockRejectedValue(new Error("You have already liked this job"));
    await mount("applicant");
    await tap(() => mockShown.Pills.onAccept());
    expect(useToastStore.getState().message).toBe("You already showed interest in this role.");
    expect(jobOnCard()).toBe("Acme");
  });

  it("marks an asked-for role seen, and leaves already-asked ones out", async () => {
    m.requestSponsorForJob.mockResolvedValue({ message: "" } as any);
    m.joinWaitlist.mockResolvedValue({} as any);
    m.fetchJobsPack.mockResolvedValue([
      apiJob("2", "Acme", null),
      apiJob("5", "Asked", null),
      apiJob("1", "Stripe", "s1"),
    ]);
    m.getWaitlistedJobs.mockResolvedValue({ jobs: [{ job_id: "5" }], total_count: 1 } as any);
    await mount("applicant");
    expect(useJobsStore.getState().jobs.map((j) => j.company)).toEqual(["Acme", "Stripe"]);
    await tap(() => mockShown.Pills.onAccept());
    await settle(5000);
    expect(m.joinWaitlist).toHaveBeenCalledWith("2");
    expect(m.recordJobFeedAction).toHaveBeenCalledWith("2", "viewed");
  });

  it("takes the Undo toast down once the pass is sent", async () => {
    const r = await mount("applicant");
    await tap(() => mockShown.Pills.onPass());
    expect(useToastStore.getState().action?.label).toBe("Undo");
    r.unmount();
    expect(m.recordJobFeedAction).toHaveBeenCalledWith("1", "passed");
    expect(useToastStore.getState().visible).toBe(false);
  });

  it("loads a new deck when the app comes back on a new day, not the same day", async () => {
    let onChange: (s: string) => void = () => {};
    const listen = jest.spyOn(AppState, "addEventListener").mockImplementation((_e, cb) => {
      onChange = cb as typeof onChange;
      return { remove: () => {} } as any;
    });
    await mount("applicant");
    await tap(() => mockShown.Pills.onPass());
    await act(async () => onChange("active"));
    await settle();
    expect(m.fetchJobsPack).toHaveBeenCalledTimes(1);
    act(() => useJobsStore.setState({ lastFetched: new Date(Date.now() - 86_400_000) }));
    await act(async () => onChange("active"));
    await settle();
    expect(m.fetchJobsPack).toHaveBeenCalledTimes(2);
    expect(jobOnCard()).toBe("Stripe");
    listen.mockRestore();
  });
});
