import { render, screen } from "@testing-library/react-native";
import React from "react";
import { getJobDetail } from "@/lib/api";
import { SrJobDetailModal } from "../SrJobDetailModal";

jest.mock("@react-native-async-storage/async-storage", () =>
  jest.requireActual("@react-native-async-storage/async-storage/jest/async-storage-mock"),
);
jest.mock("@/components/ui/icons", () => new Proxy({}, { get: () => () => null }));
jest.mock("expo-blur", () => ({ BlurView: jest.requireActual("react-native").View }));
jest.mock("@/components/ui/DismissibleSheet", () => {
  const { View, ScrollView } = jest.requireActual("react-native");
  return { DismissibleSheet: View, SheetScrollView: ScrollView };
});
jest.mock("@/lib/analytics/mixpanel", () => new Proxy({}, { get: () => () => {} }));

const mockSend = jest.fn();
jest.mock("@/lib/uploadRequest", () => ({
  ...jest.requireActual("@/lib/uploadRequest"),
  sendRequest: (...args: unknown[]) => mockSend(...args),
}));

// Exactly the keys GET /api/jobs/silver/<id>/ sends (server:
// queries/jobs.py get_ats_job_detail). Going through the real getJobDetail
// matters: these names differ from every other jobs endpoint, and a fixture
// written in the app's own names passes while the real sheet is blank.
const WIRE = {
  id: "j1",
  title: "Senior Designer",
  organization: "Acme",
  description_text: "Design the thing.",
  date_posted: "2026-12-01",
  locations_derived: "Austin, Texas, United States",
  employment_type: "FULL_TIME",
  salary_raw: "$150000 - $180000",
  remote_derived: false,
  url: "https://acme.example/jobs/1",
  ai_salary_minvalue: 150000,
  ai_salary_maxvalue: 180000,
  ai_salary_currency: "USD",
  ai_experience_level: "2-5",
  ai_work_arrangement: "On-site",
  ai_key_skills: '["Figma", "Prototyping"]',
  ai_job_highlights: null,
  ai_job_summary: null,
  organization_logo: null,
};

async function show(over: Partial<Record<keyof typeof WIRE, unknown>> = {}) {
  const body = { ...WIRE, ...over };
  mockSend.mockResolvedValue({
    ok: true,
    status: 200,
    text: async () => JSON.stringify(body),
    json: async () => body,
  });
  const detail = await getJobDetail("j1");
  return render(
    <SrJobDetailModal
      visible
      loading={false}
      error={null}
      detail={detail}
      onBack={() => {}}
    />,
  );
}

describe("SrJobDetailModal, from the server's real response", () => {
  it("shows the whole role, not just a title", async () => {
    await show();
    for (const text of ["Senior Designer", "Design the thing.", "Figma", "Prototyping", "Full-time", "Mid-Level (2–5 yrs)", "$150k–$180k"]) {
      expect(screen.getAllByText(text).length).toBeGreaterThan(0);
    }
    expect(screen.getAllByText(/Acme/).length).toBeGreaterThan(0);
    expect(screen.getByText(/Austin/)).toBeTruthy();
    expect(screen.queryByText("Open role")).toBeNull();
  });

  it.each(["FULL_TIME", "[FULL_TIME]", "['FULL_TIME']", "FULL_TIME, CONTRACTOR"])(
    "shows %s as Full-time",
    async (raw) => {
      await show({ employment_type: raw });
      expect(screen.getByText("Full-time")).toBeTruthy();
      expect(screen.queryByText(/FULL_TIME/)).toBeNull();
    },
  );

  it("leaves out facts the posting doesn't give", async () => {
    await show({ employment_type: null, ai_experience_level: null, ai_key_skills: null });
    expect(screen.queryByText("TYPE")).toBeNull();
    expect(screen.queryByText("LEVEL")).toBeNull();
    expect(screen.queryByText("Skills")).toBeNull();
  });
});
