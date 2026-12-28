import React from "react";
import { act, fireEvent, waitFor } from "@testing-library/react-native";
import { ApiError } from "@/lib/api";
import { LINK } from "./fixtures";
import { renderWithQuery } from "./renderWithQuery";

jest.mock("@/components/ui/icons", () => {
  const stub = () => null;
  return new Proxy({}, { get: () => stub });
});
jest.mock("expo-haptics", () => ({
  notificationAsync: jest.fn(() => Promise.resolve()),
  selectionAsync: jest.fn(() => Promise.resolve()),
  NotificationFeedbackType: { Success: "success" },
}));
jest.mock("expo-clipboard", () => ({ setStringAsync: jest.fn(() => Promise.resolve(true)) }));
const mockPush = jest.fn();
jest.mock("expo-router", () => ({ router: { push: (...a: unknown[]) => mockPush(...a) } }));
jest.mock("@/lib/analytics/mixpanel", () => ({
  trackApiError: jest.fn(),
  trackLinkCardViewed: jest.fn(),
  trackLinkCreated: jest.fn(),
  trackLinkShared: jest.fn(),
  trackLinkSettingsChanged: jest.fn(),
}));
const mockProfile = {
  userId: "u1",
  workEmailVerified: false,
  data: { professional: { company: "Lumen" }, personal: { firstName: "Yosef", lastName: "Wolday" } },
};
jest.mock("@/stores/useUserProfileStore", () => ({
  useUserProfileStore: (sel: (s: unknown) => unknown) => sel(mockProfile),
}));
jest.mock("@/components/home/WorkEmailVerificationModal", () => {
  const { Text } = require("react-native");
  return {
    WorkEmailVerificationModal: ({ visible }: { visible: boolean }) =>
      visible ? <Text>verify-sheet</Text> : null,
  };
});
jest.mock("../QrSheet", () => {
  const { Text } = require("react-native");
  return { QrSheet: ({ visible }: { visible: boolean }) => (visible ? <Text>qr-sheet</Text> : null) };
});

const mockGet = jest.fn();
const mockCreate = jest.fn();
const mockUpdate = jest.fn();
jest.mock("@/lib/sponsorLinks", () => ({
  ...jest.requireActual("@/lib/sponsorLinks"),
  getMySponsorLink: () => mockGet(),
  createSponsorLink: (h?: string) => mockCreate(h),
  updateSponsorLink: (p: unknown) => mockUpdate(p),
}));

import * as Clipboard from "expo-clipboard";
import { trackLinkCardViewed, trackLinkCreated } from "@/lib/analytics/mixpanel";
import { SponsorLinkCard, resetLinkCardViewForTests } from "../SponsorLinkCard";

beforeEach(() => {
  jest.clearAllMocks();
  mockProfile.workEmailVerified = false;
  resetLinkCardViewForTests();
});

