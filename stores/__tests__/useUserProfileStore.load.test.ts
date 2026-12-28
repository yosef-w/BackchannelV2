/**
 * Nothing is sent from a profile that never loaded. Whole field groups go
 * out, so a bio typed on a blank Account tab used to erase the work
 * history, role and industry on the server. Only the network is mocked, and
 * the profiles have the server's own keys (services/profiles.get_profile).
 */
import AsyncStorage from "@react-native-async-storage/async-storage";

jest.mock("@react-native-async-storage/async-storage", () =>
  require("@react-native-async-storage/async-storage/jest/async-storage-mock"),
);
jest.mock("@/lib/sentry", () => ({ Sentry: { captureException: jest.fn() } }));
jest.mock("@/lib/switchSide", () => ({ useSideSwitchStore: { setState: jest.fn() } }));
jest.mock("@/constants/config", () => ({
  ...jest.requireActual("@/constants/config"),
  DUAL_SIDES_PREVIEW: false,
}));
const mockGet = jest.fn();
const mockPatch = jest.fn();
const mockUpdateUser = jest.fn();
jest.mock("@/lib/api", () => ({
  api: {
    get: (...a: unknown[]) => mockGet(...a),
    patch: (...a: unknown[]) => mockPatch(...a),
    post: jest.fn(),
  },
  updateUserProfile: (...a: unknown[]) => mockUpdateUser(...a),
}));

import { useAuthStore } from "../useAuthStore";
import { useOnboardingStore } from "../useOnboardingStore";
import { useUserProfileStore } from "../useUserProfileStore";

const store = () => useUserProfileStore.getState();
const body = (endpoint: string) =>
  mockPatch.mock.calls.filter((c) => c[0] === endpoint).at(-1)?.[1];
const APPLICANT = "/api/profile/applicant/update/";
const SPONSOR = "/api/profile/sponsor/update/";
const GENERAL = "/api/profile/update/";
const offline = Object.assign(new Error("You're offline."), { name: "NetworkError" });

const job = { title: "Nurse", company: "Mercy", dates: "June 2019 to Present", description: "Wards" };
const applicant = {
  USER_ID: "u1", EMAIL: "ana@x.com", ROLE_TYPE: "Applicant", IS_SPONSOR: false,
  FIRST_NAME: "Ana", LAST_NAME: "Lee", BIO: null, LOCATION: "Austin, TX",
  PORTFOLIO_URL: "https://ana.dev", PHOTO_URL: null,
  NOTIFICATION_PREFERENCES: { message: false, match: true },
  applicant_profile: {
    INDUSTRY: "Healthcare", CURRENT_ROLE: "Nurse", YEARS_EXPERIENCE: "6",
    SKILLS: ["Triage"], POSITIONS: ["Charge Nurse"], DESIRED_ROLES: null,
    WORK_PREFERENCES: ["Remote"], PROFESSIONAL_EXPERIENCES: [job],
    EDUCATION_ENTRIES: [{ degree: "BSN", school: "UT", year: "2012 - 2016" }],
    CERTIFICATIONS: ["RN"], LANGUAGES: ["Spanish (Fluent)"],
    INSIGHTS: [{ question: "Q1", answer: "A1" }], ACHIEVEMENTS: null,
  },
};
const sponsor = {
  USER_ID: "u2", EMAIL: "bo@x.com", ROLE_TYPE: "Sponsor", IS_SPONSOR: true,
  FIRST_NAME: "Bo", LAST_NAME: "Ray", BIO: "Hi", LOCATION: "Reno, NV",
  sponsor_profile: {
    COMPANY: "Stripe", JOB_TITLE: "Engineer", DURATION: "5+ years",
    WORK_EMAIL: "bo@stripe.com", WORK_EMAIL_VERIFIED: false,
    SKILLS: ["Go"], INSIGHTS: [{ question: "Q1", answer: "A1" }],
    COMPANIES_CAN_REFER_TO: null,
  },
};

beforeAll(() => jest.useFakeTimers());
afterAll(() => jest.useRealTimers());
beforeEach(async () => {
  jest.clearAllMocks();
  mockGet.mockReset().mockRejectedValue(offline);
  mockPatch.mockReset().mockResolvedValue({});
  mockUpdateUser.mockReset().mockResolvedValue({});
  await store().clearData();
  await AsyncStorage.clear();
  useAuthStore.setState({ role: "Applicant", roles: ["Applicant"], isAuthenticated: true });
  useOnboardingStore.getState().clearProfile();
});

