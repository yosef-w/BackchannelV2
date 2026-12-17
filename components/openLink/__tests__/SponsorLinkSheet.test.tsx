// The applicant's ask through a sponsor link, end to end on the sheet:
// load → role → note → send → sent, each error code, no double submit,
// no daily like spent, and the states a viewer can land in.

import React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";

jest.mock("@/components/ui/icons", () => {
  const stub = () => null;
  return new Proxy({}, { get: () => stub });
});
jest.mock("expo-haptics", () => ({
  notificationAsync: jest.fn(() => Promise.resolve()),
  impactAsync: jest.fn(() => Promise.resolve()),
  NotificationFeedbackType: { Success: "success", Error: "error" },
  ImpactFeedbackStyle: { Light: "light" },
}));
jest.mock("expo-blur", () => {
  const { View } = jest.requireActual("react-native");
  return { BlurView: View };
});
jest.mock("@/components/ui/DismissibleSheet", () => {
  const { View, ScrollView } = jest.requireActual("react-native");
  return {
    DismissibleSheet: ({ children }: { children: React.ReactNode }) => <View>{children}</View>,
    SheetScrollView: ({ children }: { children: React.ReactNode }) => (
      <ScrollView>{children}</ScrollView>
    ),
  };
});
// The real card is the Home deck's (covered by its own tests); here only
// what it's handed matters.
jest.mock("@/components/home/applicant/JobBriefCard", () => {
  const { Text, View } = jest.requireActual("react-native");
  return {
    JobBriefCard: ({ facts, statusLabel }: any) => (
      <View>
        <Text>{`card:${facts.title}`}</Text>
        <Text>{`strip:${facts.sponsor.firstName} can refer you · ${facts.sponsor.detail}`}</Text>
        {statusLabel ? <Text>{`status:${statusLabel}`}</Text> : null}
      </View>
    ),
  };
});
jest.mock("@/lib/analytics/mixpanel", () => ({
  trackApiError: jest.fn(),
  trackLinkOpened: jest.fn(),
  trackLinkRequestSent: jest.fn(),
  trackLinkRequestFailed: jest.fn(),
}));
jest.mock("@/lib/sentry", () => ({
  logBreadcrumb: jest.fn(),
  captureApiServerError: jest.fn(),
  Sentry: {},
}));
jest.mock("@/stores/useAuthStore", () => ({
  useAuthStore: { getState: () => ({ accessToken: "t", role: "Applicant" }) },
}));
jest.mock("@react-native-async-storage/async-storage", () =>
  require("@react-native-async-storage/async-storage/jest/async-storage-mock"),
);
jest.mock("@/lib/sponsorLinks", () => ({
  ...jest.requireActual("@/lib/sponsorLinks"),
  getPublicLink: jest.fn(),
  requestThroughLink: jest.fn(),
}));

import { ApiError } from "@/lib/api";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { getDailyLikesUsed, incrementDailyLikesUsed } from "@/lib/dailyLikeLimit";
import {
  trackLinkOpened,
  trackLinkRequestFailed,
  trackLinkRequestSent,
} from "@/lib/analytics/mixpanel";
import { getPublicLink, requestThroughLink, type PublicSponsorLink } from "@/lib/sponsorLinks";
import type { ViewerGate } from "@/lib/sponsorLinkFlow";
import { clearLinkLikedJobs, useLinkLikedJobs } from "@/lib/linkLikedJobs";
import { usePendingLinkStore } from "@/lib/pendingSponsorLink";
import { useToastStore } from "@/stores/useToastStore";
import { SponsorLinkSheet } from "../SponsorLinkSheet";

const mockGet = getPublicLink as jest.Mock;
const mockAsk = requestThroughLink as jest.Mock;

const JOB = "1a2b3c4d-0000-4000-8000-000000000001";
const link = (over: Partial<PublicSponsorLink> = {}): PublicSponsorLink => ({
  handle: "yosef",
  url: "https://backchannel.it.com/r/yosef",
  state: "active",
  sponsor: {
    public_name: "Yosef W.",
    first_name: "Yosef",
    title: "Product Design Lead",
    company: "Lumen",
    photo_url: null,
    verified: true,
  },
  intro: "Happy to refer designers who love craft.",
  roles: [
    {
      job_id: JOB,
      slug: "senior-product-designer-1a2b3c4d",
      title: "Senior Product Designer",
      location: "New York",
      work_mode: "Hybrid",
      salary: "$165–190k",
      level: "Senior",
      employment_type: "Full-time",
      requested: false,
      matched: false,
    },
  ],
  viewer: { is_self: false, can_request: true, reason: null },
  ...over,
});

