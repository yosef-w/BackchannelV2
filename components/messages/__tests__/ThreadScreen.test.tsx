import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import React from "react";
import { reportUser, unmatchConversation } from "@/lib/api";
import { useToastStore } from "@/stores/useToastStore";
import { ThreadScreen } from "../ThreadScreen";
import { useThreadDrafts } from "../threadDrafts";

/* eslint-disable @typescript-eslint/no-explicit-any */
jest.mock("@react-native-async-storage/async-storage", () =>
  jest.requireActual("@react-native-async-storage/async-storage/jest/async-storage-mock"),
);
jest.mock("@/components/ui/icons", () => new Proxy({}, { get: () => () => null }));
jest.mock("expo-blur", () => ({ BlurView: jest.requireActual("react-native").View }));
jest.mock("../../ui/DismissibleSheet", () => {
  const { View, ScrollView } = jest.requireActual("react-native");
  return { DismissibleSheet: View, SheetScrollView: ScrollView };
});
jest.mock("@/lib/analytics/mixpanel", () => new Proxy({}, { get: () => () => {} }));
jest.mock("@/stores/useUserProfileStore", () => ({ useUserProfileStore: {} }));
jest.mock("@/lib/api", () => ({ reportUser: jest.fn(), unmatchConversation: jest.fn() }));
jest.mock("../../matches/JobDetailModal", () => ({ JobDetailModal: () => null }));
jest.mock("../../matches/JobSheetKit", () => {
  const { Text: T } = jest.requireActual("react-native");
  return { QuietAction: ({ label, onPress }: any) => <T onPress={onPress}>{label}</T> };
});
jest.mock("../../referrals/ThreadStatusCard", () => ({ ThreadStatusCard: () => null }));
jest.mock("../../ui/ProfileDetailSheet", () => ({ ProfileDetailSheet: () => null }));
jest.mock("../ReferralSigningScreen", () => ({ ReferralSigningScreen: () => null }));

const conv = (id: string, over: any = {}) => ({
  id,
  status: "ACTIVE",
  name: "Bo Li",
  role: "",
  company: "",
  profileImageUrl: null,
  skills: [],
  experience: "N/A",
  unreadCount: 0,
  isHidden: false,
  jobContext: { jobId: `j-${id}`, jobTitle: "Engineer", company: "Acme" },
  ...over,
  otherParticipant: { id: "a1", name: "Bo Li", profileImageUrl: null, ...over.otherParticipant },
});

let list: any[];
let client: QueryClient;
const onSelect = jest.fn();
const send = jest.fn();
const ui = (id = "c1") => (
  <QueryClientProvider client={client}>
    <ThreadScreen
      key={id}
      conversations={list}
      setConversations={(next: any) => {
        list = typeof next === "function" ? next(list) : next;
      }}
      selectedConversation={id}
      userType="sponsor"
      referredSet={new Set()}
      onReferred={() => {}}
      onReferralWithdrawn={() => {}}
      messages={[]}
      currentUserId="me"
      conversationsLoading={false}
      handleConversationSelect={onSelect}
      keyboardSpacerStyle={{}}
      scrollViewRef={{ current: null }}
      scrollToBottom={() => {}}
      messagesLoading={false}
      messagesError={null}
      onRetryMessages={() => {}}
      initialMessageCountRef={{ current: 0 }}
      sendingMessage={false}
      handleSendMessage={send}
    />
  </QueryClientProvider>
);
const box = () => screen.getByLabelText("Message");
/** The keyboard's Send. Not fireEvent, which waits for the send to finish. */
const pressSend = () =>
  act(async () => {
    box().props.onSubmitEditing();
  });
const statuses = () => list.map((c) => c.status);
const toast = () => useToastStore.getState().message;

beforeEach(() => {
  jest.clearAllMocks();
  useThreadDrafts.setState({ drafts: {} });
  client = new QueryClient();
  list = [conv("c1"), conv("c2"), conv("c3", { otherParticipant: { id: "a2" } })];
});
afterEach(() => client.clear());

