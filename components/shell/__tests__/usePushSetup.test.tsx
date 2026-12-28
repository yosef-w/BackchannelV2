import { act, renderHook } from "@testing-library/react-native";
import { AppState } from "react-native";

jest.mock("@/lib/api", () => ({ registerDevice: jest.fn(async () => {}) }));
jest.mock("@/lib/localNotifications", () => ({
  cancelUnfinishedDeckReminder: jest.fn(),
  scheduleDailyDeckReminder: jest.fn(),
  scheduleUnfinishedDeckReminder: jest.fn(),
}));
jest.mock("@/lib/analytics/mixpanel", () => new Proxy({}, { get: () => () => {} }));
jest.mock("@/lib/sentry", () => ({ Sentry: { captureException: jest.fn() } }));
jest.mock("@/stores/useAuthStore", () => {
  const state = { isAuthenticated: true, setDeviceToken: () => {} };
  return { useAuthStore: (sel: (s: typeof state) => unknown) => sel(state) };
});
jest.mock("@/stores/useSubscriptionStore", () => ({
  useSubscriptionStore: { getState: () => ({ isPremium: false }) },
}));
jest.mock("expo-constants", () => ({ __esModule: true, default: { expoConfig: null } }));
jest.mock("expo-notifications", () => ({
  getPermissionsAsync: jest.fn(async () => ({ status: "granted" })),
  getExpoPushTokenAsync: jest.fn(async () => ({ data: "t" })),
}));

import * as local from "@/lib/localNotifications";
import { useJobsStore } from "@/stores/useJobsStore";
import { usePushSetup } from "../usePushSetup";

const daily = local.scheduleDailyDeckReminder as jest.Mock;
const cancel = local.cancelUnfinishedDeckReminder as jest.Mock;
const nudge = local.scheduleUnfinishedDeckReminder as jest.Mock;

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(console, "log").mockImplementation(() => {});
  (AppState as { currentState: string }).currentState = "active";
  useJobsStore.getState().reset();
});

it("a cold start clears the old nudge, and opening the deck re-arms the daily one", async () => {
  renderHook(() => usePushSetup("applicant"));
  expect(cancel).toHaveBeenCalledTimes(1);
  await act(async () => {});
  expect(daily).toHaveBeenCalledTimes(1);
  await act(async () => useJobsStore.getState().markDeckOpened());
  expect(daily).toHaveBeenCalledTimes(2);
});

it("leaving with a finished deck clears the nudge instead of setting one", async () => {
  const listen = AppState.addEventListener as jest.Mock;
  listen.mockClear();
  renderHook(() => usePushSetup("sponsor"));
  await act(async () => {});
  cancel.mockClear();
  useJobsStore.setState({ sponsorDeckLength: 2, progress: 3 });
  listen.mock.calls.at(-1)[1]("background");
  expect(cancel).toHaveBeenCalled();
  expect(nudge).not.toHaveBeenCalled();
  useJobsStore.setState({ progress: 1 });
  listen.mock.calls.at(-1)[1]("background");
  expect(nudge).toHaveBeenCalledWith(2, "sponsor");
});