function setup(
  opts: { gate?: ViewerGate; roleSlug?: string | null; ref?: string | null } = {},
) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const props = {
    onClose: jest.fn(),
    onSwitchSide: jest.fn(),
    onAddSide: jest.fn(),
    onOpenReferrals: jest.fn(),
  };
  render(
    <QueryClientProvider client={client}>
      <SponsorLinkSheet
        visible
        link={{
          handle: "yosef",
          roleSlug: opts.roleSlug ?? null,
          ref: opts.ref ?? null,
          savedAt: Math.random(),
        }}
        side={opts.gate === "applicant" || !opts.gate ? "Applicant" : "Sponsor"}
        gate={opts.gate ?? "applicant"}
        {...props}
      />
    </QueryClientProvider>,
  );
  return props;
}

async function goToNote() {
  fireEvent.press(await screen.findByLabelText(/Senior Product Designer/));
  fireEvent.press(await screen.findByText("Ask Yosef to refer you"));
  await screen.findByText("Send request");
}

beforeEach(async () => {
  jest.clearAllMocks();
  mockGet.mockResolvedValue(link());
  await AsyncStorage.clear();
});

describe("loading and landing", () => {
  it("shows the sponsor, their intro, and the roles they refer for", async () => {
    setup({ ref: "share" });
    expect(screen.getByLabelText("Loading")).toBeTruthy();
    expect(await screen.findByText("Yosef W.")).toBeTruthy();
    expect(screen.getByText("Verified at Lumen")).toBeTruthy();
    expect(screen.getByText(/Happy to refer designers/)).toBeTruthy();
    expect(screen.getByText("YOSEF CAN REFER YOU FOR")).toBeTruthy();
    expect(trackLinkOpened).toHaveBeenCalledWith(
      expect.objectContaining({ state: "active", ref: "share", hasRole: false }),
    );
  });

  it("a role link opens on the job card with the link strip", async () => {
    setup({ roleSlug: "senior-product-designer-1a2b3c4d" });
    expect(await screen.findByText("card:Senior Product Designer")).toBeTruthy();
    expect(screen.getByText("strip:Yosef can refer you · Via their link")).toBeTruthy();
    expect(screen.getByText("Ask Yosef to refer you")).toBeTruthy();
  });

  it("a closed role points to the other roles", async () => {
    setup({ roleSlug: "gone-role-deadbeef" });
    expect(await screen.findByText(/That role is closed/)).toBeTruthy();
    expect(screen.getByLabelText(/Senior Product Designer/)).toBeTruthy();
  });

  it("paused / full: the page stays, the ask doesn't", async () => {
    mockGet.mockResolvedValue(link({ state: "full" }));
    setup({ roleSlug: "senior-product-designer-1a2b3c4d" });
    expect(await screen.findByText("Not taking requests right now · Check back soon")).toBeTruthy();
    expect(screen.queryByText("Ask Yosef to refer you")).toBeNull();
  });

  it("already asked shows the status and the way to Referrals", async () => {
    mockGet.mockResolvedValue(
      link({ roles: [{ ...link().roles[0], requested: true }] }),
    );
    const p = setup({ roleSlug: "senior-product-designer-1a2b3c4d" });
    expect(await screen.findByText("You asked Yosef · Waiting to hear back")).toBeTruthy();
    fireEvent.press(screen.getByText("See it in Referrals"));
    expect(p.onOpenReferrals).toHaveBeenCalled();
  });

  it("follows a renamed handle without the person noticing", async () => {
    mockGet
      .mockResolvedValueOnce({ redirect_handle: "yosef-w" })
      .mockResolvedValueOnce(link({ handle: "yosef-w" }));
    setup();
    expect(await screen.findByText("Yosef W.")).toBeTruthy();
    expect(mockGet).toHaveBeenLastCalledWith("yosef-w");
  });

  it("not found (or feature off) is a friendly dead end with a way home", async () => {
    mockGet.mockRejectedValue(new ApiError("Not found", 404));
    const p = setup();
    expect(await screen.findByText(/isn't active/)).toBeTruthy();
    fireEvent.press(screen.getByText("Back to BackChannel"));
    expect(p.onClose).toHaveBeenCalled();
  });

  it("offline offers a retry that works", async () => {
    // Persistent: the hook retries a network blip once before giving up.
    mockGet.mockRejectedValue(new TypeError("Network request failed"));
    setup();
    expect(await screen.findByText(/You look offline/, {}, { timeout: 4000 })).toBeTruthy();
    mockGet.mockResolvedValue(link());
    fireEvent.press(screen.getByText("Try again"));
    expect(await screen.findByText("Yosef W.")).toBeTruthy();
  });

  it("own link: a preview with Share", async () => {
    mockGet.mockResolvedValue(
      link({ viewer: { is_self: true, can_request: false, reason: "self" } }),
    );
    setup();
    expect(await screen.findByText("Share your link")).toBeTruthy();
    expect(screen.queryByText(/to refer you/)).toBeNull();
  });

  it("own link with no roles speaks to the sponsor", async () => {
    mockGet.mockResolvedValue(
      link({ roles: [], viewer: { is_self: true, can_request: false, reason: "self" } }),
    );
    setup();
    expect(await screen.findByText(/No roles on your link yet/)).toBeTruthy();
    expect(screen.queryByText(/on Yosef's link/)).toBeNull();
  });

  it("own employer explains instead of asking", async () => {
    mockGet.mockResolvedValue(
      link({ viewer: { is_self: false, can_request: false, reason: "own_employer" } }),
    );
    setup();
    expect(await screen.findByText(/You already work at Lumen/)).toBeTruthy();
  });

  it("sponsor side of a dual account: offer the switch", async () => {
    const p = setup({ gate: "switch_side" });
    fireEvent.press(await screen.findByText("Switch to job search"));
    expect(p.onSwitchSide).toHaveBeenCalled();
  });

  it("sponsor-only: offer to add a job search", async () => {
    const p = setup({ gate: "add_side" });
    fireEvent.press(await screen.findByText("Add a job search"));
    expect(p.onAddSide).toHaveBeenCalled();
  });
});

describe("asking", () => {
  it("sends with the note, says so, and never spends a daily like", async () => {
    mockAsk.mockResolvedValue({ like_id: "l1", matched: false, state: "sent" });
    // The real (AsyncStorage-backed) daily counter, with two likes spent today.
    await incrementDailyLikesUsed("applicant");
    await incrementDailyLikesUsed("applicant");
    const p = setup({ ref: "qr" });
    await goToNote();
    expect(screen.getByText("Doesn't use one of your daily likes")).toBeTruthy();
    fireEvent.changeText(screen.getByLabelText("Note for Yosef, optional"), "I led design on two health apps.");
    expect(screen.getByText("32/500")).toBeTruthy();
    await act(async () => {
      fireEvent.press(screen.getByText("Send request"));
    });
    expect(mockAsk).toHaveBeenCalledWith("yosef", JOB, "I led design on two health apps.");
    expect(await screen.findByText(/will see your card and your note/)).toBeTruthy();
    expect(trackLinkRequestSent).toHaveBeenCalledWith({ jobId: JOB, hasNote: true, ref: "qr" });
    // Still two: a link request is not a deck like.
    expect(await getDailyLikesUsed("applicant")).toBe(2);
    fireEvent.press(screen.getByText("See it in Referrals"));
    expect(p.onOpenReferrals).toHaveBeenCalled();
  });

  it("a sent ask forgets the stored link, so a relaunch won't reopen it", async () => {
    mockAsk.mockResolvedValue({ like_id: "l1", matched: false, state: "sent" });
    const pendingLink = { handle: "yosef", roleSlug: null, ref: null, savedAt: Date.now() };
    await usePendingLinkStore.getState().save(pendingLink);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <SponsorLinkSheet
          visible
          link={pendingLink}
          side="Applicant"
          gate="applicant"
          onClose={jest.fn()}
          onSwitchSide={jest.fn()}
          onAddSide={jest.fn()}
          onOpenReferrals={jest.fn()}
        />
      </QueryClientProvider>,
    );
    await goToNote();
    await act(async () => {
      fireEvent.press(screen.getByText("Send request"));
    });
    expect(await screen.findByText(/Yosef will see your card/)).toBeTruthy();
    await waitFor(async () =>
      expect(await AsyncStorage.getItem("@bc/pendingSponsorLink")).toBeNull(),
    );
    // Still in memory: the sheet is showing "Sent".
    expect(usePendingLinkStore.getState().link).toEqual(pendingLink);
  });

  it("closing mid-send closes at once; the answer arrives as a toast", async () => {
    let resolve: (v: unknown) => void = () => {};
    mockAsk.mockReturnValue(new Promise((r) => (resolve = r)));
    const pendingLink = { handle: "yosef", roleSlug: null, ref: null, savedAt: Date.now() };
    await usePendingLinkStore.getState().save(pendingLink);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const onClose = jest.fn();
    const r = render(
      <QueryClientProvider client={client}>
        <SponsorLinkSheet
          visible
          link={pendingLink}
          side="Applicant"
          gate="applicant"
          onClose={onClose}
          onSwitchSide={jest.fn()}
          onAddSide={jest.fn()}
          onOpenReferrals={jest.fn()}
        />
      </QueryClientProvider>,
    );
    await goToNote();
    fireEvent.press(screen.getByText("Send request"));
    // A swipe down / X while it's in flight: not refused any more.
    fireEvent.press(screen.getByLabelText("Close"));
    expect(onClose).toHaveBeenCalledTimes(1);
    r.unmount(); // the host drops the sheet
    await act(async () => {
      resolve({ like_id: "l1", matched: false, state: "sent" });
    });
    await waitFor(() => expect(useToastStore.getState().message).toBe("Sent to Yosef."));
    expect(useToastStore.getState().variant).toBe("success");
    expect(mockAsk).toHaveBeenCalledTimes(1);
    await waitFor(async () =>
      expect(await AsyncStorage.getItem("@bc/pendingSponsorLink")).toBeNull(),
    );
  });

  it("closing mid-send, a failure is still told", async () => {
    let reject: (e: unknown) => void = () => {};
    mockAsk.mockReturnValue(new Promise((_r, j) => (reject = j)));
    const p = setup();
    await goToNote();
    fireEvent.press(screen.getByText("Send request"));
    fireEvent.press(screen.getByLabelText("Close"));
    expect(p.onClose).toHaveBeenCalledTimes(1);
    screen.unmount();
    await act(async () => {
      reject(new ApiError("Full", 409, "full"));
    });
    await waitFor(() => expect(useToastStore.getState().message).toMatch(/full plate/));
    expect(useToastStore.getState().variant).toBe("error");
  });

  it("a double tap sends once", async () => {
    let resolve: (v: unknown) => void = () => {};
    mockAsk.mockReturnValue(new Promise((r) => (resolve = r)));
    setup();
    await goToNote();
    const button = screen.getByText("Send request");
    fireEvent.press(button);
    fireEvent.press(button);
    await act(async () => {
      resolve({ like_id: "l1", matched: false, state: "sent" });
    });
    expect(mockAsk).toHaveBeenCalledTimes(1);
    expect(await screen.findByText(/Yosef will see your card/)).toBeTruthy();
  });

  it("a match straight away says so", async () => {
    mockAsk.mockResolvedValue({ like_id: "l1", matched: true, state: "sent" });
    setup();
    await goToNote();
    await act(async () => {
      fireEvent.press(screen.getByText("Send request"));
    });
    expect(await screen.findByText("Open Referrals")).toBeTruthy();
  });

  it("a match refreshes the conversations; any sent ask marks the role liked for the deck", async () => {
    clearLinkLikedJobs();
    mockAsk.mockResolvedValue({ like_id: "l1", matched: true, state: "sent" });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    client.setQueryData(["conversations", "list", "u1"], []);
    client.setQueryData(["conversations", "referralsBadge", "Applicant"], 0);
    render(
      <QueryClientProvider client={client}>
        <SponsorLinkSheet
          visible
          link={{ handle: "yosef", roleSlug: null, ref: null, savedAt: Math.random() }}
          side="Applicant"
          gate="applicant"
          onClose={jest.fn()}
          onSwitchSide={jest.fn()}
          onAddSide={jest.fn()}
          onOpenReferrals={jest.fn()}
        />
      </QueryClientProvider>,
    );
    await goToNote();
    await act(async () => {
      fireEvent.press(screen.getByText("Send request"));
    });
    await screen.findByText("Open Referrals");
    expect(client.getQueryState(["conversations", "list", "u1"])?.isInvalidated).toBe(true);
    expect(client.getQueryState(["conversations", "referralsBadge", "Applicant"])?.isInvalidated).toBe(true);
    expect(useLinkLikedJobs.getState().ids.has(JOB)).toBe(true);
  });

  it("no match: conversations are left alone", async () => {
    clearLinkLikedJobs();
    mockAsk.mockResolvedValue({ like_id: "l1", matched: false, state: "sent" });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    client.setQueryData(["conversations", "list", "u1"], []);
    render(
      <QueryClientProvider client={client}>
        <SponsorLinkSheet
          visible
          link={{ handle: "yosef", roleSlug: null, ref: null, savedAt: Math.random() }}
          side="Applicant"
          gate="applicant"
          onClose={jest.fn()}
          onSwitchSide={jest.fn()}
          onAddSide={jest.fn()}
          onOpenReferrals={jest.fn()}
        />
      </QueryClientProvider>,
    );
    await goToNote();
    await act(async () => {
      fireEvent.press(screen.getByText("Send request"));
    });
    await screen.findByText(/Yosef will see your card/);
    expect(client.getQueryState(["conversations", "list", "u1"])?.isInvalidated).toBe(false);
    expect(useLinkLikedJobs.getState().ids.has(JOB)).toBe(true);
  });

  it("already_requested: back on the card, marked asked", async () => {
    mockAsk.mockRejectedValue(new ApiError("x", 409, "already_requested"));
    setup();
    await goToNote();
    await act(async () => {
      fireEvent.press(screen.getByText("Send request"));
    });
    expect(await screen.findByText(/already asked Yosef/)).toBeTruthy();
    expect(screen.getByText("status:You asked")).toBeTruthy();
    expect(trackLinkRequestFailed).toHaveBeenCalledWith({ code: "already_requested", jobId: JOB });
  });

  it.each([
    ["full", /full plate/],
    ["paused", /isn't taking requests/],
  ])("%s: the ask closes, with the reason", async (code, message) => {
    mockAsk.mockRejectedValue(new ApiError("x", 409, code));
    setup();
    await goToNote();
    await act(async () => {
      fireEvent.press(screen.getByText("Send request"));
    });
    expect(await screen.findByText(message)).toBeTruthy();
    expect(screen.getByText("Not taking requests right now · Check back soon")).toBeTruthy();
    expect(screen.queryByText("Ask Yosef to refer you")).toBeNull();
  });

  it("own_employer: explained, and the link is re-read", async () => {
    mockAsk.mockRejectedValue(new ApiError("x", 400, "own_employer"));
    setup();
    await goToNote();
    await act(async () => {
      fireEvent.press(screen.getByText("Send request"));
    });
    expect(await screen.findByText(/already work at Lumen/)).toBeTruthy();
    await waitFor(() => expect(mockGet).toHaveBeenCalledTimes(2));
  });

  it("network error keeps the note for a retry", async () => {
    mockAsk.mockRejectedValueOnce(new TypeError("Network request failed"));
    setup();
    await goToNote();
    fireEvent.changeText(screen.getByLabelText("Note for Yosef, optional"), "Hi");
    await act(async () => {
      fireEvent.press(screen.getByText("Send request"));
    });
    expect(await screen.findByText(/Check your connection/)).toBeTruthy();
    expect(screen.getByDisplayValue("Hi")).toBeTruthy();
    mockAsk.mockResolvedValueOnce({ like_id: "l1", matched: false, state: "sent" });
    await act(async () => {
      fireEvent.press(screen.getByText("Send request"));
    });
    expect(await screen.findByText(/Yosef will see your card/)).toBeTruthy();
  });
});
