import React from "react";
import { Alert, Linking } from "react-native";
import { act, fireEvent, waitFor } from "@testing-library/react-native";
import { ApiError } from "@/lib/api";
import type { WebRequest } from "@/lib/sponsorLinks";
import { LINK } from "./fixtures";
import { renderWithQuery } from "./renderWithQuery";

jest.mock("@/components/ui/icons", () => {
  const stub = () => null;
  return new Proxy({}, { get: () => stub });
});
jest.mock("expo-haptics", () => ({
  notificationAsync: jest.fn(() => Promise.resolve()),
  NotificationFeedbackType: { Success: "success" },
}));
jest.mock("expo-router", () => ({
  router: { back: jest.fn(), replace: jest.fn(), canGoBack: () => true },
}));
jest.mock("react-native-safe-area-context", () => {
  const { View } = require("react-native");
  return { SafeAreaView: View };
});
jest.mock("@/lib/analytics/mixpanel", () => ({
  trackApiError: jest.fn(),
  trackWebRequestAccepted: jest.fn(),
  trackWebRequestDeclined: jest.fn(),
}));
jest.mock("@/stores/useUserProfileStore", () => ({
  useUserProfileStore: (sel: (s: unknown) => unknown) => sel({ userId: "u1" }),
}));
const mockOpen = jest.fn();
jest.mock("@/lib/openExternalUrl", () => ({ openExternalUrl: (u: string) => mockOpen(u) }));

const mockList = jest.fn();
const mockAccept = jest.fn();
const mockDecline = jest.fn();
jest.mock("@/lib/sponsorLinks", () => ({
  ...jest.requireActual("@/lib/sponsorLinks"),
  getWebRequests: () => mockList(),
  acceptWebRequest: (id: string) => mockAccept(id),
  declineWebRequest: (id: string) => mockDecline(id),
}));

import { trackWebRequestAccepted, trackWebRequestDeclined } from "@/lib/analytics/mixpanel";
import { useToastStore } from "@/stores/useToastStore";
import { WebRequestsScreen, firstNameOf } from "../WebRequestsScreen";

const MAYA: WebRequest = {
  request_id: "r1",
  name: "Maya Chen",
  job_id: "j1",
  job_title: "Senior Product Designer",
  note: "I've led design on two health apps.",
  linkedin_url: "https://www.linkedin.com/in/mayachen",
  resume_url: "https://files.example/r1.pdf?sig=abc",
  created_at: new Date().toISOString(),
};
const JO: WebRequest = { ...MAYA, request_id: "r2", name: "Jo", note: null, linkedin_url: null };

/** Alert stub that taps the button with this text. */
function tapInAlert(label: string) {
  return jest.spyOn(Alert, "alert").mockImplementation((_t, _m, buttons) => {
    buttons?.find((b) => b.text === label)?.onPress?.();
  });
}

beforeEach(() => {
  jest.clearAllMocks();
  mockList.mockResolvedValue({ requests: [MAYA, JO], total_count: 2 });
});

