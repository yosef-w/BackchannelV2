/** Both sign-up questionnaires, tapped through to the end. */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";

jest.mock("@react-native-async-storage/async-storage", () =>
  require("@react-native-async-storage/async-storage/jest/async-storage-mock"),
);
jest.mock("expo-secure-store", () => ({
  getItemAsync: jest.fn(async () => null),
  setItemAsync: jest.fn(async () => {}),
  deleteItemAsync: jest.fn(async () => {}),
}));
jest.mock("@/lib/sentry", () => ({ Sentry: { captureException: jest.fn() } }));
jest.mock("@/lib/analytics/mixpanel", () => new Proxy({}, { get: () => jest.fn() }));
jest.mock("@/components/ui/icons", () => new Proxy({}, { get: () => () => null }));
jest.mock("@/stores/useSubscriptionStore", () => ({
  useSubscriptionStore: (pick: (s: object) => unknown) => pick({ identifyUser: jest.fn() }),
}));
jest.mock("expo-blur", () => ({ BlurView: ({ children }: { children: React.ReactNode }) => children }));
jest.mock("expo-image-picker", () => ({
  requestMediaLibraryPermissionsAsync: jest.fn(async () => ({ granted: true })),
  launchImageLibraryAsync: jest.fn(async () => ({ canceled: false, assets: [{ uri: "file://me.jpg" }] })),
}));
jest.mock("expo-document-picker", () => ({}));
jest.mock("@/components/cinema/BroadcastMoment", () => ({ BroadcastMoment: () => null }));
jest.mock("@/components/cinema/ResumeReadingFilm", () => ({ ResumeReadingFilm: () => null }));
jest.mock("@/components/profile/PhotoFramingGuide", () => ({ PhotoFramingGuide: () => null }));
jest.mock("@/components/profile/PhotoSponsorPreview", () => ({ PhotoSponsorPreview: () => null }));
jest.mock("@/components/ui/PlacesAutocomplete", () => ({
  PlacesAutocomplete: ({ onChangeText }: { onChangeText: (t: string) => void }) => {
    const { TextInput } = jest.requireActual("react-native");
    return <TextInput placeholder="city" onChangeText={onChangeText} />;
  },
}));
jest.mock("@/constants/config", () => ({
  ...jest.requireActual("@/constants/config"),
  GOOGLE_PLACES_API_KEY: "k",
}));
jest.mock("@/components/ui/CompanyAutocomplete", () => ({
  CompanyAutocomplete: ({ onChangeText }: { onChangeText: (t: string) => void }) => {
    const { TextInput } = jest.requireActual("react-native");
    return <TextInput placeholder="company" onChangeText={onChangeText} />;
  },
}));
jest.mock("@/components/ui/PromptsIntake", () => ({
  PromptsIntake: ({ onChange }: { onChange: (v: object[]) => void }) => {
    const { Text } = jest.requireActual("react-native");
    const two = [{ question: "Q1", answer: "A1" }, { question: "Q2", answer: "A2" }];
    return <Text onPress={() => onChange(two)}>answer prompts</Text>;
  },
}));
jest.mock("@/lib/api", () => ({
  browseJobs: jest.fn(),
  sponsorJob: jest.fn(),
  updateApplicantProfile: jest.fn(),
  updateGeneralProfile: jest.fn(),
  uploadProfileImage: jest.fn(),
}));
jest.mock("@/lib/auth-api", () => ({
  authApi: {
    createProfile: jest.fn(),
    getProfile: jest.fn(),
    updateProfile: jest.fn(),
    sendWorkEmailVerification: jest.fn(),
  },
}));

import * as api from "@/lib/api";
import { authApi } from "@/lib/auth-api";
import { useAuthStore } from "@/stores/useAuthStore";
import { useOnboardingStore } from "@/stores/useOnboardingStore";
import { useToastStore } from "@/stores/useToastStore";
import { ApplicantQuestionnaire } from "../ApplicantQuestionnaire";
import { SponsorQuestionnaire } from "../SponsorQuestionnaire";

const m = (fn: unknown) => fn as jest.Mock;
const props = () => ({
  onBack: jest.fn(),
  onComplete: jest.fn(),
  onEmailAlreadyRegistered: jest.fn(),
  onPasswordRejected: jest.fn(),
});
const mount = (node: React.ReactElement) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { mutations: { gcTime: 0 } } })}>
      {node}
    </QueryClientProvider>,
  );
type UI = ReturnType<typeof mount>;
const tap = async (ui: UI, label: string) => {
  await act(async () => {
    fireEvent.press(ui.getByText(label));
  });
};
const person = { firstName: "Ana", lastName: "Lee", email: "ana@x.com", password: "Harbor-77-blue" };

// Fake throughout: the screens' animations and the store's 2s debounce would
// otherwise keep the process alive after the last test.
beforeAll(() => jest.useFakeTimers());
afterAll(() => jest.useRealTimers());
beforeEach(async () => {
  jest.clearAllMocks();
  await AsyncStorage.clear();
  useAuthStore.setState({ isAuthenticated: false, accessToken: null, role: null, roles: [] });
  useOnboardingStore.getState().clearProfile();
  useOnboardingStore.getState().updateApplicantData(person);
  useOnboardingStore.getState().updateSponsorData(person);
  useToastStore.getState().hideToast();
  m(authApi.createProfile).mockResolvedValue({ user_id: "u", access_token: "a", refresh_token: "r" });
  m(authApi.getProfile).mockRejectedValue(new Error("skip"));
  m(authApi.updateProfile).mockResolvedValue(undefined);
  m(authApi.sendWorkEmailVerification).mockResolvedValue({});
  m(api.updateApplicantProfile).mockResolvedValue({});
  m(api.updateGeneralProfile).mockResolvedValue({});
  m(api.uploadProfileImage).mockResolvedValue({ cdn_url: "https://cdn/me.jpg" });
  m(api.browseJobs).mockResolvedValue({ jobs: [{ JOB_ID: "1", TITLE: "Data Lead" }], total_count: 42 });
});

