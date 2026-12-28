/**
 * The Referrals tab's finishing actions, run through MatchesView itself:
 * what gets sent, what the person is told, and what refreshes after.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";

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
jest.mock("@/components/ui/ProfileDetailSheet", () => ({ ProfileDetailSheet: () => null }));
jest.mock("@/components/home/MatchCelebrationModal", () => ({ MatchCelebrationModal: () => null }));

import * as api from "@/lib/api";
import { useBrandMoments } from "@/lib/brandMoments";
import { useToastStore } from "@/stores/useToastStore";
import { clearSponsorRequestCache } from "@/utils/sponsorRequestCache";
import { MatchesView } from "../MatchesView";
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
    fireEvent.press(ui.getAllByText("Back to Request")[0]);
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