describe("the composer's text", () => {
  it("comes back when a send fails after they've left the thread", async () => {
    let fail: (ok: boolean) => void = () => {};
    send.mockReturnValue(new Promise((r) => (fail = r)));
    const view = await render(ui());
    await fireEvent.changeText(box(), "A long message");
    await pressSend();
    expect(box().props.value).toBe("");
    await view.rerender(ui("c2"));
    await act(async () => fail(false));
    expect(box().props.value).toBe("");
    await view.rerender(ui("c1"));
    expect(box().props.value).toBe("A long message");
  });

  it("doesn't overwrite something newer", async () => {
    let fail: (ok: boolean) => void = () => {};
    send.mockReturnValue(new Promise((r) => (fail = r)));
    await render(ui());
    await fireEvent.changeText(box(), "first");
    await pressSend();
    await fireEvent.changeText(box(), "second");
    await act(async () => fail(false));
    expect(box().props.value).toBe("second");
    expect(toast()).toMatch(/earlier message didn't send/);
  });
});

describe("the header", () => {
  it("says what an applicant is looking for, or nothing", async () => {
    list = [conv("c1", { otherParticipant: { lookingFor: "Product Designer" } }), conv("c2")];
    const view = await render(ui());
    expect(screen.getByText("Looking for Product Designer roles")).toBeTruthy();
    await view.rerender(ui("c2"));
    expect(screen.queryByText(/Looking for|Job Seeker/)).toBeNull();
  });
});

describe("reporting", () => {
  const report = async () => {
    await fireEvent.press(screen.getByLabelText("Conversation options"));
    const step = screen.queryByText("Report Bo");
    if (step) await fireEvent.press(step);
    await fireEvent.press(screen.getByText("Spam or scam"));
    await fireEvent.press(screen.getByText("Report and block"));
  };

  it("counts once recorded, even if the unmatch never lands", async () => {
    (reportUser as jest.Mock).mockResolvedValue(true);
    (unmatchConversation as jest.Mock).mockRejectedValue(new Error("offline"));
    const refresh = jest.spyOn(client, "invalidateQueries");
    await render(ui());
    await report();
    await waitFor(() => expect(toast()).toMatch(/^Reported and blocked/));
    // The server closes every thread with this person, not only this one.
    expect(statuses()).toEqual(["CLOSED", "CLOSED", "ACTIVE"]);
    expect(refresh).toHaveBeenCalledWith({ queryKey: ["matchesScreen"] });
    expect(refresh).toHaveBeenCalledWith({ queryKey: ["conversations"] });
  });

  it("closes only this thread when the report wasn't recorded", async () => {
    (reportUser as jest.Mock).mockResolvedValue(false);
    (unmatchConversation as jest.Mock).mockResolvedValue({});
    await render(ui());
    await report();
    await waitFor(() => expect(toast()).toMatch(/couldn't record your report/));
    expect(statuses()).toEqual(["CLOSED", "ACTIVE", "ACTIVE"]);
  });

  it("stays possible after the other person ends the match", async () => {
    list[0].status = "CLOSED";
    (reportUser as jest.Mock).mockResolvedValue(true);
    await render(ui());
    await fireEvent.press(screen.getByLabelText("Conversation options"));
    expect(screen.queryByText("Unmatch")).toBeNull();
    await fireEvent.press(screen.getByText("Spam or scam"));
    expect(screen.getByRole("radio", { name: "Spam or scam", checked: true })).toBeTruthy();
    await fireEvent.press(screen.getByText("Report and block"));
    await waitFor(() => expect(toast()).toMatch(/^Reported and blocked/));
    expect(reportUser).toHaveBeenCalledWith(
      expect.objectContaining({ reportedUserId: "a1", reason: "spam", conversationId: "c1" }),
    );
    expect(unmatchConversation).not.toHaveBeenCalled();
  });
});