describe("SponsorLinkCard", () => {
  it("renders nothing when the feature is off (404)", async () => {
    mockGet.mockRejectedValue(new ApiError("Not found", 404));
    const { toJSON } = renderWithQuery(<SponsorLinkCard />);
    await waitFor(() => expect(mockGet).toHaveBeenCalled());
    await act(async () => {});
    expect(toJSON()).toBeNull();
    expect(trackLinkCardViewed).not.toHaveBeenCalled();
  });

  it("feature off: asked once, not again on every remount", async () => {
    mockGet.mockRejectedValue(new ApiError("Not found", 404));
    const { toJSON, rerender, client } = renderWithQuery(<SponsorLinkCard />);
    await waitFor(() => expect(mockGet).toHaveBeenCalledTimes(1));
    await act(async () => {});
    // Leave the Account tab and come back: the card unmounts and remounts.
    rerender(<></>);
    rerender(<SponsorLinkCard />);
    await act(async () => {});
    expect(mockGet).toHaveBeenCalledTimes(1);
    expect(toJSON()).toBeNull();
    const state = client.getQueryState(["sponsor-link", "me", "u1"]);
    expect(state?.status).toBe("success");
    expect(state?.data).toMatchObject({ unavailable: true, link: null });
  });

  it("locked: sends them into the existing work-email verify sheet", async () => {
    mockGet.mockResolvedValue({ eligible: false, reason: "verify_work_email", link: null });
    const { findByText, getByText, queryByText } = renderWithQuery(<SponsorLinkCard />);
    expect(await findByText(/Verify your work email to turn it on/)).toBeTruthy();
    expect(getByText(/really work at Lumen/)).toBeTruthy();
    expect(queryByText("verify-sheet")).toBeNull();
    fireEvent.press(getByText("Verify work email"));
    expect(getByText("verify-sheet")).toBeTruthy();
    expect(trackLinkCardViewed).toHaveBeenCalledWith({ state: "locked" });
  });

  it("create: turns the link on with the suggested handle, then shows it", async () => {
    mockGet.mockResolvedValue({ eligible: true, reason: null, suggested_handle: "yosef", link: null });
    mockCreate.mockResolvedValue(LINK);
    const { findByText, getByText, findByLabelText } = renderWithQuery(<SponsorLinkCard />);
    expect(await findByText(/r\/yosef$/)).toBeTruthy();
    fireEvent.press(getByText("Turn on my link"));
    expect(await findByLabelText("Share your link")).toBeTruthy();
    expect(mockCreate).toHaveBeenCalledWith("yosef");
    expect(trackLinkCreated).toHaveBeenCalledWith({ usedSuggestion: true });
  });

  it("create: if the suggestion was just taken, lets the server pick", async () => {
    mockGet.mockResolvedValue({ eligible: true, reason: null, suggested_handle: "yosef", link: null });
    mockCreate
      .mockRejectedValueOnce(new ApiError("taken", 400, "handle_taken"))
      .mockResolvedValueOnce({ ...LINK, handle: "yosef-w", url: "https://backchannel.it.com/r/yosef-w" });
    const { findByText, getByText } = renderWithQuery(<SponsorLinkCard />);
    fireEvent.press(await findByText("Turn on my link"));
    expect(await findByText(/r\/yosef-w$/)).toBeTruthy();
    expect(mockCreate).toHaveBeenNthCalledWith(2, undefined);
    expect(getByText("3 of 10 open requests")).toBeTruthy();
  });

  it("active: link, counts, stats, copy, QR and the web-requests row", async () => {
    mockGet.mockResolvedValue({
      eligible: true,
      reason: null,
      link: { ...LINK, web_requests_waiting: 2, stats_7d: { views: 1234, requests: 9, connected: 4 } },
    });
    const { findByText, getByText, getByLabelText } = renderWithQuery(<SponsorLinkCard />);
    expect(await findByText("3 of 10 open requests")).toBeTruthy();
    expect(getByText("Accepting")).toBeTruthy();
    expect(getByText("1.2k")).toBeTruthy();
    expect(getByText("2 web requests waiting")).toBeTruthy();

    await act(async () => {
      fireEvent.press(getByLabelText("Copy link"));
    });
    expect(Clipboard.setStringAsync).toHaveBeenCalledWith("https://backchannel.it.com/r/yosef?s=copy");

    fireEvent.press(getByLabelText("Show QR code"));
    expect(getByText("qr-sheet")).toBeTruthy();

    fireEvent.press(getByText("2 web requests waiting"));
    expect(mockPush).toHaveBeenCalledWith("/sponsor-link/requests");
    fireEvent.press(getByLabelText("Link settings"));
    expect(mockPush).toHaveBeenCalledWith("/sponsor-link");
  });

  it("nothing pending but accepted ones waiting: the requests screen stays reachable", async () => {
    mockGet.mockResolvedValue({
      eligible: true,
      reason: null,
      link: { ...LINK, web_requests_waiting: 0, web_requests_accepted: 2 },
    });
    const { findByText } = renderWithQuery(<SponsorLinkCard />);
    const row = await findByText("2 accepted, waiting to join");
    fireEvent.press(row);
    expect(mockPush).toHaveBeenCalledWith("/sponsor-link/requests");
  });

  it("no requests at all: no row", async () => {
    mockGet.mockResolvedValue({
      eligible: true,
      reason: null,
      link: { ...LINK, web_requests_waiting: 0 },
    });
    const { findByText, queryByText } = renderWithQuery(<SponsorLinkCard />);
    expect(await findByText("3 of 10 open requests")).toBeTruthy();
    expect(queryByText(/waiting/)).toBeNull();
  });

  it("full: says so, and how to open a spot", async () => {
    mockGet.mockResolvedValue({ eligible: true, reason: null, link: { ...LINK, open_count: 10 } });
    const { findByText, getByText } = renderWithQuery(<SponsorLinkCard />);
    expect(await findByText("Full · 10 of 10 open")).toBeTruthy();
    expect(getByText(/New visitors see you're at capacity/)).toBeTruthy();
  });

  it("paused: one tap to start accepting again, rolled back if it fails", async () => {
    mockGet.mockResolvedValue({ eligible: true, reason: null, link: { ...LINK, status: "paused" } });
    mockUpdate.mockRejectedValueOnce(new ApiError("Down", 503));
    const { findByText, getByText, queryByText } = renderWithQuery(<SponsorLinkCard />);
    fireEvent.press(await findByText("Start accepting"));
    await waitFor(() => expect(mockUpdate).toHaveBeenCalledWith({ status: "active" }));
    // Failed → back to paused.
    await waitFor(() => expect(getByText("Paused")).toBeTruthy());

    mockUpdate.mockResolvedValueOnce({ ...LINK, status: "active" });
    fireEvent.press(getByText("Start accepting"));
    await waitFor(() => expect(getByText("Accepting")).toBeTruthy());
    expect(queryByText("Start accepting")).toBeNull();
  });

  it("\"viewed\" fires once per tab visit: not on a status toggle, not on remount", async () => {
    mockGet.mockResolvedValue({ eligible: true, reason: null, link: { ...LINK, status: "paused" } });
    mockUpdate.mockResolvedValueOnce({ ...LINK, status: "active" });
    const first = renderWithQuery(<SponsorLinkCard />);
    fireEvent.press(await first.findByText("Start accepting"));
    await waitFor(() => expect(first.getByText("Accepting")).toBeTruthy());
    expect(trackLinkCardViewed).toHaveBeenCalledTimes(1);
    expect(trackLinkCardViewed).toHaveBeenCalledWith({ state: "paused" });
    first.unmount();
    const again = renderWithQuery(<SponsorLinkCard />);
    await again.findByText("Start accepting");
    expect(trackLinkCardViewed).toHaveBeenCalledTimes(1);
  });

  it("asks again once the work email gets verified", async () => {
    mockGet.mockResolvedValue({ eligible: false, reason: "verify_work_email", link: null });
    const { findByText, rerender } = renderWithQuery(<SponsorLinkCard />);
    await findByText("Verify work email");
    mockGet.mockResolvedValue({ eligible: true, reason: null, suggested_handle: "yosef", link: null });
    mockProfile.workEmailVerified = true;
    rerender(<SponsorLinkCard />);
    expect(await findByText("Turn on my link")).toBeTruthy();
  });
});