describe("WebRequestsScreen", () => {
  it("lists each request with role, note, LinkedIn and résumé", async () => {
    const { findByText, getByText, getAllByText, getByLabelText } = renderWithQuery(
      <WebRequestsScreen />,
    );
    expect(await findByText("Maya Chen")).toBeTruthy();
    expect(getAllByText(/For Senior Product Designer · Today/)).toHaveLength(2);
    expect(getByText("“I've led design on two health apps.”")).toBeTruthy();
    fireEvent.press(getByLabelText("Open Maya's LinkedIn"));
    expect(mockOpen).toHaveBeenCalledWith(MAYA.linkedin_url);
    await act(async () => {
      fireEvent.press(getByLabelText("Open Maya's résumé"));
    });
    expect(mockOpen).toHaveBeenCalledWith(MAYA.resume_url);
  });

  it("accept: confirms, sends, and moves the row to Accepted", async () => {
    const alert = tapInAlert("Accept");
    mockAccept.mockResolvedValue({ status: "accepted" });
    const { findByLabelText, queryByText, queryByLabelText, client } = renderWithQuery(
      <WebRequestsScreen />,
    );
    client.setQueryData(["sponsor-link", "me", "u1"], {
      eligible: true,
      reason: null,
      link: { ...LINK, web_requests_waiting: 2 },
    });
    await act(async () => {
      fireEvent.press(await findByLabelText("Accept Maya's request"));
    });
    expect(alert.mock.calls[0][0]).toBe("Accept Maya's request?");
    expect(mockAccept).toHaveBeenCalledWith("r1");
    await waitFor(() => expect(queryByText("Accepted — waiting for them to join")).toBeTruthy());
    // Still listed, now without its decision buttons.
    expect(queryByText("Maya Chen")).toBeTruthy();
    expect(queryByLabelText("Accept Maya's request")).toBeNull();
    expect(queryByLabelText("Decline Maya's request")).toBeNull();
    expect(queryByText(/Accepted today/)).toBeTruthy();
    // Jo is still pending.
    expect(queryByLabelText("Accept Jo's request")).toBeTruthy();
    expect(trackWebRequestAccepted).toHaveBeenCalled();
    expect(useToastStore.getState().message).toMatch(/We emailed Maya/);
    const me = client.getQueryData<{ link: typeof LINK }>(["sponsor-link", "me", "u1"]);
    expect(me?.link.web_requests_waiting).toBe(1);
    alert.mockRestore();
  });

  it("confirming Accept twice sends once and the row still moves to Accepted", async () => {
    // Two Alerts opened before the first re-render each hold their own
    // closure; only a synchronous guard stops the second send (whose 404
    // used to drop the just-accepted row).
    const pending: Array<() => void> = [];
    const alert = jest.spyOn(Alert, "alert").mockImplementation((_t, _m, buttons) => {
      const b = buttons?.find((x) => x.text === "Accept");
      if (b?.onPress) pending.push(b.onPress);
    });
    let resolve!: (v: { status: string }) => void;
    mockAccept.mockImplementationOnce(() => new Promise((r) => (resolve = r)));
    mockAccept.mockRejectedValue(new ApiError("Request not found", 404));
    const { findByLabelText, queryByText } = renderWithQuery(<WebRequestsScreen />);
    const btn = await findByLabelText("Accept Maya's request");
    fireEvent.press(btn);
    fireEvent.press(btn);
    await act(async () => {
      pending.forEach((tap) => tap());
    });
    await act(async () => {
      resolve({ status: "accepted" });
    });
    expect(mockAccept).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(queryByText("Accepted — waiting for them to join")).toBeTruthy());
    expect(queryByText("Maya Chen")).toBeTruthy();
    alert.mockRestore();
  });

  it("accept connects on the spot when they're already on BackChannel", async () => {
    const alert = tapInAlert("Accept");
    mockAccept.mockResolvedValue({ status: "claimed" });
    const { findByLabelText, queryByText, client } = renderWithQuery(<WebRequestsScreen />);
    const inval = jest.spyOn(client, "invalidateQueries");
    await act(async () => {
      fireEvent.press(await findByLabelText("Accept Maya's request"));
    });
    await waitFor(() => expect(queryByText("Maya Chen")).toBeNull());
    // Not "waiting for them to join": they're connected.
    expect(queryByText("Accepted — waiting for them to join")).toBeNull();
    expect(useToastStore.getState().message).toMatch(/You're connected with Maya/);
    const keys = inval.mock.calls.map((c) => JSON.stringify(c[0]?.queryKey));
    expect(keys).toContain(JSON.stringify(["conversations"]));
    expect(keys).toContain(JSON.stringify(["matchesScreen"]));
    alert.mockRestore();
  });

  it("cancel in the confirmation sends nothing", async () => {
    const alert = tapInAlert("Cancel");
    const { findByLabelText, getByText } = renderWithQuery(<WebRequestsScreen />);
    fireEvent.press(await findByLabelText("Decline Maya's request"));
    expect(mockDecline).not.toHaveBeenCalled();
    expect(getByText("Maya Chen")).toBeTruthy();
    alert.mockRestore();
  });

  it("decline: on a server error the row stays and a toast says why", async () => {
    const alert = tapInAlert("Decline");
    mockDecline.mockRejectedValueOnce(new ApiError("Down", 500));
    const { findByLabelText, getByText } = renderWithQuery(<WebRequestsScreen />);
    await act(async () => {
      fireEvent.press(await findByLabelText("Decline Jo's request"));
    });
    expect(mockDecline).toHaveBeenCalledWith("r2");
    expect(getByText("Jo")).toBeTruthy();
    expect(trackWebRequestDeclined).not.toHaveBeenCalled();
    expect(useToastStore.getState().variant).toBe("error");
    alert.mockRestore();
  });

  it("a failed decision never undoes another decision that succeeded", async () => {
    const alert = jest.spyOn(Alert, "alert").mockImplementation((_t, _m, buttons) => {
      buttons?.find((b) => b.text === "Accept" || b.text === "Decline")?.onPress?.();
    });
    let failDecline: (e: unknown) => void = () => {};
    mockDecline.mockImplementationOnce(
      () => new Promise((_resolve, reject) => (failDecline = reject)),
    );
    mockAccept.mockResolvedValueOnce({ status: "accepted" });
    const { findByLabelText, getByLabelText, queryByLabelText, queryByText, getByText, client } =
      renderWithQuery(
      <WebRequestsScreen />,
    );
    client.setQueryData(["sponsor-link", "me", "u1"], {
      eligible: true,
      reason: null,
      link: { ...LINK, web_requests_waiting: 2 },
    });
    // Decline Jo (still in flight), then accept Maya (succeeds).
    await act(async () => {
      fireEvent.press(await findByLabelText("Decline Jo's request"));
    });
    await act(async () => {
      fireEvent.press(getByLabelText("Accept Maya's request"));
    });
    await waitFor(() => expect(queryByText("Accepted — waiting for them to join")).toBeTruthy());
    // Jo's decline fails with a 5xx.
    await act(async () => {
      failDecline(new ApiError("Down", 503));
    });
    expect(useToastStore.getState().variant).toBe("error");
    // Maya stays accepted (no Accept button back), Jo stays pending.
    expect(queryByLabelText("Accept Maya's request")).toBeNull();
    expect(getByText("Maya Chen")).toBeTruthy();
    expect(getByLabelText("Accept Jo's request")).toBeTruthy();
    expect(getByText("Jo")).toBeTruthy();
    const me = client.getQueryData<{ link: typeof LINK }>(["sponsor-link", "me", "u1"]);
    expect(me?.link.web_requests_waiting).toBe(1);
    alert.mockRestore();
  });

  it("a request already handled elsewhere (409) just leaves the list", async () => {
    const alert = tapInAlert("Decline");
    mockDecline.mockRejectedValueOnce(new ApiError("Gone", 409));
    const { findByLabelText, queryByText } = renderWithQuery(<WebRequestsScreen />);
    await act(async () => {
      fireEvent.press(await findByLabelText("Decline Jo's request"));
    });
    await waitFor(() => expect(queryByText("Jo")).toBeNull());
    expect(useToastStore.getState().message).toMatch(/no longer open/);
    alert.mockRestore();
  });

  it("accept on a closed role keeps the row and says to decline", async () => {
    const alert = tapInAlert("Accept");
    mockAccept.mockRejectedValueOnce(
      new ApiError("That role is closed. Decline instead, or reopen the role.", 409, "role_closed"),
    );
    const { findByLabelText, getByText } = renderWithQuery(<WebRequestsScreen />);
    await act(async () => {
      fireEvent.press(await findByLabelText("Accept Maya's request"));
    });
    expect(mockAccept).toHaveBeenCalledWith("r1");
    expect(getByText("Maya Chen")).toBeTruthy();
    expect(useToastStore.getState().message).toMatch(/role is closed/);
    expect(trackWebRequestAccepted).not.toHaveBeenCalled();
    alert.mockRestore();
  });

  it("a mixed list: pending to decide, accepted below with email and links, badge counts pending only", async () => {
    const ACCEPTED: WebRequest = {
      ...MAYA,
      request_id: "r3",
      name: "Sam Lee",
      status: "accepted",
      email: "sam@example.com",
      accepted_at: new Date().toISOString(),
    };
    mockList.mockResolvedValue({
      requests: [{ ...JO, status: "pending" }, ACCEPTED],
      total_count: 2,
      pending_count: 1,
      accepted_count: 1,
    });
    const openURL = jest.spyOn(Linking, "openURL").mockResolvedValue(true);
    const { findByText, getByText, getByLabelText, queryByLabelText, client } = renderWithQuery(
      <WebRequestsScreen />,
    );
    client.setQueryData(["sponsor-link", "me", "u1"], {
      eligible: true,
      reason: null,
      link: { ...LINK, web_requests_waiting: 5 },
    });
    expect(await findByText("Accepted — waiting for them to join")).toBeTruthy();
    expect(getByText(/Asked on/)).toBeTruthy();
    expect(getByLabelText("Accept Jo's request")).toBeTruthy();
    expect(getByText("Sam Lee")).toBeTruthy();
    expect(queryByLabelText("Accept Sam's request")).toBeNull();
    expect(queryByLabelText("Decline Sam's request")).toBeNull();
    // Links still open for an accepted request.
    fireEvent.press(getByLabelText("Open Sam's LinkedIn"));
    expect(mockOpen).toHaveBeenCalledWith(ACCEPTED.linkedin_url);
    fireEvent.press(getByLabelText("Email Sam at sam@example.com"));
    expect(openURL).toHaveBeenCalledWith("mailto:sam@example.com");
    // The card's badge is the pending count, not total_count.
    await waitFor(() =>
      expect(
        client.getQueryData<{ link: typeof LINK }>(["sponsor-link", "me", "u1"])?.link
          .web_requests_waiting,
      ).toBe(1),
    );
    openURL.mockRestore();
  });

  it("mail that can't open says the address instead", async () => {
    mockList.mockResolvedValue({
      requests: [{ ...MAYA, status: "accepted", email: "maya@example.com" }],
      total_count: 1,
      pending_count: 0,
      accepted_count: 1,
    });
    const openURL = jest.spyOn(Linking, "openURL").mockRejectedValue(new Error("no mail"));
    const { findByLabelText, getByText } = renderWithQuery(<WebRequestsScreen />);
    await act(async () => {
      fireEvent.press(await findByLabelText("Email Maya at maya@example.com"));
    });
    await waitFor(() => expect(useToastStore.getState().message).toMatch(/maya@example\.com/));
    expect(getByText("No new requests to decide right now.")).toBeTruthy();
    openURL.mockRestore();
  });

  it("an older server without status: every row is pending", async () => {
    const { findByLabelText, queryByText, client } = renderWithQuery(<WebRequestsScreen />);
    client.setQueryData(["sponsor-link", "me", "u1"], {
      eligible: true,
      reason: null,
      link: { ...LINK, web_requests_waiting: 0 },
    });
    expect(await findByLabelText("Accept Maya's request")).toBeTruthy();
    expect(await findByLabelText("Accept Jo's request")).toBeTruthy();
    expect(queryByText("Accepted — waiting for them to join")).toBeNull();
    // No pending_count: counted from the rows.
    await waitFor(() =>
      expect(
        client.getQueryData<{ link: typeof LINK }>(["sponsor-link", "me", "u1"])?.link
          .web_requests_waiting,
      ).toBe(2),
    );
  });

  it("empty state", async () => {
    mockList.mockResolvedValue({ requests: [], total_count: 0 });
    const { findByText } = renderWithQuery(<WebRequestsScreen />);
    expect(await findByText(/When someone without the app asks through your link/)).toBeTruthy();
  });

  it("first names", () => {
    expect(firstNameOf("  Maya Chen ")).toBe("Maya");
    expect(firstNameOf("")).toBe("them");
  });
});
