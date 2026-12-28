/** The sponsor's check-in: an answer goes to the right person, never over a
 * newer stage, and the last step can always be left. */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, type RenderAPI } from "@testing-library/react-native";
import React from "react";

jest.mock("@react-native-async-storage/async-storage", () =>
  require("@react-native-async-storage/async-storage/jest/async-storage-mock"),
);
jest.mock("@/components/ui/icons", () => {
  const stub = () => null;
  return new Proxy({}, { get: () => stub });
});
jest.mock("@/lib/analytics/mixpanel", () => new Proxy({}, { get: () => jest.fn() }));
jest.mock("react-native-safe-area-context", () => jest.requireActual("react-native-safe-area-context/jest/mock").default);
jest.mock("@/lib/api", () => ({
  ...jest.requireActual("@/lib/api"),
  listReferrals: jest.fn(),
  submitSponsorBatchCheckIn: jest.fn(),
}));

import * as api from "@/lib/api";
import { ApiError } from "@/lib/apiError";
import { useToastStore } from "@/stores/useToastStore";
import { SponsorCheckInModal } from "../SponsorCheckInModal";

const referral = (id: string, name: string, over = {}) => ({
  REFERRAL_ID: id,
  APPLICANT_USER_ID: `user-${id}`,
  SPONSOR_USER_ID: "me",
  JOB_ID: "p1",
  STATUS: "REFERRED",
  CREATED_AT: "2026-01-01T00:00:00",
  APPLICANT_FIRST_NAME: name,
  JOB_TITLE: "Lead",
  JOB_COMPANY: "Acme",
  CHECKIN_STAGE: null,
  CHECKIN_UPDATED_AT: null,
  ...over,
});
const list = api.listReferrals as jest.Mock;
const send = api.submitSponsorBatchCheckIn as jest.Mock;
const onDismiss = jest.fn();

let client: QueryClient;
const sheet = (props = {}) => (
  <QueryClientProvider client={client}>
    <SponsorCheckInModal visible onDismiss={onDismiss} {...props} />
  </QueryClientProvider>
);
const press = async (ui: RenderAPI, label: string) =>
  act(async () => {
    fireEvent.press(ui.getByText(label));
  });

beforeEach(async () => {
  jest.clearAllMocks();
  await AsyncStorage.clear();
  send.mockReset().mockImplementation(async (u: unknown[]) => ({ checkin_ids: [], count: u.length, message: "" }));
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
});
afterEach(() => client.clear());

it("reopens on the card, not on Send, after a pass that was cut off", async () => {
  list.mockResolvedValue({ referrals: [referral("r1", "Ana")] });
  const ui = render(sheet());
  await ui.findByText("Ana");
  await press(ui, "Offer");
  await press(ui, "Save answer");
  ui.getByText("Send 1 update");
  ui.rerender(sheet({ visible: false }));
  ui.rerender(sheet());
  await ui.findByText("Save answer");
  await press(ui, "Save answer"); // the answer is still picked
  await press(ui, "Send 1 update");
  expect(send).toHaveBeenCalledWith([{ referral_id: "r1", stage: "Offer" }]);
});

it("forgets an unsent answer once the referral has moved on", async () => {
  list.mockResolvedValue({ referrals: [referral("r1", "Ana")] });
  const ui = render(sheet());
  await ui.findByText("Ana");
  await press(ui, "Recruiter Screen");
  await press(ui, "Save answer");
  ui.rerender(sheet({ visible: false }));
  const later = new Date(Date.now() + 60_000).toISOString();
  list.mockResolvedValue({
    referrals: [referral("r1", "Ana", { CHECKIN_STAGE: "Offer", CHECKIN_UPDATED_AT: later })],
  });
  ui.rerender(sheet());
  await ui.findByText("Skip");
  await press(ui, "Save answer"); // nothing picked, so nothing happens
  expect(ui.queryByText("Send 1 update")).toBeNull();
});

it("leaves out a referral withdrawn meanwhile and sends the rest", async () => {
  list.mockResolvedValue({ referrals: [referral("r1", "Ana"), referral("r2", "Ben")] });
  send.mockRejectedValueOnce(new ApiError("Referral r1 is withdrawn", 400));
  const ui = render(sheet());
  await ui.findByText("Ana");
  await press(ui, "Offer");
  await press(ui, "Save answer");
  await press(ui, "Final Round");
  await press(ui, "Save answer");
  await press(ui, "Send 2 updates");
  expect(send).toHaveBeenLastCalledWith([{ referral_id: "r2", stage: "Final Round" }]);
  expect(onDismiss).toHaveBeenCalledTimes(1);
});

it("can be left while sending keeps failing, and says so plainly", async () => {
  list.mockResolvedValue({ referrals: [referral("r1", "Ana")] });
  send.mockRejectedValue(new ApiError("API Error: 500", 500, true));
  const ui = render(sheet());
  await ui.findByText("Ana");
  await press(ui, "Offer");
  await press(ui, "Save answer");
  await press(ui, "Send 1 update");
  expect(onDismiss).not.toHaveBeenCalled();
  expect(useToastStore.getState().message).toMatch(/answers are kept/);
  await press(ui, "Not now");
  expect(onDismiss).toHaveBeenCalledTimes(1);
});

it("never carries a picked stage over to someone else", async () => {
  list.mockResolvedValue({
    referrals: [referral("r1", "Ana"), referral("r2", "Ben", { CREATED_AT: "2025-01-01T00:00:00" })],
  });
  const ui = render(sheet({ focusReferralId: "r1" }));
  await ui.findByText("Ana");
  await press(ui, "Offer");
  ui.rerender(sheet({ focusReferralId: null }));
  await ui.findByText("Ben");
  await press(ui, "Save answer");
  ui.getByText("Ben"); // still on Ben: nothing was picked for them
});
