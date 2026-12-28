/** app/reset-password.tsx and app/splash.tsx (tests can't live in app/). */
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";

const mockRouter = {
  back: jest.fn(),
  push: jest.fn(),
  replace: jest.fn(),
  canGoBack: jest.fn(() => false),
  canDismiss: jest.fn(() => true),
  dismissAll: jest.fn(),
};
let mockParams: Record<string, string> = {};
jest.mock("expo-router", () => ({
  get router() {
    return mockRouter;
  },
  useRouter: () => mockRouter,
  useLocalSearchParams: () => mockParams,
  useFocusEffect: (run: () => void) => {
    const { useEffect } = jest.requireActual("react");
    useEffect(run, [run]);
  },
}));
jest.mock("@react-native-async-storage/async-storage", () =>
  require("@react-native-async-storage/async-storage/jest/async-storage-mock"),
);
jest.mock("@/components/ui/icons", () => new Proxy({}, { get: () => () => null }));
jest.mock("@/components/brand/LogoHeader", () => ({ LogoHeader: () => null, LOGO_HEADER_CLEARANCE: 0 }));
jest.mock("@/components/cinema/BroadcastMoment", () => ({ BroadcastMoment: () => null }));
jest.mock("@/components/SplashScreen", () => ({ SplashScreen: () => null }));
jest.mock("@/lib/analytics/mixpanel", () => new Proxy({}, { get: () => jest.fn() }));
jest.mock("@/lib/sentry", () => ({ Sentry: { captureException: jest.fn() } }));
const mockReset = jest.fn();
jest.mock("@/lib/auth-api", () => ({ authApi: { resetPassword: (...a: unknown[]) => mockReset(...a) } }));
const mockTeardown = jest.fn(async () => {});
jest.mock("@/lib/sessionTeardown", () => ({ clearPerUserDeviceState: () => mockTeardown() }));
let mockPendingRole: string | null = null;
jest.mock("@/utils/onboardingDraft", () => ({ getPendingOnboardingRole: async () => mockPendingRole }));
jest.mock("@/lib/resumeRolelessSignup", () => ({ resumeRolelessSignup: async () => false }));

import ResetPasswordRoute from "@/app/reset-password";
import SplashRoute from "@/app/splash";
import { ApiError } from "@/lib/apiError";
import { useAuthStore } from "@/stores/useAuthStore";

const signedIn = (yes: boolean) =>
  useAuthStore.setState({
    isAuthenticated: yes, isLoading: false, role: yes ? "Applicant" : null,
    accessToken: yes ? "a" : null, refreshToken: yes ? "r" : null,
  });

beforeEach(() => {
  jest.clearAllMocks();
  mockParams = { token: "jwt" };
  mockPendingRole = null;
  mockReset.mockResolvedValue({});
  signedIn(false);
});

describe("reset password", () => {
  const submit = async (ui: ReturnType<typeof render>) => {
    fireEvent.changeText(ui.getByPlaceholderText("New password"), "Harbor-77-blue");
    fireEvent.changeText(ui.getByPlaceholderText("Confirm new password"), "Harbor-77-blue");
    await act(async () => {
      fireEvent(ui.getByPlaceholderText("Confirm new password"), "submitEditing");
    });
  };

  it("always has a way out", () => {
    const ui = render(<ResetPasswordRoute />);
    fireEvent.press(ui.getByText("Back to sign in"));
    expect(mockRouter.replace).toHaveBeenCalledWith("/sign-in");
  });

  it("leads to sign-in when the link has expired", async () => {
    mockReset.mockRejectedValue(new ApiError("Token has expired", 400));
    const ui = render(<ResetPasswordRoute />);
    await submit(ui);
    ui.getByText(/has expired or was already used/);
    expect(ui.queryByText("Reset password")).toBeNull();
    fireEvent.press(ui.getByText("Back to sign in"));
    expect(mockRouter.replace).toHaveBeenCalledWith("/sign-in");
  });

  it("takes a newer link on the same screen after an expired one", async () => {
    mockReset.mockRejectedValueOnce(new ApiError("Token has expired", 400));
    const ui = render(<ResetPasswordRoute />);
    await submit(ui);
    mockParams = { token: "newer" };
    ui.rerender(<ResetPasswordRoute />);
    expect(ui.queryByText(/has expired/)).toBeNull();
    await submit(ui);
    expect(mockReset).toHaveBeenLastCalledWith("newer", "Harbor-77-blue");
  });

  it("signs a signed-in phone out before saying it worked", async () => {
    signedIn(true);
    const ui = render(<ResetPasswordRoute />);
    await submit(ui);
    await waitFor(() =>
      expect(mockRouter.replace).toHaveBeenCalledWith({ pathname: "/reset-password", params: { done: "1" } }),
    );
    expect(useAuthStore.getState().isAuthenticated).toBe(false);
    expect(mockTeardown).toHaveBeenCalled();
    ui.unmount();
    mockParams = { done: "1" };
    const after = render(<ResetPasswordRoute />);
    fireEvent.press(after.getByText("Go to sign in"));
    expect(mockRouter.replace).toHaveBeenLastCalledWith("/sign-in");
  });
});

describe("the welcome screen, returned to after launch", () => {
  // The launch's own routing decision happens on the first focus.
  beforeAll(async () => {
    signedIn(false);
    const first = render(<SplashRoute />);
    first.unmount();
  });

  it("sends a signed-in account home", async () => {
    signedIn(true);
    render(<SplashRoute />);
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith("/dashboard"));
  });

  it("leaves someone who backed out of sign-up alone", async () => {
    signedIn(true);
    mockPendingRole = "applicant";
    render(<SplashRoute />);
    await act(async () => {});
    expect(mockRouter.replace).not.toHaveBeenCalled();
  });
});