describe("a profile that never loaded", () => {
  it("sends nothing, says why, and keeps the edit", async () => {
    await store().updateProfessional({ summary: "New bio" });
    await store().flushSyncNow();
    expect(mockPatch).not.toHaveBeenCalled();
    expect(store().syncError).toBe("offline");
    expect(store().loadError).toBe("offline");
    expect(store().dirtyFields.has("professional")).toBe(true);
    expect(store().data.professional.summary).toBe("New bio");
    expect(store().syncFailureCount).toBe(0);
  });

  it("lays every kind of applicant edit over the real profile once it loads", async () => {
    await store().seedSessionEmail("ana@x.com");
    await store().updateProfessional({ summary: "New bio" });
    await store().updateProfessionalExperiences([
      { id: "17", jobTitle: "Lead", company: "Acme", startDate: "2024", endDate: "", current: true, description: "" },
    ]);
    await store().updatePersonal({ profileImage: "https://cdn/p.jpg" });
    await store().updateSkills(["triage", "Python"]);
    await store().updateEducationEntries([
      { id: "18", degree: "MS", major: "", university: "MIT", graduationYear: "2020", gpa: "" },
    ]);
    await store().updateCertifications([{ name: "ACLS", organization: "AHA", year: "2020" }]);
    await store().updateLanguages([{ language: "French", proficiency: "Basic" }]);
    await store().updateInsights([{ question: "Q2", answer: "A2" }]);
    await store().updateWorkPreferences(["Hybrid"]);
    await store().updateDesiredRoles(["Director"]);
    await store().flushSyncNow();
    expect(mockPatch).not.toHaveBeenCalled();

    mockGet.mockResolvedValue(applicant);
    await store().flushSyncNow();

    const sent = body(APPLICANT);
    expect(sent.current_role).toBe("Nurse");
    expect(sent.industry).toBe("Healthcare");
    expect(sent.years_experience).toBe("6");
    expect(sent.professional_experiences.map((e: { company: string }) => e.company)).toEqual(["Mercy", "Acme"]);
    expect(sent.education_entries.map((e: { university: string }) => e.university)).toEqual(["UT", "MIT"]);
    expect(sent.skills).toEqual(["triage", "Python"]);
    expect(sent.certifications).toEqual(["RN", { name: "ACLS", organization: "AHA", year: "2020" }]);
    expect(sent.languages).toEqual(["Spanish (Fluent)", { language: "French", proficiency: "Basic" }]);
    expect(sent.insights.map((i: { question: string }) => i.question)).toEqual(["Q1", "Q2"]);
    expect(sent.work_preferences).toEqual(["Remote", "Hybrid"]);
    expect(sent.positions).toEqual(["Charge Nurse", "Director"]);
    expect(body(GENERAL)).toEqual({
      first_name: "Ana", last_name: "Lee", portfolio_url: "https://ana.dev",
      city: "Austin", state: "TX", bio: "New bio",
    });
    expect(store().data.personal).toMatchObject({
      fullName: "Ana Lee", email: "ana@x.com", profileImage: "https://cdn/p.jpg",
    });
    expect(store().dirtyFields.size).toBe(0);
    expect(store().loadError).toBeNull();
  });

  it("does the same for a sponsor", async () => {
    useAuthStore.setState({ role: "Sponsor", roles: ["Sponsor"] });
    await store().updateProfessional({ title: "Staff Engineer" });
    await store().updateSkills(["Rust"]);
    await store().flushSyncNow();
    expect(mockPatch).not.toHaveBeenCalled();
    mockGet.mockResolvedValue(sponsor);
    await store().flushSyncNow();
    expect(body(SPONSOR)).toEqual({
      company: "Stripe", job_title: "Staff Engineer", duration: "5+ years", skills: ["Go", "Rust"],
    });
    expect(body(GENERAL)).toEqual({ bio: "Hi" });
  });

  it("sends what was waiting when the load succeeds on its own", async () => {
    await store().updateProfessional({ summary: "New bio" });
    await store().flushSyncNow();
    mockGet.mockResolvedValue(applicant);
    await store().fetchFromBackend();
    await jest.advanceTimersByTimeAsync(2100);
    expect(body(GENERAL)).toEqual({ bio: "New bio" });
    expect(body(APPLICANT).professional_experiences).toHaveLength(1);
  });

  it("doesn't take an answer without the side's own row for a profile", async () => {
    mockGet.mockResolvedValue({ ...applicant, applicant_profile: undefined });
    await store().updateProfessional({ summary: "New bio" });
    await store().flushSyncNow();
    expect(mockPatch).not.toHaveBeenCalled();
    expect(store().loadError).toBe("failed");
  });

  it("doesn't replace notification choices it hasn't seen", async () => {
    await expect(store().updateNotificationPreferences({ referral: false })).rejects.toThrow();
    expect(mockUpdateUser).not.toHaveBeenCalled();
    mockGet.mockResolvedValue(applicant);
    await store().updateNotificationPreferences({ referral: false });
    expect(mockUpdateUser).toHaveBeenCalledWith({
      notification_preferences: { message: false, match: true, referral: false },
    });
  });
});

