/**
 * ProfilePreview — each side previews the other side's real card:
 *   1. applicant → the sponsor deck's hero card, with server-only facts
 *      (years, work style) from their own public profile
 *   2. sponsor → the applicant deck's role brief for one of their roles,
 *      with them as "your way in" and their answer as the quote
 *   3. a sponsor with no roles sees an example role, said plainly
 */

import { render, waitFor } from "@testing-library/react-native";
import React from "react";
import { ProfilePreview, type ProfilePreviewProps } from "../ProfilePreview";
import { useJobsStore } from "@/stores/useJobsStore";
import type { Job } from "@/types/jobs";

jest.mock("@/components/ui/icons", () => {
  const stub = () => null;
  return new Proxy({}, { get: () => stub });
});
jest.mock("expo-haptics", () => ({
  impactAsync: jest.fn(async () => {}),
  ImpactFeedbackStyle: { Light: "light", Medium: "medium" },
}));
const mockGetPublicProfile = jest.fn();
jest.mock("@/lib/api", () => ({
  getPublicProfile: (...a: unknown[]) => mockGetPublicProfile(...a),
}));

const BASE: ProfilePreviewProps = {
  userType: "applicant",
  userId: "u1",
  bleed: 28,
  name: "Amy Smith",
  photoUrl: "",
  location: "Austin, TX",
  bio: "Product designer who rebuilt a bank's onboarding flow. Now at Capital One.",
  prompts: [{ question: "A project I'm proud of", answer: "Cut onboarding to four minutes." }],
  skills: ["Figma", "Research"],
  desiredRole: "Design Lead",
  experiences: [],
  education: [],
  certifications: [],
  languages: [],
  achievements: "",
  jobTitle: "Design Manager",
  company: "Capital One",
};

const ROLE = {
  id: "j1",
  title: "Senior Product Designer",
  company: "Capital One",
  location: "McLean, VA",
  locations: [],
  type: "Full-time",
  salary: "$150K–$180K",
  salaryMin: null,
  salaryMax: null,
  salaryCurrency: null,
  postedAt: "",
  description: "Design the card experience.",
  summary: "Design the card experience.",
  skills: [],
  highlights: [],
  experienceLevel: "",
  workArrangement: "Hybrid",
  isRemote: false,
  url: "",
  applicants: 0,
  image: "",
  currentSponsors: [],
  benefits: [],
} as Job;

beforeEach(() => {
  mockGetPublicProfile.mockReset();
  useJobsStore.setState({ myJobs: [], activeSponsoredJobId: null });
});

describe("ProfilePreview", () => {
  it("applicant: renders the sponsor-side hero card with server facts", async () => {
    mockGetPublicProfile.mockResolvedValue({
      applicant_profile: { YEARS_EXPERIENCE: 6, WORK_PREFERENCES: "Hybrid, Full-time" },
    });
    const r = render(<ProfilePreview {...BASE} />);
    expect(r.getByText("LIVE · EXACTLY AS SPONSORS SEE YOU")).toBeTruthy();
    expect(r.getByText("Amy Smith")).toBeTruthy();
    expect(mockGetPublicProfile).toHaveBeenCalledWith("u1");
    // Serif lead from the bio (aboutLead), and the stat grid's server facts.
    await waitFor(() => expect(r.getByText("6 years")).toBeTruthy());
    expect(r.getByText("Product designer who rebuilt a bank's onboarding flow.")).toBeTruthy();
  });

  it("sponsor: renders their role's brief with them as the way in", async () => {
    mockGetPublicProfile.mockResolvedValue({
      sponsor_profile: { DURATION: "4 years", REFERRAL_ELIGIBLE: true, INSIGHTS: "[]" },
    });
    useJobsStore.setState({ myJobs: [ROLE], activeSponsoredJobId: "j1" });
    const r = render(<ProfilePreview {...BASE} userType="sponsor" />);
    expect(r.getByText("LIVE · HOW APPLICANTS SEE YOUR ROLES")).toBeTruthy();
    expect(r.getByText("Senior Product Designer")).toBeTruthy();
    await waitFor(() => expect(r.getByText("Amy can refer you")).toBeTruthy());
    expect(r.getByText("Design Manager · 4 years here")).toBeTruthy();
    expect(r.getByText("“Cut onboarding to four minutes.”")).toBeTruthy();
  });

  it("sponsor with no roles: an example role, labelled as one", () => {
    mockGetPublicProfile.mockReturnValue(new Promise(() => {}));
    const r = render(<ProfilePreview {...BASE} userType="sponsor" />);
    expect(r.getByText("Your role")).toBeTruthy();
    expect(r.getByText(/An example role/)).toBeTruthy();
  });
});
