import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, configure, render, waitFor } from "@testing-library/react-native";
import React from "react";
import { AppState } from "react-native";
import {
  getBasicProfile,
  getConversationMessages,
  getConversations,
  listReferrals,
  sendMessage,
} from "@/lib/api";
import { MessagesView } from "../../MessagesView";
import { loadThreadHistory } from "../threadMessages";
import { matchesScreenKeys } from "../../matches/matchesQueries";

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
  getConversationMessages: jest.fn(async () => ({ messages: [] })),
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
let mockUserId: string | null = "me";
jest.mock("@/stores/useUserProfileStore", () => ({
  useUserProfileStore: (pick: any) => pick({ userId: mockUserId }),
}));
let mockOffline = false;
jest.mock("@/lib/network", () => ({ useIsOffline: () => mockOffline }));
jest.mock("@react-native-async-storage/async-storage", () =>
  jest.requireActual("@react-native-async-storage/async-storage/jest/async-storage-mock"),
);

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
  onmessage?: (e: { data: string }) => void;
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
const inboxSocket = () => FakeSocket.all.find((s) => s.url.includes("/inbox/"))!;
/** The two frames the server broadcasts for one message. */
const frame = (type: string, sender: string, body: string, extra = {}) => ({
  data: JSON.stringify({
    type,
    message_id: "srv-1",
    sender_user_id: sender,
    body,
    created_at: "2026-12-28T12:00:00+00:00",
    ...extra,
  }),
});

// Room for a busy machine; passing waits still return at once.
configure({ asyncUtilTimeout: 4000 });

/** GET /api/messages/conversations/ as production answers it: `total_count`
 * is the size of the page, and the real total sits on each row. */
const serve = (count: number, over = {}) => async ({ limit, offset }: any) => {
  const page = Array.from({ length: count }, (_, i) => ({
    ...row(i),
    _TOTAL_COUNT: count,
    ...over,
  })).slice(offset, offset + limit);
  return { conversations: page, total_count: page.length };
};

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
  mockUserId = "me";
  mockOffline = false;
  (AppState as any).currentState = "active";
  (getConversationMessages as jest.Mock).mockClear();
  (loadThreadHistory as jest.Mock).mockReset().mockResolvedValue([]);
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
    .mockImplementation(serve(30));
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

describe("paging", () => {
  it("offers older conversations until there are none", async () => {
    await render(ui({}));
    await waitFor(() => expect(list?.conversations).toHaveLength(20));
    expect(list.hasMore).toBe(true);
    await act(async () => list.loadMore());
    expect(list.conversations).toHaveLength(30);
    expect(list.hasMore).toBe(false);
  });

  it("doesn't offer more when a full page is everything", async () => {
    (getConversations as jest.Mock).mockImplementation(serve(20));
    await render(ui({}));
    await waitFor(() => expect(list?.conversations).toHaveLength(20));
    expect(list.hasMore).toBe(false);
  });

  it("refetches a list longer than the server's largest page", async () => {
    (getConversations as jest.Mock).mockImplementation(async (q: any) =>
      serve(250)({ ...q, limit: Math.min(q.limit, 200) }),
    );
    client.setQueryData(
      ["conversations", "list", "me"],
      Array.from({ length: 220 }, (_, i) => ({ id: `c${i}` })),
    );
    await render(ui({}));
    await waitFor(() => expect(list?.conversations[0].name).toBe("Mona Reyes"));
    expect(list.conversations).toHaveLength(220);
    expect(list.hasMore).toBe(true);
  });
});

