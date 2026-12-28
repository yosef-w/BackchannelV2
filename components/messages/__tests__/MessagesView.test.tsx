import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, configure, render, waitFor } from "@testing-library/react-native";
import React from "react";
import { AppState } from "react-native";
import { getConversations, sendMessage } from "@/lib/api";
import { MessagesView } from "../../MessagesView";
import { loadThreadHistory } from "../threadMessages";

/* eslint-disable @typescript-eslint/no-explicit-any */
let thread: any = null;
let list: any = null;
jest.mock("../ThreadScreen", () => ({
  ThreadScreen: (props: any) => {
    thread = props;
    return null;
  },
}));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
jest.mock("@/components/ui/icons", () => ({ MessageCircle: () => null }));
jest.mock("../InboxList", () => ({ InboxList: () => null }));
jest.mock("../InboxSection", () => ({ InboxSection: () => null }));
jest.mock("../InboxStates", () => ({}));
jest.mock("../../matches/JobSheetKit", () => ({}));
jest.mock("@/lib/analytics/mixpanel", () => ({
  trackConversationOpened: jest.fn(),
  trackMessageSent: jest.fn(),
}));
jest.mock("@/lib/sentry", () => ({ Sentry: { captureException: jest.fn() } }));
jest.mock("@/lib/api", () => ({
  WS_BASE_URL: "ws://test",
  api: { get: jest.fn() },
  getBasicProfile: jest.fn(async () => ({ USER_ID: "me" })),
  getConversations: jest.fn(),
  listReferrals: jest.fn(async () => ({ referrals: [] })),
  sendMessage: jest.fn(),
}));
jest.mock("../threadMessages", () => ({
  ...jest.requireActual("../threadMessages"),
  loadThreadHistory: jest.fn(async () => []),
}));
jest.mock("@/stores/useAuthStore", () => ({
  useAuthStore: { getState: () => ({ accessToken: "t" }) },
}));
jest.mock("@/stores/useUserProfileStore", () => ({
  useUserProfileStore: { getState: () => ({ userId: "me" }) },
}));

const row = (i: number) => ({
  CONVERSATION_ID: `c${i}`,
  JOB_ID: `j${i}`,
  APPLICANT_USER_ID: "me",
  SPONSOR_USER_ID: `s${i}`,
  STATUS: "ACTIVE",
  TITLE: "Engineer",
  COMPANY: "Acme",
  SPONSOR_FIRST_NAME: "Mona",
  SPONSOR_LAST_NAME: "Reyes",
});

class FakeSocket {
  static all: FakeSocket[] = [];
  onopen?: () => void;
  onclose?: (e: { code: number }) => void;
  closed = false;
  constructor(public url: string) {
    FakeSocket.all.push(this);
  }
  close() {
    this.closed = true;
  }
}
const chatSockets = () => FakeSocket.all.filter((s) => s.url.includes("/chat/"));

// Room for a busy machine; passing waits still return at once.
configure({ asyncUtilTimeout: 4000 });

let client: QueryClient;
let appStateHandlers: ((s: string) => void)[];
const ui = (props: object) => (
  <QueryClientProvider client={client}>
    <MessagesView
      userType="applicant"
      renderList={(ctx) => {
        list = ctx;
        return null;
      }}
      {...props}
    />
  </QueryClientProvider>
);

beforeEach(() => {
  thread = null;
  list = null;
  FakeSocket.all = [];
  (globalThis as any).WebSocket = FakeSocket;
  appStateHandlers = [];
  jest.spyOn(AppState, "addEventListener").mockImplementation(((
    _: string,
    fn: (s: string) => void,
  ) => {
    appStateHandlers.push(fn);
    return { remove: () => {} };
  }) as any);
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  (getConversations as jest.Mock)
    .mockReset()
    .mockImplementation(async ({ limit, offset }: any) => ({
      conversations: Array.from({ length: 30 }, (_, i) => row(i)).slice(offset, offset + limit),
      total_count: 30,
    }));
});
afterEach(() => client.clear());

it("refetches the list on every return to the tab", async () => {
  const first = await render(ui({}));
  await waitFor(() => expect(list?.conversations).toHaveLength(20));
  await first.unmount();
  (getConversations as jest.Mock).mockClear();
  await render(ui({}));
  await waitFor(() => expect(getConversations).toHaveBeenCalled());
});

it("finds a conversation past the first page", async () => {
  await render(ui({ pendingConversationId: "c25" }));
  await waitFor(() => expect(thread?.selectedConversation).toBe("c25"));
});

it("closes the open thread when the shell clears the selection", async () => {
  const view = await render(ui({ selectedConversationId: "c1" }));
  await waitFor(() => expect(thread?.selectedConversation).toBe("c1"));
  list = null;
  await view.rerender(ui({ selectedConversationId: null }));
  await waitFor(() => expect(list).not.toBeNull());
  expect(list.selectedConversationId).toBeNull();
});

it("marks the thread closed when the server says it is", async () => {
  (sendMessage as jest.Mock).mockRejectedValue(new Error("Conversation is closed"));
  await render(ui({ selectedConversationId: "c1" }));
  await waitFor(() => expect(thread?.conversations).toHaveLength(20));
  await act(async () => {
    await thread.handleSendMessage("hi");
  });
  expect(thread.conversations.find((c: any) => c.id === "c1").status).toBe("CLOSED");
});

it("drops a history that lands after another thread was opened", async () => {
  let finishFirst: (v: unknown) => void = () => {};
  (loadThreadHistory as jest.Mock).mockImplementation((id: string) =>
    id === "c1"
      ? new Promise((r) => (finishFirst = r))
      : Promise.resolve([{ id: "b", senderId: "s2", content: "B", createdAt: "2026-12-28T00:00:00Z" }]),
  );
  const view = await render(ui({ selectedConversationId: "c1" }));
  await view.rerender(ui({ selectedConversationId: "c2" }));
  await waitFor(() => expect(thread?.messages).toHaveLength(1));
  await act(async () => {
    finishFirst([{ id: "a", senderId: "s1", content: "A", createdAt: "2026-12-28T00:00:00Z" }]);
  });
  expect(thread.messages.map((m: any) => m.content)).toEqual(["B"]);
});

it("leaves the chat socket on background and catches up on return", async () => {
  (loadThreadHistory as jest.Mock).mockReset().mockResolvedValue([]);
  await render(ui({ selectedConversationId: "c1" }));
  await waitFor(() => expect(chatSockets()).toHaveLength(1));
  await act(async () => chatSockets()[0].onopen?.());
  await act(async () => appStateHandlers.forEach((fn) => fn("background")));
  expect(chatSockets()[0].closed).toBe(true);
  await act(async () => appStateHandlers.forEach((fn) => fn("active")));
  expect(chatSockets()).toHaveLength(2);
  const before = (loadThreadHistory as jest.Mock).mock.calls.length;
  await act(async () => chatSockets()[1].onopen?.());
  expect((loadThreadHistory as jest.Mock).mock.calls.length).toBe(before + 1);
});
