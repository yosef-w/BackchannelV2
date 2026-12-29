import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import React from "react";

jest.mock("@react-native-async-storage/async-storage", () =>
  require("@react-native-async-storage/async-storage/jest/async-storage-mock"),
);
jest.mock("@/components/ui/icons", () => {
  const stub = () => null;
  return new Proxy({}, { get: () => stub });
});
jest.mock("@/lib/analytics/mixpanel", () => new Proxy({}, { get: () => jest.fn() }));
jest.mock("@/lib/api");
jest.mock("../DismissibleSheet", () => {
  const { View } = jest.requireActual("react-native");
  return { DismissibleSheet: View, SheetScrollView: View };
});
jest.mock("../ReportUserSheet", () => {
  const { Text } = jest.requireActual("react-native");
  return {
    ReportUserSheet: ({ onSubmit }: any) => <Text onPress={() => onSubmit("spam", "")}>Submit report</Text>,
  };
});

import * as api from "@/lib/api";
import { PersonHero, PosterHero } from "@/components/matches/JobSheetKit";
import { ProfileDetailSheet } from "../ProfileDetailSheet";
import { ReportUserSheet } from "../ReportUserSheet";

let client: QueryClient;
beforeEach(() => {
  jest.clearAllMocks();
  client = new QueryClient();
});
afterEach(() => client.clear());

const show = (onDismiss = jest.fn()) =>
  render(
    <QueryClientProvider client={client}>
      <ProfileDetailSheet
        visible
        onDismiss={onDismiss}
        userId="u1"
        variant="applicant"
        initial={{ name: "Ana Quill", role: "Designer" }}
        primaryCta={{ label: "Connect", onPress: jest.fn() }}
      />
    </QueryClientProvider>,
  );

it("shows the job they hold now, and years counted from their jobs", async () => {
  (api.getPublicProfile as jest.Mock).mockResolvedValue({
    USER_ID: "u1",
    applicant_profile: {
      CURRENT_ROLE: null,
      YEARS_EXPERIENCE: 30,
      PROFESSIONAL_EXPERIENCES: JSON.stringify([
        { title: "Staff Engineer", company: "Acme", dates: "January 2020 - Present" },
      ]),
    },
  });
  const ui = show();
  await waitFor(() => ui.getByText(/Staff Engineer/));
  expect(ui.queryByText(/30 years/)).toBeNull();
  expect(ui.getByText(/\d years of experience/)).toBeTruthy();
});

it("a profile that didn't load says so, rather than looking empty", async () => {
  jest.spyOn(console, "warn").mockImplementation(() => {});
  (api.getPublicProfile as jest.Mock).mockRejectedValue(new Error("offline"));
  const ui = show();
  await waitFor(() => ui.getByText(/Couldn't load this profile/));
});

it("reporting someone refreshes the lists and conversations they were in", async () => {
  (api.getPublicProfile as jest.Mock).mockResolvedValue({ USER_ID: "u1" });
  (api.reportUser as jest.Mock).mockResolvedValue(true);
  client.setQueryData(["matchesScreen", "matches", "sponsor"], []);
  client.setQueryData(["conversations", "list", "me"], []);
  const onDismiss = jest.fn();
  const ui = show(onDismiss);
  await act(async () => {});
  await act(async () => {
    ui.UNSAFE_getByType(ReportUserSheet).props.onSubmit("spam", "");
  });
  expect(onDismiss).toHaveBeenCalled();
  expect(client.getQueryState(["matchesScreen", "matches", "sponsor"])?.isInvalidated).toBe(true);
  expect(client.getQueryState(["conversations", "list", "me"])?.isInvalidated).toBe(true);
});

it("a place is said once", () => {
  const line = (location: string) => {
    const ui = render(<PosterHero title="Lead" location={location} remote />);
    return !!ui.queryByText(/Remote-friendly/);
  };
  expect(line("Remote")).toBe(false);
  expect(line("Hybrid, Reno")).toBe(false);
  expect(line("Reno")).toBe(true);
});

it("a person's photo that won't load becomes their initial", () => {
  const ui = render(<PersonHero name="Ana Quill" image="https://x.test/gone.jpg" />);
  fireEvent(ui.getByTestId("person-photo"), "error");
  expect(ui.queryByTestId("person-photo")).toBeNull();
  expect(ui.getByText("A")).toBeTruthy();
});