describe("across launches", () => {
  const relaunch = async () => {
    const saved = await AsyncStorage.multiGet(await AsyncStorage.getAllKeys());
    await store().clearData();
    await AsyncStorage.multiSet(saved as [string, string][]);
    await store().loadFromStorage();
  };

  it("sends an edit made offline to a profile that had loaded before, deletions too", async () => {
    mockGet.mockResolvedValue(applicant);
    await store().fetchFromBackend();
    mockGet.mockRejectedValue(offline);
    await store().updateProfessionalExperiences([]);
    await relaunch();
    expect(store().isLoaded).toBe(true);
    await store().flushSyncNow();
    expect(body(APPLICANT)).toMatchObject({ professional_experiences: [], industry: "Healthcare" });
  });

  it("still holds back an unseen profile's edit after a restart", async () => {
    await store().updateProfessional({ summary: "New bio" });
    await relaunch();
    expect(store().isLoaded).toBe(false);
    await store().flushSyncNow();
    expect(mockPatch).not.toHaveBeenCalled();
    mockGet.mockResolvedValue(applicant);
    await store().flushSyncNow();
    expect(body(APPLICANT).professional_experiences).toHaveLength(1);
    expect(body(GENERAL)).toEqual({ bio: "New bio" });
  });

  it("reads a profile saved by an older version, and honours what's removed from it", async () => {
    // Before March 2026: no sponsorCompanies, certifications, languages...
    await AsyncStorage.setItem("autofill_data", JSON.stringify({
      personal: { firstName: "Ana", lastName: "Lee", email: "ana@x.com" },
      professional: { title: "Nurse", summary: "Old" },
      skills: ["Triage", "Python"],
    }));
    await store().loadFromStorage();
    expect(store().data.personal.address.city).toBe("");
    expect(store().data.professional.experiences).toEqual([]);
    await store().updateSkills(["Python"]);
    mockGet.mockResolvedValue({
      ...applicant,
      applicant_profile: { ...applicant.applicant_profile, SKILLS: ["Triage", "Python"] },
    });
    await store().flushSyncNow();
    expect(store().loadError).toBeNull();
    expect(body(APPLICANT)).toEqual({ skills: ["Python"] });
    expect(store().data.sponsorCompanies).toEqual([]);
  });

  it("sends a list edited just before the update as it was left", async () => {
    await AsyncStorage.setItem("autofill_data", JSON.stringify({
      personal: { firstName: "Ana", lastName: "Lee", email: "ana@x.com" },
      skills: ["Nursing"],
      certifications: [{ name: "RN Certified", organization: "", year: "" }],
    }));
    await AsyncStorage.setItem("autofill_dirty_fields", JSON.stringify(["skills", "certifications"]));
    await store().loadFromStorage();
    mockGet.mockResolvedValue(applicant); // Triage and RN still there
    await store().flushSyncNow();
    expect(body(APPLICANT).skills).toEqual(["Nursing"]);
    expect(store().data.certifications.map((c) => c.name)).toEqual(["RN Certified"]);
  });
});

describe("rows from the résumé reader", () => {
  it("reads the dates as sponsors do", async () => {
    const dates = ["2019-01 - 2022-03", "June 2019 to Present", "2020 - Current"];
    mockGet.mockResolvedValue({
      ...applicant,
      applicant_profile: {
        ...applicant.applicant_profile,
        PROFESSIONAL_EXPERIENCES: dates.map((d) => ({ ...job, dates: d })),
      },
    });
    await store().fetchFromBackend();
    expect(store().data.professional.experiences.map((e) => [e.id, e.startDate, e.endDate, e.current])).toEqual([
      ["exp-0", "2019-01", "2022-03", false],
      ["exp-1", "June 2019", "", true],
      ["exp-2", "2020", "", true],
    ]);
    expect(store().data.professional.experiences[0]).not.toHaveProperty("dates");
    expect(store().data.education.entries[0]).toMatchObject({ university: "UT", graduationYear: "2016" });
  });
});

it("doesn't put back what was saved while an older answer was on its way", async () => {
  mockGet.mockResolvedValue({ ...applicant, BIO: "Old" });
  await store().fetchFromBackend();
  let answer!: (v: unknown) => void;
  mockGet.mockReturnValue(new Promise((r) => (answer = r)));
  const fetching = store().fetchFromBackend();
  for (let i = 0; i < 50; i++) await Promise.resolve();
  await store().updateProfessional({ summary: "New" });
  await store().flushSyncNow();
  answer({ ...applicant, BIO: "Old" });
  await fetching;
  expect(store().data.professional.summary).toBe("New");
});
