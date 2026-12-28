/** What the app sends at registration and on profile edits. */
jest.mock("@react-native-async-storage/async-storage", () =>
  require("@react-native-async-storage/async-storage/jest/async-storage-mock"),
);
jest.mock("@/lib/sentry", () => ({ Sentry: { captureException: jest.fn() } }));
jest.mock("../api", () => ({ api: { post: jest.fn(), patch: jest.fn() } }));

import { api } from "../api";
import { authApi, usernameForEmail } from "../auth-api";
import { useAuthStore } from "@/stores/useAuthStore";
import { useOnboardingStore } from "@/stores/useOnboardingStore";
import {
  useUserProfileStore,
  type AutofillData,
  type SyncableField,
} from "@/stores/useUserProfileStore";

const patch = api.patch as jest.Mock;
const post = api.post as jest.Mock;

const data = (over: {
  professional?: Partial<AutofillData["professional"]>;
  skills?: string[];
  desiredRoles?: string[];
}): AutofillData => {
  const base = useUserProfileStore.getState().data;
  return {
    ...base,
    ...over,
    professional: { ...base.professional, ...over.professional },
  };
};
const send = async (d: AutofillData, ...fields: SyncableField[]) => {
  await authApi.updateProfile(d, new Set(fields));
  return Object.fromEntries(patch.mock.calls) as Record<string, object>;
};

beforeEach(() => {
  jest.clearAllMocks();
  patch.mockResolvedValue({});
  post.mockResolvedValue({});
  useOnboardingStore.getState().clearProfile();
});

describe("usernameForEmail", () => {
  it("differs for people sharing the part before the @", () => {
    const a = usernameForEmail("jane.doe@gmail.com");
    const b = usernameForEmail("jane.doe@yahoo.com");
    expect(a).toMatch(/^jane\.doe_[a-z0-9]{8}$/);
    expect(a).not.toBe(b);
  });

  it("keeps only plain characters and a sane length", () => {
    expect(usernameForEmail("josé+jobs@x.com")).toMatch(/^josjobs_[a-z0-9]{8}$/);
    expect(usernameForEmail("+@x.com")).toMatch(/^user_/);
    expect(usernameForEmail("a".repeat(90) + "@x.com").length).toBe(39);
  });

  it("is what registration sends", async () => {
    await authApi.createProfile({
      userType: "applicant",
      firstName: "Jane",
      lastName: "Doe",
      email: "jane.doe@gmail.com",
      password: "x",
      profileData: {},
    });
    expect(post.mock.calls[0][1].username).toMatch(/^jane\.doe_/);
  });
});

describe("updateProfile", () => {
  it("sends a sponsor's edits to the sponsor endpoint before any userType is known", async () => {
    useAuthStore.setState({ role: "Sponsor", roles: ["Sponsor"] });
    const calls = await send(
      data({ skills: ["Go"], professional: { title: "Engineer", company: "Stripe" } }),
      "professional",
      "skills",
    );
    expect(calls["/api/profile/applicant/update/"]).toBeUndefined();
    expect(calls["/api/profile/sponsor/update/"]).toEqual({
      company: "Stripe",
      job_title: "Engineer",
      duration: "",
      skills: ["Go"],
    });
  });

  it("clears the time at a company when the company changes", async () => {
    useAuthStore.setState({ role: "Sponsor", roles: ["Sponsor"] });
    let calls = await send(
      data({ professional: { company: "Stripe", yearsAtCompany: "" } }),
      "professional",
    );
    expect(calls["/api/profile/sponsor/update/"]).toEqual({ company: "Stripe", duration: "" });
    patch.mockClear();
    calls = await send(
      data({ professional: { company: "Stripe", yearsAtCompany: "1-3 years" } }),
      "professional",
    );
    expect(calls["/api/profile/sponsor/update/"]).toEqual({
      company: "Stripe",
      duration: "1-3 years",
    });
  });

  it("never blanks a sponsor's job title or company", async () => {
    useAuthStore.setState({ role: "Sponsor", roles: ["Sponsor"] });
    const calls = await send(data({ professional: { summary: "Hi." } }), "professional");
    expect(calls["/api/profile/sponsor/update/"]).toBeUndefined();
    expect(calls["/api/profile/update/"]).toEqual({ bio: "Hi." });
  });

  it("leaves the position alone on other edits, and sends both when it changes", async () => {
    useAuthStore.setState({ role: "Applicant", roles: ["Applicant"] });
    let calls = await send(data({}), "professional");
    expect(calls["/api/profile/applicant/update/"]).not.toHaveProperty("positions");
    patch.mockClear();
    calls = await send(data({ desiredRoles: ["PM"] }), "desiredRoles");
    expect(calls["/api/profile/applicant/update/"]).toEqual({
      desired_roles: ["PM"],
      positions: ["PM"],
    });
  });
});
