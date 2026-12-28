/** One account's data never reaches the next person on the same phone. */
import AsyncStorage from "@react-native-async-storage/async-storage";

jest.mock("@react-native-async-storage/async-storage", () =>
  require("@react-native-async-storage/async-storage/jest/async-storage-mock"),
);
jest.mock("@/lib/sentry", () => ({ Sentry: { captureException: jest.fn() } }));
const mockCancel = jest.fn(async (_id: string) => {});
jest.mock("expo-notifications", () => ({
  cancelScheduledNotificationAsync: (id: string) => mockCancel(id),
}));
jest.mock("@/lib/analytics/mixpanel", () => new Proxy({}, { get: () => jest.fn() }));

import { holdDecision, peekHeldDecision } from "@/components/home/heldDecision";
import { useAuthStore } from "@/stores/useAuthStore";
import { useJobsStore } from "@/stores/useJobsStore";
import { useOnboardingStore } from "@/stores/useOnboardingStore";
import { useUserProfileStore } from "@/stores/useUserProfileStore";
import {
  getPendingSsoSession,
  savePendingSsoSession,
} from "@/utils/onboardingDraft";
import { resumeRolelessSignup } from "../resumeRolelessSignup";
import {
  clearDataOfOtherAccount,
  clearLocalAccountData,
  clearPerUserDeviceState,
} from "../sessionTeardown";

const sso = {
  provider: "apple" as const,
  userId: "alice",
  email: "alice@x.com",
  givenName: "Alice",
  familyName: null,
};
const profile = () => useUserProfileStore.getState();
const seedAlice = async () => {
  jest.useFakeTimers();
  await profile().seedSessionEmail("alice@x.com");
  await profile().updateProfessional({ summary: "Alice's bio" });
  await profile().updatePersonal({ profileImage: "alice.jpg" });
  useUserProfileStore.setState({ userId: "alice" });
  useJobsStore.setState({ currentIndex: 4 });
  holdDecision({ kind: "connect", applicantUserId: "u", jobId: null, name: "Bo" });
  useOnboardingStore.getState().updateApplicantData({ email: "alice@x.com" });
  await savePendingSsoSession(sso);
};
const expectClean = () => {
  expect(profile().data.professional.summary).toBe("");
  expect(profile().data.personal.profileImage).toBeFalsy();
  expect(profile().dirtyFields.size).toBe(0);
  expect(profile().userId).toBeNull();
  expect(useJobsStore.getState().currentIndex).toBe(0);
  expect(peekHeldDecision()).toBeNull();
};

beforeEach(async () => {
  await AsyncStorage.clear();
  useAuthStore.setState({ isAuthenticated: false, role: null, roles: [] });
  useOnboardingStore.getState().clearProfile();
  await seedAlice();
});
afterAll(() => jest.useRealTimers());

describe("session teardown", () => {
  it("clears everything when a session ends", async () => {
    await clearPerUserDeviceState();
    expectClean();
    expect(useOnboardingStore.getState().applicantData).toEqual({});
    expect(await getPendingSsoSession()).toBeNull();
    expect(await AsyncStorage.getItem("autofill_data")).toBeNull();
  });

  it("cancels this phone's reminders, for both sides", async () => {
    mockCancel.mockClear();
    await clearPerUserDeviceState();
    const ids = mockCancel.mock.calls.map(([id]) => id);
    // Daily deck, unfinished deck, and a check-in reminder per side.
    expect(new Set(ids).size).toBeGreaterThanOrEqual(4);
    expect(ids.some((id) => /applicant/.test(id))).toBe(true);
    expect(ids.some((id) => /sponsor/.test(id))).toBe(true);
  });

  it("leaves a login that just finished alone", async () => {
    useAuthStore.setState({ isAuthenticated: true });
    await clearPerUserDeviceState();
    expect(profile().data.professional.summary).toBe("Alice's bio");
  });

  it("clears on login as someone else, keeps the same person's unsent edits", async () => {
    await clearDataOfOtherAccount({ userId: "alice", email: "alice@x.com" });
    expect(profile().dirtyFields.has("professional")).toBe(true);
    await clearDataOfOtherAccount({ userId: "bob", email: "bob@x.com" });
    expectClean();
  });

  it("goes by email after a relaunch, when the user id isn't known", async () => {
    useUserProfileStore.setState({ userId: null });
    await clearDataOfOtherAccount({ userId: "alice", email: "Alice@x.com " });
    expect(profile().data.professional.summary).toBe("Alice's bio");
    await clearDataOfOtherAccount({ userId: "bob", email: "bob@x.com" });
    expectClean();
  });

  it("keeps the sign-up in progress when a new account is created", async () => {
    await clearLocalAccountData();
    expectClean();
    expect(useOnboardingStore.getState().applicantData.email).toBe("alice@x.com");
  });
});

describe("resumeRolelessSignup", () => {
  it("restores a sign-up closed before a role was picked", async () => {
    useAuthStore.setState({ isAuthenticated: true });
    expect(await resumeRolelessSignup({ profileLoaded: false })).toBe(true);
    const s = useOnboardingStore.getState();
    expect(s.ssoSession).toEqual(sso);
    expect(s.sponsorData.firstName).toBe("Alice");
    // Already in progress: nothing to route.
    expect(await resumeRolelessSignup({ profileLoaded: true })).toBe(false);
  });

  it("leaves accounts with a role, and unconfirmed ones, alone", async () => {
    useAuthStore.setState({ isAuthenticated: true, role: "Sponsor" });
    expect(await resumeRolelessSignup({ profileLoaded: true })).toBe(false);
    useAuthStore.setState({ role: null });
    await AsyncStorage.clear();
    expect(await resumeRolelessSignup({ profileLoaded: false })).toBe(false);
    expect(await resumeRolelessSignup({ profileLoaded: true })).toBe(true);
    expect(useOnboardingStore.getState().ssoSession?.userId).toBe("alice");
  });
});
