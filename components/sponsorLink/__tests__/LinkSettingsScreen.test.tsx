import React from "react";
import { Alert } from "react-native";
import { act, fireEvent, waitFor } from "@testing-library/react-native";
import { ApiError } from "@/lib/api";
import { LINK, ROLES } from "./fixtures";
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
jest.mock("expo-router", () => ({
  router: { push: jest.fn(), back: jest.fn(), navigate: jest.fn(), canGoBack: () => true },
}));
jest.mock("react-native-safe-area-context", () => {
  const { View } = require("react-native");
  return { SafeAreaView: View };
});
jest.mock("@/lib/analytics/mixpanel", () => ({
  trackApiError: jest.fn(),
  trackLinkSettingsChanged: jest.fn(),
  trackLinkShared: jest.fn(),
}));
jest.mock("@/stores/useUserProfileStore", () => ({
  useUserProfileStore: (sel: (s: unknown) => unknown) =>
    sel({
      userId: "u1",
      data: { professional: { company: "Lumen" }, personal: { firstName: "Yosef", lastName: "Wolday" } },
    }),
}));
jest.mock("../QrSheet", () => ({ QrSheet: () => null }));
const mockOpen = jest.fn();
jest.mock("@/lib/openExternalUrl", () => ({ openExternalUrl: (u: string) => mockOpen(u) }));

const mockGet = jest.fn();
const mockUpdate = jest.fn();
const mockRole = jest.fn();
const mockCheck = jest.fn();
jest.mock("@/lib/sponsorLinks", () => ({
  ...jest.requireActual("@/lib/sponsorLinks"),
  getMySponsorLink: () => mockGet(),
  updateSponsorLink: (p: unknown) => mockUpdate(p),
  setRoleOnLink: (id: string, v: boolean) => mockRole(id, v),
  checkHandle: (h: string) => mockCheck(h),
}));

import { useToastStore } from "@/stores/useToastStore";
import { LinkSettingsScreen } from "../LinkSettingsScreen";

const DATA = { eligible: true, reason: null, link: { ...LINK, roles: ROLES } };

beforeEach(() => {
  jest.clearAllMocks();
  mockGet.mockResolvedValue(DATA);
  mockUpdate.mockImplementation(async (p: object) => ({ ...DATA.link, ...p }));
});

