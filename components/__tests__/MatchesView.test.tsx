/**
 * The Referrals tab's finishing actions, run through MatchesView itself:
 * what gets sent, what the person is told, and what refreshes after.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";
import { AppState } from "react-native";

jest.mock("@react-native-async-storage/async-storage", () =>
  require("@react-native-async-storage/async-storage/jest/async-storage-mock"),
);
jest.mock("@/components/ui/icons", () => {
  const stub = () => null;
  return new Proxy({}, { get: () => stub });
});
jest.mock("@/lib/analytics/mixpanel", () =>
  new Proxy({}, { get: () => jest.fn() }),
);
jest.mock("@/lib/api");
// The sheet's drag gesture needs the native module; its content doesn't.
jest.mock("@/components/ui/DismissibleSheet", () => {
  const { View } = jest.requireActual("react-native");
  return { DismissibleSheet: View, SheetScrollView: View };
});
// Just enough of the sheet to see whose is open and press its button.
jest.mock("@/components/ui/ProfileDetailSheet", () => {
  const { Text } = jest.requireActual("react-native");
  return {
    ProfileDetailSheet: ({ visible, initial, primaryCta, onDismiss }: any) =>
      visible ? (
        <>
          <Text>{`Sheet: ${initial.name}`}</Text>
          <Text onPress={primaryCta.onPress}>{`CTA ${primaryCta.label}`}</Text>
          <Text onPress={onDismiss}>Close sheet</Text>
        </>
      ) : null,
  };
});
jest.mock("@/components/home/MatchCelebrationModal", () => {
  const { Text } = jest.requireActual("react-native");
  return { MatchCelebrationModal: ({ user, matchedUser }: any) => ((user ?? matchedUser) ? <Text>Celebration</Text> : null) };
});

import * as api from "@/lib/api";
import { useBrandMoments } from "@/lib/brandMoments";
import { useToastStore } from "@/stores/useToastStore";
import { clearSponsorRequestCache } from "@/utils/sponsorRequestCache";
import { MatchesView } from "../MatchesView";
import { matchesScreenKeys, pendingWithdrawals, type Referral } from "../matches/matchesQueries";
import { resetReferralsSnoozes } from "../referrals/ReferralsSections";

const mocked = { ...api } as unknown as Record<keyof typeof api, jest.Mock>;
const on = (name: keyof typeof api, value: unknown) =>
  mocked[name].mockResolvedValue(value);
const toast = () => useToastStore.getState().message;

const list = {
  conversations: [],
  conversationsLoading: false,
  conversationsError: null,
  onOpenConversation: jest.fn(),
  onUpdateStatus: jest.fn(),
  onRefreshConversations: jest.fn().mockResolvedValue(undefined),
  hasMore: false,
  loadingMore: false,
  onLoadMore: jest.fn(),
  onEmptyAction: jest.fn(),
};

let client: QueryClient;
const show = (userType: "applicant" | "sponsor") =>
  render(
    <QueryClientProvider client={client}>
      <MatchesView
        variant="referrals"
        userType={userType}
        referralsList={list}
        onNavigateToMessages={jest.fn()}
      />
    </QueryClientProvider>,
  );

beforeEach(async () => {
  await clearSponsorRequestCache();
  jest.clearAllMocks();
  resetReferralsSnoozes();
  useBrandMoments.setState({ hired: null });
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  on("getMatches", { job_matches: [] });
  on("getSponsorMatches", { matches: [] });
  on("getLikedJobs", []);
  on("getInterestedSponsors", []);
  on("getWaitlistedJobs", { jobs: [] });
  on("getSponsorRequests", { requests: [] });
  on("getMyJobs", { jobs: [] });
  on("listReferrals", { referrals: [] });
  on("getJobDetail", {});
  on("recordJobFeedAction", {});
});
afterEach(() => client.clear());

describe("a waitlisted role that found a sponsor", () => {
  const door = async () => {
    on("getWaitlistedJobs", {
      jobs: [
        {
          waitlist_id: "w1",
          job_id: "ats1",
          title: "Data Lead",
          organization: "Acme",
          location: "Reno",
          waitlisted_at: "2026-12-01T00:00:00",
          is_now_sponsored: true,
          sponsored_job_id: "p1",
        },
      ],
    });
    const ui = show("applicant");
    await waitFor(() => ui.getByText("Someone at Acme can refer you"));
    return ui;
  };

  it("likes the sponsor's posting, once, however fast it's tapped", async () => {
    let finish: (v: unknown) => void = () => {};
    (api.likeJob as jest.Mock).mockReturnValue(new Promise((r) => (finish = r)));
    const ui = await door();
    const press = ui.getByRole("button", { name: "Connect, Data Lead" }).props.onClick;
    act(() => {
      press({ nativeEvent: {} });
      press({ nativeEvent: {} });
    });
    expect(api.likeJob).toHaveBeenCalledTimes(1);
    expect(api.likeJob).toHaveBeenCalledWith("p1");
    on("getWaitlistedJobs", { jobs: [] });
    await act(async () => finish({ matched: false }));
    expect(toast()).toMatch(/^Interest sent/);
    expect(ui.queryByText("Someone at Acme can refer you")).toBeNull();
  });

  it("a match refreshes the conversation list", async () => {
    on("likeJob", { matched: true });
    const ui = await door();
    client.setQueryData(["conversations", "list", "me"], []);
    await act(async () => {
      fireEvent.press(ui.getByRole("button", { name: "Connect, Data Lead" }));
    });
    expect(toast()).toMatch(/matched/);
    expect(client.getQueryState(["conversations", "list", "me"])?.isInvalidated).toBe(true);
  });

  it("already sent counts as done, not as an error", async () => {
    (api.likeJob as jest.Mock).mockRejectedValue(new Error("You have already liked this job"));
    const ui = await door();
    on("getWaitlistedJobs", { jobs: [] });
    await act(async () => {
      fireEvent.press(ui.getByRole("button", { name: "Connect, Data Lead" }));
    });
    expect(toast()).toBe("You've already sent your interest for this role.");
    expect(ui.queryByText("Someone at Acme can refer you")).toBeNull();
  });
});

const REQUEST = {
  REQUEST_ID: "q1",
  APPLICANT_USER_ID: "ap1",
  FIRST_NAME: "Ana",
  LAST_NAME: "Quill",
  JOB_ID: "ats1",
  JOB_TITLE: "Data Lead",
  JOB_COMPANY: "Acme",
  CREATED_AT: "2026-12-01T00:00:00",
};

describe("saying yes to a sponsor request", () => {
  const confirm = async () => {
    on("getSponsorRequests", { requests: [REQUEST] });
    const ui = show("sponsor");
    await waitFor(() => ui.getByText("Ana asked you to sponsor Data Lead"));
    fireEvent.press(ui.getByRole("button", { name: "Review, Ana Quill" }));
    fireEvent.press(ui.getByText("Sponsor and connect"));
    fireEvent.press(ui.getByText("Team member"));
    fireEvent.press(ui.getByText("Yes"));
    fireEvent.press(ui.getByText("Continue"));
    await act(async () => {
      fireEvent.press(ui.getByText("Confirm sponsorship"));
    });
    return ui;
  };

  it("offers Message now only when it came back as a match", async () => {
    on("sponsorJob", { job_id: "p1" });
    on("likeProfile", { matched: false });
    const first = await confirm();
    expect(first.getByText("You're sponsoring this role.")).toBeTruthy();
    expect(first.queryByText("Message now")).toBeNull();
    first.unmount();
    client.clear();
    await clearSponsorRequestCache();

    on("likeProfile", { matched: true });
    const second = await confirm();
    expect(second.getByText("Message now")).toBeTruthy();
  });

  it("already sponsoring: connects on the posting they have", async () => {
    (api.sponsorJob as jest.Mock).mockRejectedValue(new Error("You have already sponsored this job"));
    on("likeProfile", { matched: false });
    // The list loaded before the posting existed; the retry sees it.
    (api.getMyJobs as jest.Mock)
      .mockResolvedValueOnce({ jobs: [] })
      .mockResolvedValueOnce({ jobs: [] })
      .mockResolvedValue({ jobs: [{ JOB_ID: "p7", REFERENCE_JOB_ID: "ats1", IS_ACTIVE: true }] });
    const ui = await confirm();
    expect(api.likeProfile).toHaveBeenCalledWith("ap1", "p7");
    expect(ui.getByText("You're sponsoring this role.")).toBeTruthy();
  });

  it("the role opens in place of the request, and Back returns to it", async () => {
    on("getJobDetail", { TITLE: "Data Lead", ORGANIZATION: "Acme" });
    on("getSponsorRequests", { requests: [REQUEST] });
    const ui = show("sponsor");
    await waitFor(() => ui.getByText("Ana asked you to sponsor Data Lead"));
    fireEvent.press(ui.getByRole("button", { name: "Review, Ana Quill" }));
    await act(async () => {
      fireEvent.press(ui.getAllByText("Data Lead").pop()!);
    });
    expect(ui.queryByText("Sponsor and connect")).toBeNull();
    fireEvent.press(ui.getAllByText("Back to request")[0]);
    expect(ui.getByText("Sponsor and connect")).toBeTruthy();
  });

  it("never claims a connection that didn't happen", async () => {
    (api.sponsorJob as jest.Mock).mockRejectedValue(new Error("You have already sponsored this job"));
    await confirm();
    expect(api.likeProfile).not.toHaveBeenCalled();
    expect(toast()).toContain("couldn't connect you");
  });
});

it("Hired from the card plays the same moment as the check-in sheet", async () => {
  on("submitApplicantCheckIn", {});
  on("listReferrals", {
    referrals: [
      {
        REFERRAL_ID: "r1",
        SPONSOR_ID: "s1",
        JOB_ID: "p1",
        STATUS: "REFERRED",
        CREATED_AT: "2026-01-01T00:00:00",
        SPONSOR_FIRST_NAME: "Sam",
        JOB_TITLE: "Data Lead",
        JOB_COMPANY: "Acme",
        CHECKIN_STAGE: "Offer",
      },
    ],
  });
  const ui = show("applicant");
  await waitFor(() => ui.getByLabelText("Status: Hired"));
  await act(async () => {
    fireEvent.press(ui.getByLabelText("Status: Hired"));
  });
  expect(useBrandMoments.getState().hired).toEqual({
    role: "Data Lead",
    company: "Acme",
    sponsorFirstName: "Sam",
  });
});

/** A reply that lands when the test says so. */
const later = () => {
  let resolve: (v: unknown) => void = () => {};
  let reject: (e: Error) => void = () => {};
  const promise = new Promise((a, b) => { resolve = a; reject = b; });
  return { promise, resolve, reject };
};

