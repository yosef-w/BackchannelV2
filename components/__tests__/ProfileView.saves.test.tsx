/**
 * What the Account tab tells people about their saves, with the real store
 * and only the network mocked:
 *   1. a refused bio says so, isn't shown as saved, and doesn't stay queued
 *   2. a job added and left empty never reaches the server
 *   3. a location only changes once the server has it
 *   4. Invite explains itself when the account id isn't there yet
 */
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";

jest.mock("@react-native-async-storage/async-storage", () =>
  require("@react-native-async-storage/async-storage/jest/async-storage-mock"),
);
jest.mock("@/components/ui/icons", () => {
  const stub = () => null;
  return new Proxy({}, { get: () => stub });
});
jest.mock("expo-router", () => ({
  useRouter: () => ({ navigate: jest.fn(), push: jest.fn(), replace: jest.fn() }),
}));
jest.mock("@tanstack/react-query", () => ({ useQueryClient: () => ({}) }));
jest.mock("expo-notifications", () => ({}));
jest.mock("expo-image-picker", () => ({}));
jest.mock("expo-document-picker", () => ({}));
jest.mock("@/lib/sentry", () => ({
  Sentry: { captureException: jest.fn() },
  logBreadcrumb: jest.fn(),
}));
jest.mock("@/lib/analytics/mixpanel", () =>
  new Proxy({ __esModule: true }, {
    get: (t: Record<string, unknown>, k: string) => (k in t ? t[k] : () => {}),
  }),
);
jest.mock("@/lib/localNotifications", () => ({}));
jest.mock("@/lib/checkInNudges", () => ({}));
jest.mock("@/lib/switchSide", () => {
  const { create } = require("zustand");
  return { switchSide: jest.fn(), useSideSwitchStore: create(() => ({ serverSupportsSides: false })) };
});
jest.mock("@/lib/sso", () => ({}));
jest.mock("@/stores/useSubscriptionStore", () => {
  const { create } = require("zustand");
  return { useSubscriptionStore: create(() => ({ isPremium: false, reset: () => {} })) };
});
jest.mock("@/components/premium/PremiumSheet", () => ({ PremiumSheet: () => null }));
jest.mock("@/components/profile/ProfilePreview", () => ({ ProfilePreview: () => null }));
jest.mock("@/components/profile/NotificationsScreen", () => ({ NotificationsScreen: () => null }));
jest.mock("@/components/profile/PrivacySecurityScreen", () => ({ PrivacySecurityScreen: () => null }));
jest.mock("@/components/profile/ProfileActionSheet", () => ({ ProfileActionSheet: () => null }));
jest.mock("@/constants/config", () => ({
  ...jest.requireActual("@/constants/config"),
  GOOGLE_PLACES_API_KEY: "",
}));
const mockLocation = jest.fn();
const mockShare = jest.fn(async () => true);
jest.mock("@/lib/invite", () => ({ shareInvite: (...a: unknown[]) => mockShare(...(a as [])) }));
jest.mock("@/lib/api", () => ({
  updateGeneralProfile: (...a: unknown[]) => mockLocation(...a),
  getExtractedResumeText: async () => ({ extracted_resume_text: null, updated_at: null, message: "" }),
}));
const mockUpdate = jest.fn();
const mockGet = jest.fn();
jest.mock("@/lib/auth-api", () => ({
  authApi: {
    updateProfile: (...a: unknown[]) => mockUpdate(...a),
    getProfile: (...a: unknown[]) => mockGet(...a),
  },
}));

import { ProfileView } from "../ProfileView";
import { useToastStore } from "@/stores/useToastStore";
import { useUserProfileStore } from "@/stores/useUserProfileStore";

const store = () => useUserProfileStore.getState();
const toast = () => useToastStore.getState().message;

