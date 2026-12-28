/** What a failed or slow referral list does to the check-in sheet, its icon
 * and its reminder: never "you have no referrals". */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, renderHook, waitFor } from "@testing-library/react-native";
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
jest.mock("react-native-safe-area-context", () => jest.requireActual("react-native-safe-area-context/jest/mock").default);
jest.mock("@/lib/checkInNudges", () => ({
  cancelCheckInNudges: jest.fn(),
  scheduleCheckInNudges: jest.fn(),
}));

import * as api from "@/lib/api";
import { cancelCheckInNudges, scheduleCheckInNudges } from "@/lib/checkInNudges";
import { matchesScreenKeys } from "../../matches/matchesQueries";
import { useCheckInReferrals } from "../../shell/useCheckInReferrals";
import { SponsorCheckInModal } from "../SponsorCheckInModal";

const REFERRAL = {
  REFERRAL_ID: "r1",
  APPLICANT_USER_ID: "a",
  SPONSOR_USER_ID: "me",
  JOB_ID: "p1",
  STATUS: "REFERRED",
  CREATED_AT: "2026-01-01T00:00:00",
  APPLICANT_FIRST_NAME: "Bo",
  JOB_TITLE: "Lead",
  JOB_COMPANY: "Acme",
  CHECKIN_STAGE: null,
  CHECKIN_UPDATED_AT: null,
};
const list = api.listReferrals as jest.Mock;

let client: QueryClient;
const wrapper = ({ children }: { children: React.ReactNode }) => (
  <QueryClientProvider client={client}>{children}</QueryClientProvider>
);
beforeEach(() => {
  jest.clearAllMocks();
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
});
afterEach(() => client.clear());

describe("the icon and the reminder", () => {
  const hook = () => renderHook(() => useCheckInReferrals("sponsor", true), { wrapper });

  it("a failed load doesn't cancel the reminder", async () => {
    list.mockRejectedValue(new Error("offline"));
    hook();
    await waitFor(() =>
      expect(client.getQueryState(matchesScreenKeys.referrals("sponsor"))?.status).toBe("error"),
    );
    expect(cancelCheckInNudges).not.toHaveBeenCalled();
  });

  it("really having none does", async () => {
    list.mockResolvedValue({ referrals: [] });
    hook();
    await waitFor(() => expect(cancelCheckInNudges).toHaveBeenCalledWith("sponsor"));
  });

  it("a failed refresh keeps the counts, and an update anywhere changes them", async () => {
    list.mockResolvedValue({ referrals: [REFERRAL] });
    const { result } = hook();
    await waitFor(() => expect(result.current.staleReferralCount).toBe(1));
    await waitFor(() => expect(scheduleCheckInNudges).toHaveBeenCalled());

    list.mockRejectedValue(new Error("offline"));
    await act(async () => {
      await client.refetchQueries({ queryKey: matchesScreenKeys.root });
    });
    expect(result.current.activeReferralCount).toBe(1);

    list.mockResolvedValue({ referrals: [{ ...REFERRAL, CHECKIN_STAGE: "Hired" }] });
    await act(async () => {
      await client.invalidateQueries({ queryKey: matchesScreenKeys.root });
    });
    await waitFor(() => expect(result.current.activeReferralCount).toBe(0));
    expect(result.current.referralCount).toBe(1);
  });
});

describe("the sheet", () => {
  const show = () => render(<SponsorCheckInModal visible onDismiss={jest.fn()} />, { wrapper });

  it("says it couldn't load, and Try again works", async () => {
    list.mockRejectedValue(new Error("offline"));
    const ui = show();
    await waitFor(() => ui.getByText("Couldn't load your referrals"));
    expect(ui.queryByText("No active referrals")).toBeNull();
    list.mockResolvedValue({ referrals: [REFERRAL] });
    await act(async () => {
      fireEvent.press(ui.getByText("Try again"));
    });
    await waitFor(() => ui.getByText("Bo"));
  });

  it("offline, it uses the list already on the phone", async () => {
    list.mockResolvedValue({ referrals: [REFERRAL] });
    const first = show();
    await waitFor(() => first.getByText("Bo"));
    first.unmount();
    list.mockRejectedValue(new Error("offline"));
    const ui = show();
    await waitFor(() => ui.getByText("Bo"));
  });

  it("the recap says nothing has been sent yet", async () => {
    list.mockResolvedValue({ referrals: [REFERRAL] });
    const ui = show();
    await waitFor(() => ui.getByText("Bo"));
    fireEvent.press(ui.getByText("No Longer Active"));
    await act(async () => {
      fireEvent.press(ui.getByText("Save answer"));
    });
    expect(ui.getByText("Ready to send")).toBeTruthy();
    expect(ui.getByText("Nothing is sent until you tap Send 1 update.")).toBeTruthy();
    expect(api.submitSponsorBatchCheckIn).not.toHaveBeenCalled();
  });
});
