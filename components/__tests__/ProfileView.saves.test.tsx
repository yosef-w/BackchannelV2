/**
 * What the Account tab tells people about their saves, with the real store
 * and only the network mocked:
 *   1. a refused bio says so, isn't shown as saved, and doesn't stay queued
 *   2. a job added and left empty never reaches the server
 *   3. a location only changes once the server has it
 *   4. Invite explains itself when the account id isn't there yet
 *   5. a profile that didn't load says so instead of looking empty
 *   6. logging out saves what's waiting first, and never hangs
 *   7. a photo only becomes the profile photo once the server has it
 */
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";
import { Alert } from "react-native";

jest.mock("@react-native-async-storage/async-storage", () =>
  require("@react-native-async-storage/async-storage/jest/async-storage-mock"),
);
jest.mock("@/components/ui/icons", () => {
  const stub = () => null;
  return new Proxy({}, { get: () => stub });
});
jest.mock("expo-router", () => ({
  useRouter: () => ({ navigate: jest.fn(), push: jest.fn(), replace: mockReplace }),
}));
const mockReplace = jest.fn();
jest.mock("@tanstack/react-query", () => ({ useQueryClient: () => ({}) }));
jest.mock("expo-notifications", () => ({}));
jest.mock("expo-image-picker", () => ({
  MediaTypeOptions: { Images: "Images" },
  launchImageLibraryAsync: async () => ({ canceled: false, assets: [{ uri: "file://me.jpg" }] }),
}));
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
jest.mock("@/lib/localNotifications", () => ({
  cancelDailyDeckReminder: async () => {},
  cancelUnfinishedDeckReminder: async () => {},
}));
jest.mock("@/lib/checkInNudges", () => ({ cancelCheckInNudges: async () => {} }));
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
jest.mock("@/components/ui/DismissibleSheet", () => {
  const { View } = jest.requireActual("react-native");
  return { DismissibleSheet: View, SheetScrollView: View };
});
jest.mock("@/constants/config", () => ({
  ...jest.requireActual("@/constants/config"),
  GOOGLE_PLACES_API_KEY: "",
}));
const mockLocation = jest.fn();
const mockLogout = jest.fn();
const mockPhoto = jest.fn();
const mockShare = jest.fn(async () => true);
jest.mock("@/lib/invite", () => ({ shareInvite: (...a: unknown[]) => mockShare(...(a as [])) }));
jest.mock("@/lib/api", () => ({
  updateGeneralProfile: (...a: unknown[]) => mockLocation(...a),
  logout: (...a: unknown[]) => mockLogout(...a),
  uploadProfileImage: (...a: unknown[]) => mockPhoto(...a),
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
import { useAuthStore } from "@/stores/useAuthStore";
import { useToastStore } from "@/stores/useToastStore";
import { useUserProfileStore } from "@/stores/useUserProfileStore";

const store = () => useUserProfileStore.getState();
const toast = () => useToastStore.getState().message;

beforeEach(async () => {
  jest.clearAllMocks();
  mockUpdate.mockResolvedValue({ message: "" });
  mockLocation.mockResolvedValue({ message: "", updated_fields: [] });
  mockGet.mockRejectedValue(new Error("no"));
  mockLogout.mockResolvedValue(undefined);
  useAuthStore.setState({
    isAuthenticated: true, accessToken: "a", refreshToken: "r", deviceToken: "d", role: "Applicant", roles: ["Applicant"],
  });
  useToastStore.setState({ message: "", visible: false });
  await store().clearData();
  const d = store().data;
  useUserProfileStore.setState({
    userId: "u1",
    isLoaded: true,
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
    fireEvent.press(ui.getByText("Add work experience"));
  });
  expect(ui.getByText("New position")).toBeTruthy();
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

it("says the profile didn't load, and shows it once it does", async () => {
  jest.spyOn(console, "warn").mockImplementation(() => {});
  await act(async () => {
    await store().clearData();
  });
  mockGet.mockRejectedValueOnce(Object.assign(new Error("You're offline"), { name: "NetworkError" }));
  const ui = render(<ProfileView userType="applicant" />);
  await waitFor(() => ui.getByText("Couldn't load your profile"));
  expect(ui.queryByLabelText("Edit name, title and contact")).toBeNull();
  ui.getByText("Log out"); // still reachable
  mockGet.mockResolvedValueOnce({
    USER_ID: "u1", EMAIL: "ana@x.com", FIRST_NAME: "Ana", LAST_NAME: "Lee", BIO: "Hi", LOCATION: "Austin, TX",
    applicant_profile: { CURRENT_ROLE: "PM", SKILLS: ["SQL"] },
  });
  await act(async () => {
    fireEvent.press(ui.getByText("Try again"));
  });
  await waitFor(() => ui.getByLabelText("Edit name, title and contact"));
  expect(ui.queryByText("Couldn't load your profile")).toBeNull();
});

describe("logging out", () => {
  const confirm = async (ui: ReturnType<typeof render>) => {
    fireEvent.press(ui.getByText("Log out"));
    const buttons = ui.getAllByText("Log out");
    await act(async () => {
      fireEvent.press(buttons[buttons.length - 1]);
    });
  };

  it("saves waiting edits first, then ends the session in one call", async () => {
    const ui = render(<ProfileView userType="applicant" />);
    await act(async () => {
      await store().updateSkills(["SQL"]);
    });
    await confirm(ui);
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/splash"));
    expect(mockUpdate.mock.invocationCallOrder[0]).toBeLessThan(mockLogout.mock.invocationCallOrder[0]);
    expect(mockLogout.mock.calls).toEqual([[{ refreshToken: "r", deviceToken: "d" }]]);
    expect(useAuthStore.getState().isAuthenticated).toBe(false);
  });

  it("asks before losing edits that can't be saved", async () => {
    jest.spyOn(console, "warn").mockImplementation(() => {});
    const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
    mockUpdate.mockRejectedValue(Object.assign(new Error("You're offline"), { name: "NetworkError" }));
    const ui = render(<ProfileView userType="applicant" />);
    await act(async () => {
      await store().updateSkills(["SQL"]);
    });
    await confirm(ui);
    await waitFor(() => expect(alert).toHaveBeenCalled());
    expect(mockLogout).not.toHaveBeenCalled();
    expect(store().data.skills).toEqual(["SQL"]);
    await act(async () => {
      alert.mock.calls[0][2]![1].onPress!();
    });
    await waitFor(() => expect(mockReplace).toHaveBeenCalledWith("/splash"));
    alert.mockRestore();
  });

  it("doesn't wait on a server that never answers", async () => {
    jest.useFakeTimers();
    mockLogout.mockReturnValue(new Promise(() => {}));
    const ui = render(<ProfileView userType="applicant" />);
    await confirm(ui);
    ui.getByText("Logging out…");
    await act(async () => {
      await jest.advanceTimersByTimeAsync(4_500);
    });
    expect(mockReplace).toHaveBeenCalledWith("/splash");
    ui.unmount();
    jest.useRealTimers();
  });
});

describe("a new photo", () => {
  const pick = async (ui: ReturnType<typeof render>) => {
    jest.useFakeTimers();
    fireEvent.press(ui.getByText("Choose from library"));
    await act(async () => {
      await jest.advanceTimersByTimeAsync(500);
    });
    jest.useRealTimers();
  };
  const openSheet = async () => {
    const ui = render(<ProfileView userType="applicant" />);
    await act(async () => {
      fireEvent.press(ui.getByLabelText(/photo/i));
    });
    return ui;
  };

  it("isn't stored until it's uploaded", async () => {
    let finish: (v: unknown) => void = () => {};
    mockPhoto.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const ui = await openSheet();
    await pick(ui);
    expect(mockPhoto).toHaveBeenCalled();
    expect(store().data.personal.profileImage ?? "").not.toMatch(/^file/);
    await act(async () => {
      finish({ cdn_url: "https://cdn/me.jpg" });
    });
    await waitFor(() => expect(store().data.personal.profileImage).toBe("https://cdn/me.jpg"));
  });

  it("is saved even when the account id only arrives meanwhile", async () => {
    let finish: (v: unknown) => void = () => {};
    mockPhoto.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    useUserProfileStore.setState({ userId: null });
    const ui = await openSheet();
    await pick(ui);
    await act(async () => {
      useUserProfileStore.setState({ userId: "u1" });
      finish({ cdn_url: "https://cdn/me.jpg" });
    });
    await waitFor(() => expect(store().data.personal.profileImage).toBe("https://cdn/me.jpg"));
  });

  it("isn't given to whoever signs in next", async () => {
    let finish: (v: unknown) => void = () => {};
    mockPhoto.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const ui = await openSheet();
    await pick(ui);
    await act(async () => {
      await useAuthStore.getState().clearAuth();
      useAuthStore.setState({ isAuthenticated: true });
      useUserProfileStore.setState({ userId: "bob" });
      finish({ cdn_url: "https://cdn/me.jpg" });
    });
    expect(mockLocation).not.toHaveBeenCalled();
    expect(store().data.personal.profileImage ?? "").toBe("");
  });
});

it("asks a sponsor for their time at a new company", async () => {
  useAuthStore.setState({ role: "Sponsor", roles: ["Sponsor"] });
  const d = store().data;
  useUserProfileStore.setState({
    data: { ...d, professional: { ...d.professional, company: "Stripe", yearsAtCompany: "5+ years" } },
  });
  const ui = render(<ProfileView userType="sponsor" />);
  await openEditor(ui);
  const field = ui.getByDisplayValue("Stripe");
  fireEvent.changeText(field, "Figma");
  await act(async () => {
    fireEvent(field, "blur");
  });
  expect(store().data.professional).toMatchObject({ company: "Figma", yearsAtCompany: "" });
  expect(toast()).toMatch(/how long you've been there/);
});
