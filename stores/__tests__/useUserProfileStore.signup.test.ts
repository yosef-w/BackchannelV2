/** The profile store around sign-up, roles and overlapping saves. */
import AsyncStorage from "@react-native-async-storage/async-storage";

jest.mock("@react-native-async-storage/async-storage", () =>
  require("@react-native-async-storage/async-storage/jest/async-storage-mock"),
);
jest.mock("@/lib/sentry", () => ({ Sentry: { captureException: jest.fn() } }));
jest.mock("@/lib/switchSide", () => ({ useSideSwitchStore: { setState: jest.fn() } }));
jest.mock("@/constants/config", () => ({
  ...jest.requireActual("@/constants/config"),
  DUAL_SIDES_PREVIEW: false, // as in a release build
}));
jest.mock("@/lib/auth-api", () => ({
  authApi: { updateProfile: jest.fn(), getProfile: jest.fn() },
}));

import { authApi } from "@/lib/auth-api";
import { useAuthStore } from "../useAuthStore";
import { useOnboardingStore } from "../useOnboardingStore";
import { useUserProfileStore } from "../useUserProfileStore";

const update = authApi.updateProfile as jest.Mock;
const get = authApi.getProfile as jest.Mock;
const store = () => useUserProfileStore.getState();
const auth = () => useAuthStore.getState();
/** A promise resolved (or rejected) by hand. */
const held = () => {
  let resolve!: (v?: unknown) => void;
  let reject!: (e: Error) => void;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};
const until = async (fn: jest.Mock, calls: number) => {
  for (let i = 0; i < 200 && fn.mock.calls.length < calls; i++) await Promise.resolve();
  expect(fn).toHaveBeenCalledTimes(calls);
};

beforeAll(() => jest.useFakeTimers());
afterAll(() => jest.useRealTimers());
beforeEach(async () => {
  jest.clearAllMocks();
  update.mockReset().mockResolvedValue(undefined);
  get.mockReset();
  await store().clearData();
  await AsyncStorage.clear();
  useAuthStore.setState({ role: null, roles: [], isAuthenticated: true });
  useOnboardingStore.getState().clearProfile();
});

describe("sign-up", () => {
  it("keeps the sponsor's job title from the questionnaire", async () => {
    await store().loadFromProfile({
      profileData: { company: "Stripe", jobTitle: "Staff Engineer" },
    });
    expect(store().data.professional.title).toBe("Staff Engineer");
  });

  it("doesn't call an account without a role an applicant", async () => {
    useOnboardingStore.getState().setUserType("sponsor");
    get.mockResolvedValue({ USER_ID: "u", IS_SPONSOR: false, ROLE_TYPE: null });
    await store().fetchFromBackend();
    expect(auth().role).toBeNull();
    expect(auth().roles).toEqual([]);
    expect(useOnboardingStore.getState().userType).toBe("sponsor");
    expect(store().userId).toBe("u");
  });

  it("drops a role that was only guessed", async () => {
    useAuthStore.setState({ role: "Applicant", roles: ["Applicant"] });
    get.mockResolvedValue({ USER_ID: "u", IS_SPONSOR: false, ROLE_TYPE: null });
    await store().fetchFromBackend();
    expect(auth().role).toBeNull();
  });

  it("keeps a role attached while the fetch was out", async () => {
    const res = held();
    get.mockReturnValue(res.promise);
    const fetching = store().fetchFromBackend();
    await until(get, 1);
    await auth().setRole("Sponsor");
    res.resolve({ USER_ID: "u", IS_SPONSOR: false, ROLE_TYPE: null });
    await fetching;
    expect(auth().role).toBe("Sponsor");
  });

  it("removes the second side earlier versions stored, still restores a missing role", async () => {
    useAuthStore.setState({ role: "Sponsor", roles: ["Sponsor", "Applicant"] });
    get.mockResolvedValue({ USER_ID: "u", IS_SPONSOR: true, ROLE_TYPE: "Sponsor" });
    await store().fetchFromBackend();
    expect(auth().roles).toEqual(["Sponsor"]);
    useAuthStore.setState({ role: null, roles: [] });
    await store().fetchFromBackend();
    expect(auth().role).toBe("Sponsor");
  });

  it("reads the sign-up position when no desired roles are set", async () => {
    get.mockResolvedValue({
      ROLE_TYPE: "Applicant",
      applicant_profile: { POSITIONS: '["Product Lead"]', DESIRED_ROLES: null },
    });
    await store().fetchFromBackend();
    expect(store().data.desiredRoles).toEqual(["Product Lead"]);
  });
});

