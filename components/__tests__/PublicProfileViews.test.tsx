/** The full profile opened from a chat, with rows as the server sends them. */
import { render, waitFor } from "@testing-library/react-native";
import React from "react";

jest.mock("@/components/ui/icons", () => {
  const stub = () => null;
  return new Proxy({}, { get: () => stub });
});
const mockGet = jest.fn();
jest.mock("@/lib/api", () => ({ getPublicProfile: () => mockGet() }));

import { ApplicantPublicProfileView } from "../ApplicantPublicProfileView";
import { SponsorPublicProfileView } from "../SponsorPublicProfileView";

const base = {
  USER_ID: "a",
  FIRST_NAME: "Ana",
  LAST_NAME: "Lee",
  PHOTO_URL: null,
  LOCATION: "Austin, TX",
  CITY: null,
  STATE: null,
  COUNTRY: null,
  BIO: null,
};

it("applicant: sign-up city, current employer, résumé rows, no blank cards", async () => {
  mockGet.mockResolvedValue({
    ...base,
    applicant_profile: {
      CURRENT_ROLE: "Nurse",
      POSITIONS: ["Charge Nurse"],
      SKILLS: [],
      PROFESSIONAL_EXPERIENCES: [
        { title: "Aide", company: "OldCo", dates: "2019 - 2021", description: "" },
        { jobTitle: "", company: "", startDate: "", endDate: "", current: false, description: "" },
        { jobTitle: "Nurse", company: "NewCo", startDate: "2022", endDate: "", current: true, description: "" },
      ],
      EDUCATION_ENTRIES: [{ degree: "BSN", school: "UT Austin", year: "2015 - 2019" }],
      CERTIFICATIONS: ["ACLS", { name: "", organization: "", year: "" }],
      LANGUAGES: ["Spanish (Fluent)"],
      INSIGHTS: [],
    },
  });
  const ui = render(<ApplicantPublicProfileView userData={{ userId: "a" } as never} onClose={jest.fn()} />);
  await waitFor(() => expect(ui.getByText("Nurse @ NewCo")).toBeTruthy());
  for (const t of ["Austin, TX", "Aide", "2019 – 2021", "UT Austin", "Class of 2019", "ACLS", "Spanish", "Charge Nurse"]) {
    expect(ui.getByText(t)).toBeTruthy();
  }
  expect(ui.queryAllByText("")).toHaveLength(0);
});

it("sponsor: falls back to the one location field", async () => {
  mockGet.mockResolvedValue({
    ...base,
    sponsor_profile: { COMPANY: "Acme", JOB_TITLE: "", DURATION: "2 years", INSIGHTS: [] },
  });
  const ui = render(<SponsorPublicProfileView userData={{ userId: "a" } as never} onClose={jest.fn()} />);
  await waitFor(() => expect(ui.getByText("Austin, TX")).toBeTruthy());
  expect(ui.getByText("Acme · 2 years")).toBeTruthy();
});