beforeEach(async () => {
  jest.clearAllMocks();
  mockUpdate.mockResolvedValue({ message: "" });
  mockLocation.mockResolvedValue({ message: "", updated_fields: [] });
  mockGet.mockRejectedValue(new Error("no"));
  useToastStore.setState({ message: "", visible: false });
  await store().clearData();
  const d = store().data;
  useUserProfileStore.setState({
    userId: "u1",
    isSyncing: false,
    data: {
      ...d,
      personal: {
        ...d.personal,
        firstName: "Ana",
        lastName: "Lee",
        address: { ...d.personal.address, city: "Austin", state: "TX" },
      },
      professional: { ...d.professional, title: "PM", summary: "Old bio", experiences: [] },
      education: { ...d.education, entries: [] },
    },
  });
});

const openEditor = async (ui: ReturnType<typeof render>) => {
  await act(async () => {
    fireEvent.press(ui.getByLabelText("Edit name, title and contact"));
  });
};

it("says a refused bio wasn't saved, and puts the saved one back", async () => {
  mockUpdate.mockRejectedValueOnce(new Error("Bio contains inappropriate content"));
  const ui = render(<ProfileView userType="applicant" />);
  await openEditor(ui);
  const field = ui.getByDisplayValue("Old bio");
  fireEvent.changeText(field, "Bad words");
  await act(async () => {
    fireEvent(field, "blur");
  });
  await waitFor(() => expect(ui.getByText("Couldn't save")).toBeTruthy());
  expect(ui.queryByText("Saved")).toBeNull();
  expect(toast()).toBe("That has language we can't allow. Please reword it.");
  expect(store().data.professional.summary).toBe("Old bio");
  // Their words are still in the field to fix.
  expect(ui.getByDisplayValue("Bad words")).toBeTruthy();
});

it("doesn't save a field that was only passed through", async () => {
  const ui = render(<ProfileView userType="applicant" />);
  await openEditor(ui);
  await act(async () => {
    fireEvent(ui.getByDisplayValue("Ana"), "blur");
  });
  expect(mockUpdate).not.toHaveBeenCalled();
  expect(store().dirtyFields.size).toBe(0);
});

it("saves a job only once something is typed in it", async () => {
  const ui = render(<ProfileView userType="applicant" />);
  await act(async () => {
    fireEvent.press(ui.getByLabelText("Edit experience"));
  });
  await act(async () => {
    fireEvent.press(ui.getByText("Add Work Experience"));
  });
  expect(ui.getByText("New Position")).toBeTruthy();
  expect(store().data.professional.experiences).toEqual([]);
  expect(store().dirtyFields.size).toBe(0);
  await act(async () => {
    fireEvent.changeText(ui.getByPlaceholderText("e.g., Google"), "Acme");
  });
  expect(store().data.professional.experiences).toHaveLength(1);
});

it("keeps the saved city when the location save fails", async () => {
  mockLocation.mockRejectedValueOnce(new Error("API Error: 500"));
  const ui = render(<ProfileView userType="applicant" />);
  await openEditor(ui);
  const field = ui.getByPlaceholderText("e.g., San Francisco, CA");
  fireEvent.changeText(field, "Denver, CO");
  await act(async () => {
    fireEvent(field, "blur");
  });
  expect(store().data.personal.address.city).toBe("Austin");
  expect(toast()).toMatch(/Couldn't save your location/);
  await act(async () => {
    fireEvent(field, "blur");
  });
  expect(mockLocation).toHaveBeenLastCalledWith({ location: "Denver, CO", city: "Denver", state: "CO" });
  expect(store().data.personal.address.city).toBe("Denver");
});

it("invites once the account id is known, and says so when it isn't", async () => {
  const ui = render(<ProfileView userType="applicant" />);
  await act(async () => {
    fireEvent.press(ui.getByText("Invite"));
  });
  expect(mockShare).toHaveBeenCalledWith("applicant", "u1", "settings");
  mockShare.mockClear();
  await act(async () => {
    useUserProfileStore.setState({ userId: null });
  });
  await act(async () => {
    fireEvent.press(ui.getByText("Invite"));
  });
  expect(mockGet).toHaveBeenCalled();
  expect(mockShare).not.toHaveBeenCalled();
  expect(toast()).toMatch(/Couldn't make your invite link/);
});