describe("overlapping saves", () => {
  beforeEach(() => useUserProfileStore.setState({ isLoaded: true }));
  const entry = (jobTitle: string) => ({
    id: "1", jobTitle, company: "", startDate: "", endDate: "", current: false, description: "",
  });

  it("keeps an experience edited during a save dirty, and sends it next", async () => {
    await store().updateProfessionalExperiences([entry("A")]);
    const res = held();
    update.mockReturnValueOnce(res.promise);
    const saving = store().syncToBackend();
    await until(update, 1);
    await store().updateProfessionalExperiences([entry("AB")]);
    res.resolve();
    await saving;
    expect(store().dirtyFields.has("professional")).toBe(true);
    await jest.advanceTimersByTimeAsync(2100);
    expect(update).toHaveBeenCalledTimes(2);
    expect(update.mock.calls[1][0].professional.experiences[0].jobTitle).toBe("AB");
  });

  it("doesn't write into the empty defaults", async () => {
    await store().updateProfessionalExperiences([entry("A")]);
    await store().updateEducationEntries([
      { id: "1", degree: "BA", major: "", university: "", graduationYear: "", gpa: "" },
    ]);
    await store().clearData();
    expect(store().data.professional.experiences).toEqual([]);
    expect(store().data.education.entries).toEqual([]);
  });

  it("retries an edit whose own save fell inside another one", async () => {
    await store().updateSkills(["Go"]);
    const res = held();
    update.mockReturnValueOnce(res.promise);
    const saving = store().syncToBackend();
    await until(update, 1);
    await store().updateSkills(["Go", "Rust"]);
    await jest.advanceTimersByTimeAsync(2100); // its debounce, swallowed
    expect(update).toHaveBeenCalledTimes(1);
    res.resolve();
    await saving;
    await jest.advanceTimersByTimeAsync(2100);
    expect(update.mock.calls[1][0].skills).toEqual(["Go", "Rust"]);
    expect(store().dirtyFields.size).toBe(0);
  });

  it("flushSyncNow waits for the running save and reports the outcome", async () => {
    await store().updateSkills(["Go"]);
    const res = held();
    update.mockReturnValueOnce(res.promise).mockRejectedValueOnce(new Error("bad payload"));
    store().syncToBackend();
    await until(update, 1);
    await store().updateSkills(["Go", "Rust"]);
    const flushed = store().flushSyncNow();
    res.resolve();
    await flushed;
    expect(update).toHaveBeenCalledTimes(2);
    expect(store().syncError).toBe("bad payload");
  });

  it("counts a dropped connection as offline, however it's worded", async () => {
    await store().updateSkills(["Go"]);
    update.mockRejectedValueOnce(new TypeError("Network request failed"));
    await store().syncToBackend();
    expect(store().syncError).toBe("offline");
    expect(store().syncFailureCount).toBe(0);
  });

  it("drops a fetch that belongs to a session that ended", async () => {
    const res = held();
    get.mockReturnValue(res.promise);
    const fetching = store().fetchFromBackend();
    await until(get, 1);
    await store().clearData();
    res.resolve({ USER_ID: "alice", FIRST_NAME: "Alice", ROLE_TYPE: "Applicant" });
    await fetching;
    expect(store().data.personal.firstName).toBe("");
    expect(store().userId).toBeNull();
  });
});