describe("applicant", () => {
  const toLastStep = async (ui: UI) => {
    await tap(ui, "Skip for now");
    await waitFor(() => ui.getByText("What industry are you targeting?"));
    await tap(ui, "Technology");
    await tap(ui, "Continue");
    fireEvent.changeText(ui.getByPlaceholderText("e.g., Software Engineer"), "Engineer");
    await tap(ui, "Continue");
    fireEvent.changeText(ui.getByPlaceholderText("e.g., Senior Product Lead"), "Product Lead");
    await tap(ui, "Continue");
    fireEvent.press(ui.getByText("Scrum"));
    await tap(ui, "Continue");
    await tap(ui, "answer prompts");
    await tap(ui, "Continue");
    await tap(ui, "Remote");
    await tap(ui, "Continue");
    await tap(ui, "Choose photo");
    await tap(ui, "Continue");
    fireEvent.changeText(ui.getByPlaceholderText("city"), "Reno, NV");
  };

  it("keeps the answers when the final save fails, and saves them on a retry", async () => {
    m(api.updateGeneralProfile).mockImplementation(async (p: { photo_url?: string }) => {
      if (p.photo_url && m(api.updateGeneralProfile).mock.calls.length < 3) {
        throw Object.assign(new Error("You're offline"), { name: "NetworkError" });
      }
    });
    const p = props();
    const ui = mount(<ApplicantQuestionnaire {...p} />);
    await toLastStep(ui);
    await tap(ui, "Complete Profile");

    // Location went out before the photo; nothing was declared finished.
    expect(m(api.updateGeneralProfile).mock.calls[0][0]).toEqual({ location: "Reno, NV" });
    expect(useToastStore.getState().message).toMatch(/haven't saved yet/);
    ui.getByText("Where are you based?");
    expect(await AsyncStorage.getItem("onboarding_draft_applicant_v1")).toMatch("Product Lead");

    await tap(ui, "Complete Profile");
    expect(m(api.uploadProfileImage)).toHaveBeenCalledTimes(1); // not uploaded twice
    await act(async () => {
      await jest.advanceTimersByTimeAsync(4000);
    });
    expect(p.onComplete).toHaveBeenCalledTimes(1);
    expect(m(api.updateApplicantProfile).mock.calls[1][0]).toMatchObject({
      positions: ["Product Lead"],
      work_preferences: ["Remote"],
      current_role: "Engineer",
    });
    ui.unmount();
  });

  it("goes back to the form when the server refuses the password", async () => {
    m(authApi.createProfile).mockRejectedValue(new Error("This password is too common."));
    const p = props();
    const ui = mount(<ApplicantQuestionnaire {...p} />);
    await tap(ui, "Skip for now");
    await waitFor(() => expect(p.onPasswordRejected).toHaveBeenCalled());
    ui.unmount();
  });
});

describe("sponsor", () => {
  it("saves the photo, bio and work email before offering roles", async () => {
    const p = props();
    const ui = mount(<SponsorQuestionnaire {...p} />);
    await waitFor(() => ui.getByPlaceholderText("company"));
    fireEvent.changeText(ui.getByPlaceholderText("company"), "Stripe");
    await tap(ui, "Continue");
    fireEvent.changeText(ui.getByPlaceholderText("e.g., Senior Software Engineer"), "Engineer");
    await tap(ui, "Continue");
    await tap(ui, "< 1 year");
    await tap(ui, "Continue");
    await tap(ui, "Yes, absolutely");
    await tap(ui, "Continue");
    await tap(ui, "Frequently");
    await tap(ui, "Continue");
    await tap(ui, "No");
    await tap(ui, "Continue");
    await tap(ui, "answer prompts");
    await tap(ui, "Continue");
    fireEvent.changeText(ui.getByPlaceholderText("name@company.com"), "ana@stripe.com ");
    await tap(ui, "Continue");
    await tap(ui, "Choose photo");
    await tap(ui, "Continue");
    ui.getByDisplayValue(/^Engineer at Stripe\. Less than a year/);

    // Changing an earlier answer updates a draft they haven't touched.
    for (let i = 0; i < 8; i++) {
      await act(async () => {
        fireEvent.press(ui.getByLabelText("Back"));
      });
    }
    fireEvent.changeText(ui.getByPlaceholderText("e.g., Senior Software Engineer"), "Staff Engineer");
    for (let i = 0; i < 8; i++) await tap(ui, "Continue");
    ui.getByDisplayValue(/^Staff Engineer at Stripe/);

    await tap(ui, "Complete Profile");
    await waitFor(() => ui.getByText("We found 42 open roles at Stripe"));
    expect(m(authApi.createProfile).mock.calls[0][0].profileData.workEmail).toBe("ana@stripe.com");
    expect(authApi.sendWorkEmailVerification).toHaveBeenCalledWith("ana@stripe.com");
    await waitFor(() =>
      expect(m(api.updateGeneralProfile).mock.calls.map((c) => c[0])).toEqual(
        expect.arrayContaining([
          { photo_url: "https://cdn/me.jpg" },
          { bio: expect.stringMatching(/^Staff Engineer at Stripe/) },
        ]),
      ),
    );
    ui.unmount();
  });
});