describe("messages read live", () => {
  const openThread = async (props = {}) => {
    const view = await render(ui({ selectedConversationId: "c1", ...props }));
    await waitFor(() => expect(thread?.conversations).toHaveLength(20));
    await act(async () => chatSockets()[0].onopen?.());
    return view;
  };
  const hear = (sender = "s1") =>
    act(async () => chatSockets()[0].onmessage?.(frame("chat.message", sender, "hi")));
  const settle = () => act(async () => new Promise((r) => setTimeout(r, 1700)));

  it("tells the server once for a burst", async () => {
    await openThread();
    await hear();
    await hear();
    await hear();
    expect(getConversationMessages).not.toHaveBeenCalled();
    await settle();
    expect(getConversationMessages).toHaveBeenCalledTimes(1);
    expect(getConversationMessages).toHaveBeenCalledWith("c1", { limit: 1 });
  });

  it("says so on the way out, before the list is fetched again", async () => {
    const view = await openThread();
    await hear();
    let finish: () => void = () => {};
    (getConversationMessages as jest.Mock).mockReturnValueOnce(
      new Promise((r) => (finish = () => r({ messages: [] }))),
    );
    (getConversations as jest.Mock).mockClear();
    await view.rerender(ui({ selectedConversationId: null }));
    expect(getConversationMessages).toHaveBeenCalledTimes(1);
    expect(getConversations).not.toHaveBeenCalled();
    await act(async () => finish());
    await waitFor(() => expect(getConversations).toHaveBeenCalled());
  });

  it("stays quiet for my own messages and an untouched thread", async () => {
    const view = await openThread();
    await hear("me");
    await settle();
    await view.rerender(ui({ selectedConversationId: null }));
    expect(getConversationMessages).not.toHaveBeenCalled();
  });

  it("never marks a thread read from the background", async () => {
    const view = await openThread();
    await hear();
    await act(async () => appStateHandlers.forEach((fn) => fn("inactive")));
    await settle();
    await act(async () => appStateHandlers.forEach((fn) => fn("background")));
    await view.unmount();
    expect(getConversationMessages).not.toHaveBeenCalled();
  });

  it("catches up when the app is only glanced away from", async () => {
    await openThread();
    await act(async () => appStateHandlers.forEach((fn) => fn("inactive")));
    await hear();
    await settle();
    expect(getConversationMessages).not.toHaveBeenCalled();
    await act(async () => appStateHandlers.forEach((fn) => fn("active")));
    await settle();
    expect(getConversationMessages).toHaveBeenCalledTimes(1);
  });
});

describe("offline start", () => {
  it("shows an error, keeps the pushed thread, and opens it once back", async () => {
    mockUserId = null;
    mockOffline = true;
    (getBasicProfile as jest.Mock).mockRejectedValueOnce(new Error("You're offline"));
    const consumed = jest.fn();
    const props = { pendingConversationId: "c1", onPendingConversationConsumed: consumed };
    const view = await render(ui(props));
    await waitFor(() => expect(list?.conversationsError).toBe("You're offline"));
    expect(list.conversationsLoading).toBe(false);
    expect(consumed).not.toHaveBeenCalled();
    mockOffline = false;
    await view.rerender(ui(props));
    await waitFor(() => expect(thread?.selectedConversation).toBe("c1"));
  });

  it("starts as soon as the profile store knows who this is", async () => {
    mockUserId = null;
    (getBasicProfile as jest.Mock).mockRejectedValueOnce(new Error("offline"));
    const view = await render(ui({}));
    await waitFor(() => expect(list?.conversationsError).toBe("offline"));
    mockUserId = "me";
    await view.rerender(ui({}));
    await waitFor(() => expect(list.conversations).toHaveLength(20));
  });
});