describe("LinkSettingsScreen", () => {
  it("saves a new handle only once the server says it's available", async () => {
    mockCheck.mockResolvedValue({ available: false, code: "handle_taken", suggestion: "yosef-w" });
    const { findByLabelText, getByText, getByLabelText, findByText } = renderWithQuery(
      <LinkSettingsScreen />,
    );
    const input = await findByLabelText("Your handle");
    fireEvent.changeText(input, "Yosef");
    // Same as the current handle: no Save at all.
    expect(() => getByText("Save handle")).toThrow();

    fireEvent.changeText(input, "Yosef W");
    expect(getByLabelText("Save handle").props.accessibilityState.disabled).toBe(true);
    expect(await findByText("That one's taken.")).toBeTruthy();
    expect(mockCheck).toHaveBeenCalledWith("yosef-w");

    // A free handle → checked → available → Save.
    mockCheck.mockResolvedValue({ available: true, code: null, suggestion: null });
    fireEvent.changeText(input, "yosef-wolday");
    expect(await findByText("Available")).toBeTruthy();
    const save = getByLabelText("Save handle");
    expect(save.props.accessibilityState.disabled).toBe(false);
    await act(async () => {
      fireEvent.press(save);
    });
    expect(mockUpdate).toHaveBeenCalledWith({ handle: "yosef-wolday" });
  });

  it("shows a tappable suggestion when a handle is taken", async () => {
    mockCheck.mockResolvedValueOnce({ available: false, code: "handle_taken", suggestion: "maya-c2" });
    mockCheck.mockResolvedValueOnce({ available: true, code: null, suggestion: null });
    const { findByLabelText, findByText } = renderWithQuery(<LinkSettingsScreen />);
    fireEvent.changeText(await findByLabelText("Your handle"), "maya-c");
    fireEvent.press(await findByLabelText("Use maya-c2 instead"));
    expect(await findByText("Available")).toBeTruthy();
    expect(mockCheck).toHaveBeenLastCalledWith("maya-c2");
  });

  it("batches stepper taps into one save", async () => {
    jest.useFakeTimers();
    try {
      const { findByTestId, getByTestId } = renderWithQuery(<LinkSettingsScreen />);
      const plus = await findByTestId("max-open-plus");
      fireEvent.press(plus);
      fireEvent.press(plus);
      fireEvent.press(plus);
      expect(getByTestId("max-open-value").props.children).toBe(13);
      expect(mockUpdate).not.toHaveBeenCalled();
      await act(async () => {
        jest.advanceTimersByTime(700);
      });
      expect(mockUpdate).toHaveBeenCalledTimes(1);
      expect(mockUpdate).toHaveBeenCalledWith({ max_open: 13 });
    } finally {
      jest.useRealTimers();
    }
  });

  it("role switches are optimistic and snap back with a toast on failure", async () => {
    mockRole.mockRejectedValueOnce(new ApiError("Down", 503));
    const { findByLabelText } = renderWithQuery(<LinkSettingsScreen />);
    const sw = await findByLabelText("Staff Engineer");
    expect(sw.props.value).toBe(false);
    await act(async () => {
      fireEvent(sw, "valueChange", true);
    });
    expect(mockRole).toHaveBeenCalledWith("j2", true);
    await waitFor(async () => expect((await findByLabelText("Staff Engineer")).props.value).toBe(false));
    expect(useToastStore.getState().message).toMatch(/our side/);
  });

  it("saves the intro when they leave the field, trimmed, and null when emptied", async () => {
    const { findByLabelText } = renderWithQuery(<LinkSettingsScreen />);
    const intro = await findByLabelText("Intro");
    fireEvent.changeText(intro, "  Happy to refer designers.  ");
    await act(async () => {
      fireEvent(intro, "blur");
    });
    expect(mockUpdate).toHaveBeenCalledWith({ intro: "Happy to refer designers." });
    fireEvent.changeText(intro, "   ");
    await act(async () => {
      fireEvent(intro, "blur");
    });
    expect(mockUpdate).toHaveBeenLastCalledWith({ intro: null });
  });

  it("asks before turning the link off", async () => {
    const alert = jest.spyOn(Alert, "alert").mockImplementation((_t, _m, buttons) => {
      buttons?.find((b) => b.style === "destructive")?.onPress?.();
    });
    const { findByLabelText } = renderWithQuery(<LinkSettingsScreen />);
    await act(async () => {
      fireEvent.press(await findByLabelText("Turn off my link"));
    });
    expect(alert).toHaveBeenCalled();
    expect(mockUpdate).toHaveBeenCalledWith({ status: "off" });
    alert.mockRestore();
  });

  it("\"See your page\" opens the browser view, not the app's own universal link", async () => {
    const { findByLabelText } = renderWithQuery(<LinkSettingsScreen />);
    fireEvent.press(await findByLabelText("See your page"));
    expect(mockOpen).toHaveBeenCalledWith("https://backchannel.it.com/r/yosef?view=web");
  });

  it("explains when there's no link to set up", async () => {
    mockGet.mockResolvedValue({ eligible: true, reason: null, suggested_handle: "yosef", link: null });
    const { findByText } = renderWithQuery(<LinkSettingsScreen />);
    expect(await findByText(/Turn on your referral link from your Account tab/)).toBeTruthy();
  });

  it("says it isn't available when the feature is off (404)", async () => {
    mockGet.mockRejectedValue(new ApiError("Not found", 404));
    const { findByText } = renderWithQuery(<LinkSettingsScreen />);
    expect(await findByText(/isn't available right now/)).toBeTruthy();
  });
});
