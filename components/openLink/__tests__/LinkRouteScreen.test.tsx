// The /r/... doorway on a signed-out cold start: the landing, and its link
// pill following the latest pending link.

import React from "react";
import { act, render, screen } from "@testing-library/react-native";

jest.mock("@/components/ui/icons", () => {
  const stub = () => null;
  return new Proxy({}, { get: () => stub });
});
jest.mock("react-native-safe-area-context", () => {
  const { View } = jest.requireActual("react-native");
  return { SafeAreaView: View };
});
jest.mock("@react-native-async-storage/async-storage", () =>
  require("@react-native-async-storage/async-storage/jest/async-storage-mock"),
);
jest.mock("@/lib/analytics/mixpanel", () => ({ trackApiError: jest.fn() }));
jest.mock("@/lib/sentry", () => ({ logBreadcrumb: jest.fn(), captureApiServerError: jest.fn() }));
const mockRouter = { back: jest.fn(), replace: jest.fn(), push: jest.fn(), canGoBack: () => false };
jest.mock("expo-router", () => ({
  useRouter: () => mockRouter,
  useLocalSearchParams: () => ({ handle: "yosef" }),
}));
jest.mock("@/stores/useAuthStore", () => ({
  useAuthStore: (sel: (s: unknown) => unknown) => sel({ isLoading: false, isAuthenticated: false }),
}));

import { usePendingLinkStore } from "@/lib/pendingSponsorLink";
import { LinkRouteScreen } from "../LinkRouteScreen";

beforeEach(() => {
  usePendingLinkStore.setState({ link: null, hydrated: false });
});

describe("LinkRouteScreen landing", () => {
  it("shows the link it was opened with, then follows a newer pending link", async () => {
    render(<LinkRouteScreen />);
    expect(await screen.findByText("backchannel.it.com/r/yosef")).toBeTruthy();
    expect(usePendingLinkStore.getState().link?.handle).toBe("yosef");
    // Another link opened over the landing replaces the pending one.
    await act(async () => {
      await usePendingLinkStore
        .getState()
        .save({ handle: "maya", roleSlug: null, ref: null, savedAt: Date.now() });
    });
    expect(screen.getByText("backchannel.it.com/r/maya")).toBeTruthy();
    expect(screen.getByLabelText(/slash r slash maya/)).toBeTruthy();
    expect(mockRouter.back).not.toHaveBeenCalled();
    expect(mockRouter.replace).not.toHaveBeenCalled();
  });
});