describe("sending", () => {
  const LAST = { LAST_BODY: "See you Friday", LAST_AT: "2026-12-27T10:00:00+00:00" };
  const open = async () => {
    (getConversations as jest.Mock).mockImplementation(serve(30, LAST));
    const view = await render(ui({ selectedConversationId: "c1" }));
    await waitFor(() => expect(thread?.conversations).toHaveLength(20));
    return view;
  };
  const preview = () =>
    thread.conversations.find((c: any) => c.id === "c1").lastMessage?.content;

  it("puts the old preview back when a send fails", async () => {
    await open();
    (sendMessage as jest.Mock).mockRejectedValue(new Error("boom"));
    await act(async () => {
      expect(await thread.handleSendMessage("hello")).toBe(false);
    });
    expect(preview()).toBe("See you Friday");
    expect(thread.messages).toEqual([]);
  });

  it.each([
    ["chat", () => chatSockets()[0], {}],
    ["inbox", inboxSocket, { conversation_id: "c1" }],
  ])("counts a send the %s socket confirmed, though its reply was lost", async (kind, socket, extra) => {
    await open();
    let fail: (e: Error) => void = () => {};
    (sendMessage as jest.Mock).mockReturnValue(new Promise((_, no) => (fail = no)));
    let ok: boolean | undefined;
    await act(async () => {
      thread.handleSendMessage("hello").then((v: boolean) => (ok = v));
    });
    const type = kind === "chat" ? "chat.message" : "inbox.update";
    await act(async () => socket().onmessage?.(frame(type, "me", "hello", extra)));
    await act(async () => fail(new Error("That took too long.")));
    expect(ok).toBe(true);
    expect(thread.messages).toHaveLength(1);
    expect(thread.messages[0].serverId).toBe("srv-1");
    expect(preview()).toBe("hello");
  });

  it("lets another thread send while one is stuck, but not the same one twice", async () => {
    const view = await open();
    (sendMessage as jest.Mock).mockReset().mockReturnValue(new Promise(() => {}));
    await act(async () => {
      thread.handleSendMessage("one");
      thread.handleSendMessage("one");
    });
    expect(sendMessage).toHaveBeenCalledTimes(1);
    expect(thread.sendingMessage).toBe(true);
    await view.rerender(ui({ selectedConversationId: "c2" }));
    expect(thread.sendingMessage).toBe(false);
    await act(async () => {
      thread.handleSendMessage("two");
    });
    expect(sendMessage).toHaveBeenLastCalledWith("c2", "two");
  });

  it("shows a slow send that lands after leaving and coming back", async () => {
    const view = await open();
    let finish: (v: unknown) => void = () => {};
    (sendMessage as jest.Mock).mockReturnValue(new Promise((r) => (finish = r)));
    await act(async () => {
      thread.handleSendMessage("hello");
    });
    await view.rerender(ui({ selectedConversationId: "c2" }));
    await view.rerender(ui({ selectedConversationId: "c1" }));
    await act(async () => finish({ message_id: "m9" }));
    expect(thread.messages.map((m: any) => m.serverId)).toEqual(["m9"]);
  });
});

describe("who the other person is", () => {
  it("never passes off the job an applicant wants as the one they have", async () => {
    (getConversations as jest.Mock).mockResolvedValue({
      conversations: [
        {
          ...row(1),
          APPLICANT_USER_ID: "a1",
          SPONSOR_USER_ID: "me",
          APPLICANT_FIRST_NAME: "Bo",
          APPLICANT_LAST_NAME: "Li",
          APPLICANT_POSITIONS: '["Product Designer", "UX Designer"]',
        },
      ],
      total_count: 1,
    });
    await render(ui({ userType: "sponsor" }));
    await waitFor(() => expect(list?.conversations).toHaveLength(1));
    const [bo] = list.conversations;
    expect(bo.otherParticipant.role).toBeUndefined();
    expect(bo.otherParticipant.lookingFor).toBe("Product Designer");
    expect([bo.role, bo.company]).toEqual(["", ""]);
  });
});

describe("referred state", () => {
  it("follows a withdrawal made on the list", async () => {
    (listReferrals as jest.Mock).mockResolvedValue({
      referrals: [
        { REFERRAL_ID: "r1", APPLICANT_USER_ID: "a1", JOB_ID: "j1", STATUS: "REFERRED" },
      ],
    });
    await render(ui({ userType: "sponsor", selectedConversationId: "c1" }));
    await waitFor(() => expect(thread?.referredSet.has("a1:j1")).toBe(true));
    await act(async () => {
      client.setQueryData(matchesScreenKeys.referrals("sponsor"), (prev: any) =>
        prev.map((r: any) => ({ ...r, status: "WITHDRAWN" })),
      );
    });
    await waitFor(() => expect(thread.referredSet.has("a1:j1")).toBe(false));
    // Referring again counts at once; withdrawing in the thread undoes it.
    await act(async () => thread.onReferred("a1", "j1"));
    expect(thread.referredSet.has("a1:j1")).toBe(true);
    await act(async () => thread.onReferralWithdrawn("a1", "j1"));
    await waitFor(() => expect(thread.referredSet.has("a1:j1")).toBe(false));
  });
});