describe("a slow answer to one request never touches another", () => {
  const BEN = { ...REQUEST, REQUEST_ID: "q2", APPLICANT_USER_ID: "ap2", FIRST_NAME: "Ben", LAST_NAME: "Ode", JOB_ID: "ats2", JOB_TITLE: "Designer" };
  const { SponsorRequestModal } = jest.requireActual("../matches/SponsorRequestModal");
  type UI = ReturnType<typeof show>;
  const flow = (ui: UI) => ui.UNSAFE_getByType(SponsorRequestModal).props;
  const openRequest = (ui: UI, id: string) =>
    act(() => {
      const { ReferralsSections } = jest.requireActual("../referrals/ReferralsSections");
      const list = ui.UNSAFE_getByType(ReferralsSections).props;
      list.onPressRow(list.rows.find((r: any) => r.source.request?.requestId === id));
    });
  const fill = (ui: UI) => {
    fireEvent.press(ui.getByText("Sponsor and connect"));
    fireEvent.press(ui.getByText("Team member"));
    fireEvent.press(ui.getByText("Yes"));
    fireEvent.press(ui.getByText("Continue"));
  };
  const start = async () => {
    on("getSponsorRequests", { requests: [REQUEST, BEN] });
    const ui = show("sponsor");
    await waitFor(() => ui.getByText("Ana asked you to sponsor Data Lead"));
    openRequest(ui, "q1");
    fill(ui);
    await act(async () => {
      fireEvent.press(ui.getByText("Confirm sponsorship"));
    });
    act(() => flow(ui).onClose());
    openRequest(ui, "q2");
    return ui;
  };

  it("Ana's success leaves Ben's request where it was, and says whose it is", async () => {
    const slow = later();
    (api.sponsorJob as jest.Mock).mockReturnValueOnce(slow.promise);
    on("likeProfile", { matched: true });
    const ui = await start();
    expect(flow(ui).flow.sponsoring).toBe(false);
    await act(async () => slow.resolve({ job_id: "p1" }));
    expect(flow(ui).request.requestId).toBe("q2");
    expect(flow(ui).flow).toMatchObject({ step: 1, newJobId: null, matched: false });
    expect(toast()).toBe("It's a match with Ana!");

    // Ben's own answer sponsors Ben's role, not Ana's posting.
    on("sponsorJob", { job_id: "p2" });
    on("likeProfile", { matched: false });
    fill(ui);
    await act(async () => {
      fireEvent.press(ui.getByText("Confirm sponsorship"));
    });
    expect((api.sponsorJob as jest.Mock).mock.calls.map((c) => c[0])).toEqual(["ats1", "ats2"]);
    expect(api.likeProfile).toHaveBeenLastCalledWith("ap2", "p2");
    expect(flow(ui).flow).toMatchObject({ step: 4, newJobId: "p2" });
  });

  it("Ben isn't held up while Ana's is still going", async () => {
    const slow = later();
    (api.sponsorJob as jest.Mock).mockReturnValueOnce(slow.promise).mockResolvedValue({ job_id: "p2" });
    on("likeProfile", { matched: false });
    const ui = await start();
    fill(ui);
    await act(async () => {
      fireEvent.press(ui.getByText("Confirm sponsorship"));
    });
    expect(api.likeProfile).toHaveBeenCalledWith("ap2", "p2");
    expect(flow(ui).flow.step).toBe(4);
    await act(async () => slow.reject(new Error("timeout")));
    expect(flow(ui).flow.step).toBe(4);
    expect(toast()).toMatch(/^Ana's request for Data Lead/);
  });

  it("a retry after the connect step failed doesn't sponsor twice, even reopened", async () => {
    on("sponsorJob", { job_id: "p1" });
    (api.likeProfile as jest.Mock).mockRejectedValueOnce(new Error("timeout")).mockResolvedValue({ matched: false });
    const ui = await start();
    act(() => flow(ui).onClose());
    openRequest(ui, "q1");
    fill(ui);
    await act(async () => {
      fireEvent.press(ui.getByText("Confirm sponsorship"));
    });
    expect(api.sponsorJob).toHaveBeenCalledTimes(1);
    expect(api.likeProfile).toHaveBeenLastCalledWith("ap1", "p1");
    expect(flow(ui).flow.step).toBe(4);
  });

  it("nor does a slow role description", async () => {
    const slow = later();
    on("getSponsorRequests", { requests: [REQUEST, BEN] });
    on("getJobDetail", { TITLE: "Ben's role" });
    const ui = show("sponsor");
    await waitFor(() => ui.getByText("Ana asked you to sponsor Data Lead"));
    openRequest(ui, "q1");
    await act(async () => {});
    (api.getJobDetail as jest.Mock).mockReturnValueOnce(slow.promise);
    act(() => { flow(ui).onOpenJobDetail(); });
    const { SrJobDetailModal } = jest.requireActual("../matches/SrJobDetailModal");
    act(() => ui.UNSAFE_getByType(SrJobDetailModal).props.onBack());
    act(() => flow(ui).onClose());
    openRequest(ui, "q2");
    await act(async () => {});
    await act(async () => slow.resolve({ TITLE: "Ana's role" }));
    expect(flow(ui).jobDetailPreview).toEqual({ TITLE: "Ben's role" });
  });
});

describe("connecting closes only the sheet it came from", () => {
  const { ReferralsSections } = jest.requireActual("../referrals/ReferralsSections");
  type UI = ReturnType<typeof show>;
  const press = (ui: UI, pick: (source: any) => boolean) =>
    act(() => {
      const list = ui.UNSAFE_getByType(ReferralsSections).props;
      list.onPressRow(list.rows.find((r: any) => pick(r.source)));
    });
  const sponsor = (id: string, first: string) => ({
    LIKE_ID: id, SPONSOR_USER_ID: `u-${id}`, SPONSOR_FIRST_NAME: first, SPONSOR_LAST_NAME: "Lee",
    LIKED_AT: "2026-12-01T00:00:00", JOB_ID: `p-${id}`, JOB_TITLE: `Role ${id}`, JOB_COMPANY: "Acme",
  });
  const sponsors = async () => {
    on("getInterestedSponsors", [sponsor("1", "Sam"), sponsor("2", "Tia")]);
    const ui = show("applicant");
    await waitFor(() => expect(ui.UNSAFE_getByType(ReferralsSections).props.rows).toHaveLength(2));
    press(ui, (s) => s.sponsor?.likeId === "1");
    return ui;
  };

  it("a match while they're looking at someone else is told, not shown over them", async () => {
    const slow = later();
    (api.likeBackSponsor as jest.Mock).mockReturnValue(slow.promise);
    const ui = await sponsors();
    fireEvent.press(ui.getByText("CTA Connect with Sam"));
    fireEvent.press(ui.getByText("Close sheet"));
    press(ui, (s) => s.sponsor?.likeId === "2");
    await act(async () => slow.resolve({ matched: true, job_id: "p-1", message: "" }));
    expect(ui.getByText("Sheet: Tia Lee")).toBeTruthy();
    expect(ui.queryByText("Celebration")).toBeNull();
    expect(toast()).toBe("It's a match with Sam!");
  });

  it("a match with nothing in the way is celebrated", async () => {
    on("likeBackSponsor", { matched: true, job_id: "p-1", message: "" });
    const ui = await sponsors();
    await act(async () => {
      fireEvent.press(ui.getByText("CTA Connect with Sam"));
    });
    expect(ui.queryByText("Sheet: Sam Lee")).toBeNull();
    expect(ui.getByText("Celebration")).toBeTruthy();
  });

  const two = () => {
    on("getMyJobs", {
      jobs: ["p1", "p2"].map((id) => ({ JOB_ID: id, SPONSOR_ID: "me", IS_ACTIVE: true, TITLE: `Role ${id}`, COMPANY: "Acme" })),
    });
    on("getJobApplicantsLikes", {
      applicants: [{ STATUS: "ACTIVE", APPLICANT_USER_ID: "a", FIRST_NAME: "Bo", LAST_NAME: "Ray", LIKED_AT: "2026-12-01T00:00:00" }],
    });
  };

  it("connecting on one role leaves the same person's other role waiting", async () => {
    two();
    const ui = show("sponsor");
    await waitFor(() => expect(ui.UNSAFE_getByType(ReferralsSections).props.rows).toHaveLength(2));
    press(ui, (s) => s.applicant?.jobId === "p1");
    on("likeProfile", { matched: true });
    (api.getMyJobs as jest.Mock).mockReturnValue(new Promise(() => {}));
    await act(async () => {
      fireEvent.press(ui.getByText("CTA Connect with Bo"));
    });
    const left = client.getQueryData<any[]>(matchesScreenKeys.interestedApplicants("sponsor"));
    expect(left!.map((a) => a.jobId)).toEqual(["p2"]);
  });

  it("people who couldn't be loaded show as a partial error", async () => {
    two();
    (api.getJobApplicantsLikes as jest.Mock).mockImplementation((id: string) =>
      id === "p2"
        ? Promise.reject(new Error("Server error"))
        : Promise.resolve({ applicants: [{ STATUS: "ACTIVE", APPLICANT_USER_ID: "a", FIRST_NAME: "Bo", LIKED_AT: "2026-12-01T00:00:00" }] }),
    );
    const ui = show("sponsor");
    await waitFor(() => expect(ui.UNSAFE_getByType(ReferralsSections).props.rows).toHaveLength(1));
    expect(ui.UNSAFE_getByType(ReferralsSections).props.partialError).toBe(true);
  });
});

describe("withdrawing a referral", () => {
  const { WithdrawReferralModal } = jest.requireActual("../matches/WithdrawReferralModal");
  const { ReferralsSections } = jest.requireActual("../referrals/ReferralsSections");
  const { SponsorReferralDetailModal } = jest.requireActual("../matches/SponsorReferralDetailModal");
  const row = { REFERRAL_ID: "r1", APPLICANT_USER_ID: "a", SPONSOR_USER_ID: "me", JOB_ID: "p1", STATUS: "REFERRED", CREATED_AT: "2026-12-01T00:00:00", APPLICANT_FIRST_NAME: "Bo", JOB_TITLE: "Lead", JOB_COMPANY: "Acme" };
  const status = () => client.getQueryData<Referral[]>(matchesScreenKeys.referrals("sponsor"))?.[0].status;
  let change: (s: string) => void = () => {};

  beforeEach(() => {
    jest.spyOn(AppState, "addEventListener").mockImplementation(((_: string, fn: any) => {
      change = fn;
      return { remove: jest.fn() };
    }) as never);
    on("getPublicProfile", {});
  });
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
    pendingWithdrawals.clear();
  });

  const withdraw = async () => {
    on("listReferrals", { referrals: [row] });
    const ui = show("sponsor");
    await waitFor(() => expect(status()).toBe("REFERRED"));
    jest.useFakeTimers();
    act(() => {
      const list = ui.UNSAFE_getByType(ReferralsSections).props;
      list.onPressRow({ source: { kind: "referral", referral: client.getQueryData<Referral[]>(matchesScreenKeys.referrals("sponsor"))![0] } });
    });
    act(() => {
      const sheet = ui.UNSAFE_getByType(SponsorReferralDetailModal).props;
      sheet.onWithdraw(sheet.referral);
      sheet.onClose();
      jest.advanceTimersByTime(400);
    });
    act(() => {
      const sheet = ui.UNSAFE_getByType(WithdrawReferralModal).props;
      sheet.onConfirm(sheet.referral);
    });
    expect(status()).toBe("WITHDRAWN");
    return ui;
  };
  const refetch = () =>
    act(async () => {
      await client.refetchQueries({ queryKey: matchesScreenKeys.referrals("sponsor") });
    });

  it("a refresh while Undo is showing doesn't bring it back", async () => {
    await withdraw();
    await refetch();
    expect(status()).toBe("WITHDRAWN");
  });

  it("Undo puts it back and sends nothing", async () => {
    const ui = await withdraw();
    act(() => fireEvent.press(ui.getByText("Undo")));
    expect(status()).toBe("REFERRED");
    await refetch();
    await act(async () => { jest.advanceTimersByTime(10_000); });
    expect(status()).toBe("REFERRED");
    expect(api.withdrawReferral).not.toHaveBeenCalled();
  });

  it("leaving the app sends it at once, and takes Undo away", async () => {
    on("withdrawReferral", {});
    const ui = await withdraw();
    on("listReferrals", { referrals: [{ ...row, STATUS: "WITHDRAWN" }] });
    await act(async () => change("inactive"));
    expect(api.withdrawReferral).not.toHaveBeenCalled();
    await act(async () => change("background"));
    expect(api.withdrawReferral).toHaveBeenCalledWith("r1");
    await act(async () => { jest.advanceTimersByTime(10_000); });
    expect(api.withdrawReferral).toHaveBeenCalledTimes(1);
    expect(ui.queryByText("Undo")).toBeNull();
    expect(pendingWithdrawals.size).toBe(0);
  });

  it("a withdraw that fails comes back, and says so", async () => {
    (api.withdrawReferral as jest.Mock).mockRejectedValue(new Error("Server error"));
    await withdraw();
    await act(async () => { jest.advanceTimersByTime(6_100); });
    expect(status()).toBe("REFERRED");
    expect(toast()).toMatch(/still active/);
    expect(pendingWithdrawals.size).toBe(0);
  });
});
