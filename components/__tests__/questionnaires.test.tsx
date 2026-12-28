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
  // Not needed to pick a photo, and saying no must not block it.
  requestMediaLibraryPermissionsAsync: jest.fn(async () => ({ granted: false })),
  launchImageLibraryAsync: jest.fn(async () => ({ canceled: false, assets: [{ uri: "file://me.jpg" }] })),
}));
jest.mock("expo-document-picker", () => ({
  getDocumentAsync: async () => ({
    canceled: false,
    assets: [{ uri: "file://cv.pdf", name: "cv.pdf", mimeType: "application/pdf", size: 10 }],
  }),
}));
jest.mock("@/components/cinema/BroadcastMoment", () => ({ BroadcastMoment: () => null }));
jest.mock("@/components/cinema/ResumeReadingFilm", () => ({ 
  ResumeReadingFilm: ({ resolved, onComplete }: { resolved: boolean; onComplete: () => void }) => {
    const { useEffect } = jest.requireActual("react");
    useEffect(() => {
      if (resolved) onComplete();
    }, [resolved, onComplete]);
    return null;
  },
}));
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
  uploadAndParseResume: jest.fn(async () => ({ extracted_text: "text", message: "" })),
  classifyResume: jest.fn(async () => ({ applicant_fields_updated: ["skills"], user_fields_updated: ["first_name"] })),
  sponsorJob: jest.fn(),
  updateApplicantProfile: jest.fn(),
  updateGeneralProfile: jest.fn(),
  uploadProfileImage: jest.fn(),
}));
jest.mock("@/lib/auth-api", () => ({
  authApi: {
    createProfile: jest.fn(),
    completeSsoOnboardingIdempotent: jest.fn(),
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
import { useUserProfileStore } from "@/stores/useUserProfileStore";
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
// A full page, as /api/jobs/browse/ sends it: matched loosely by name.
const PAGE = Array.from({ length: 10 }, (_, i) => ({
  JOB_ID: String(i),
  TITLE: i ? `Data Lead ${i}` : "Lookalike",
  ORGANIZATION: i ? "Stripe" : "Stripes Hospitality",
}));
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
  m(api.browseJobs).mockResolvedValue({ jobs: PAGE, total_count: PAGE.length });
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
    await tap(ui, "Complete profile");

    // Location went out before the photo; nothing was declared finished.
    expect(m(api.updateGeneralProfile).mock.calls[0][0]).toEqual({ location: "Reno, NV" });
    expect(useToastStore.getState().message).toMatch(/haven't saved yet/);
    ui.getByText("Where are you based?");
    expect(await AsyncStorage.getItem("onboarding_draft_applicant_v1")).toMatch("Product Lead");

    await tap(ui, "Complete profile");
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

describe("applicant, details", () => {
  it("asks for what the résumé left out, and keeps the name typed", async () => {
    m(authApi.getProfile).mockResolvedValue({
      USER_ID: "u", EMAIL: "ana@x.com", FIRST_NAME: "Ana", LAST_NAME: "Lee",
      applicant_profile: { SKILLS: ["SQL"], INDUSTRY: "Technology", CURRENT_ROLE: null },
    });
    const ui = mount(<ApplicantQuestionnaire {...props()} />);
    await tap(ui, "Tap to upload your résumé");
    await tap(ui, "Continue");
    await waitFor(() => ui.getByText("What role are you currently in?"));
    expect(m(api.updateGeneralProfile).mock.calls[0][0]).toEqual({ first_name: "Ana" });
    fireEvent.changeText(ui.getByPlaceholderText("e.g., Software Engineer"), "Engineer");
    // Return moves on, and the skills it did fill aren't asked again.
    await act(async () => {
      fireEvent(ui.getByPlaceholderText("e.g., Software Engineer"), "submitEditing");
    });
    fireEvent.changeText(ui.getByPlaceholderText("e.g., Senior Product Lead"), "Lead");
    await tap(ui, "Continue");
    ui.getByText("Add personality to your profile");
    ui.unmount();
  });

  it("explains an empty skill search and a sixth pick", async () => {
    const ui = mount(<ApplicantQuestionnaire {...props()} />);
    await tap(ui, "Skip for now");
    await waitFor(() => ui.getByText("What industry are you targeting?"));
    await tap(ui, "Technology");
    await tap(ui, "Continue");
    fireEvent.changeText(ui.getByPlaceholderText("e.g., Software Engineer"), "Engineer");
    await tap(ui, "Continue");
    fireEvent.changeText(ui.getByPlaceholderText("e.g., Senior Product Lead"), "Lead");
    await tap(ui, "Continue");
    ui.getByText("Pick at least one to continue");
    ui.getAllByRole("checkbox").slice(0, 6).forEach((box) => fireEvent.press(box));
    ui.getByText("5 of 5 selected");
    expect(useToastStore.getState().message).toMatch(/You can pick 5/);
    fireEvent.changeText(ui.getByPlaceholderText("Search skills..."), "zzzz");
    ui.getByText(/No skills match/);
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

    await tap(ui, "Complete profile");
    await waitFor(() => ui.getByText("We found 9+ open roles at Stripe"));
    ui.getByText("Data Lead 1");
    expect(ui.queryByText("Lookalike")).toBeNull();
    ui.getByText(/see the rest in My Roles/);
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

describe("Apple/Google sign-up without a full name", () => {
  const session = (given: string | null, family: string | null) => {
    useAuthStore.setState({ isAuthenticated: true, accessToken: "a", refreshToken: "r" });
    const sign = { firstName: given ?? "", lastName: family ?? "", email: "maya@x.com", password: undefined };
    const store = useOnboardingStore.getState();
    store.updateApplicantData(sign);
    store.updateSponsorData(sign);
    store.setSsoSession({ provider: "google", userId: "u", email: "maya@x.com", givenName: given, familyName: family });
  };
  const complete = m(authApi.completeSsoOnboardingIdempotent);
  beforeEach(async () => {
    await useUserProfileStore.getState().clearData();
    complete.mockImplementation(async (d: { role: string }) => ({ role: d.role, user_id: "u" }));
  });

  it("applicant: can't pass the first step until the missing last name is in", async () => {
    session("Maya", null);
    const ui = mount(<ApplicantQuestionnaire {...props()} />);
    await act(async () => {});
    expect(ui.queryByLabelText("First name")).toBeNull();
    await tap(ui, "Skip for now");
    fireEvent.changeText(ui.getByLabelText("Last name"), "   ");
    await tap(ui, "Skip for now");
    expect(complete).not.toHaveBeenCalled();

    fireEvent.changeText(ui.getByLabelText("Last name"), "Ortiz ");
    await tap(ui, "Skip for now");
    await waitFor(() => ui.getByText("What industry are you targeting?"));
    expect(complete.mock.calls[0][0]).toMatchObject({ first_name: "Maya", last_name: "Ortiz" });
    expect(useUserProfileStore.getState().data.personal).toMatchObject({ firstName: "Maya", lastName: "Ortiz" });
    expect(api.updateGeneralProfile).not.toHaveBeenCalled();

    // An industry has to be picked too.
    await tap(ui, "Continue");
    ui.getByText("What industry are you targeting?");

    // Coming back to correct it saves the correction.
    await act(async () => {
      fireEvent.press(ui.getByLabelText("Back"));
    });
    fireEvent.changeText(ui.getByLabelText("Last name"), "Ortega");
    await tap(ui, "Skip for now");
    await waitFor(() => ui.getByText("What industry are you targeting?"));
    expect(m(api.updateGeneralProfile).mock.calls[0][0]).toEqual({ first_name: "Maya", last_name: "Ortega" });
    ui.unmount();
  });

  it("applicant: a sign-up picked up again after a restart saves the name before going on", async () => {
    useAuthStore.setState({ isAuthenticated: true, accessToken: "a", refreshToken: "r", role: "Applicant" });
    useOnboardingStore.getState().clearProfile();
    m(api.updateGeneralProfile).mockRejectedValueOnce(new Error("nope"));
    const ui = mount(<ApplicantQuestionnaire {...props()} />);
    await act(async () => {});
    fireEvent.changeText(ui.getByLabelText("First name"), "Maya");
    fireEvent.changeText(ui.getByLabelText("Last name"), "Ortiz");
    await tap(ui, "Skip for now");
    ui.getByLabelText("Last name"); // didn't save, so still here
    await tap(ui, "Skip for now");
    await waitFor(() => ui.getByText("What industry are you targeting?"));
    expect(m(api.updateGeneralProfile).mock.calls[1][0]).toEqual({ first_name: "Maya", last_name: "Ortiz" });
    expect(complete).not.toHaveBeenCalled();
    ui.unmount();
  });

  it("sponsor: asks for both names with the company, and an old draft can't jump past them", async () => {
    session(null, null);
    await AsyncStorage.setItem(
      "onboarding_draft_sponsor_v1",
      JSON.stringify({ email: "maya@x.com", savedAt: Date.now(), data: { answers: { 0: "Stripe" }, currentQuestion: 6 } }),
    );
    const ui = mount(<SponsorQuestionnaire {...props()} />);
    await act(async () => {});
    ui.getByText("What's your name?");
    fireEvent.changeText(ui.getByLabelText("First name"), "Maya");
    await tap(ui, "Continue");
    ui.getByText("Which company do you currently work at?");
    fireEvent.changeText(ui.getByLabelText("Last name"), "Ortiz");
    await tap(ui, "Continue");
    ui.getByText("What is your current job title?");
    ui.unmount();

    // Quit and reopened: the typed name comes back with the rest.
    session(null, null);
    const again = mount(<SponsorQuestionnaire {...props()} />);
    await waitFor(() => again.getByText("What is your current job title?"));
    again.unmount();
  });

  it("asks nothing when the sign-in or the account already has both", async () => {
    session("Maya", "Ortiz");
    const a = mount(<SponsorQuestionnaire {...props()} />);
    await act(async () => {});
    expect(a.queryByLabelText("First name")).toBeNull();
    expect(a.queryByLabelText("Last name")).toBeNull();
    a.unmount();

    // Apple's second sign-in sends no name, but the account kept the first.
    session(null, null);
    const { data } = useUserProfileStore.getState();
    useUserProfileStore.setState({
      data: { ...data, personal: { ...data.personal, firstName: "Maya", lastName: "Ortiz" } },
    });
    const b = mount(<ApplicantQuestionnaire {...props()} />);
    await act(async () => {});
    expect(b.queryByLabelText("Last name")).toBeNull();
    await tap(b, "Skip for now");
    await waitFor(() => b.getByText("What industry are you targeting?"));
    b.unmount();
  });
});
