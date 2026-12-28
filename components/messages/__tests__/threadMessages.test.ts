import { api } from "@/lib/api";
import {
  describeSendFailure,
  HISTORY_PAGE,
  loadThreadHistory,
  mergeHistory,
  mergeIncomingMessage,
  splitLinks,
  type ThreadMessage,
} from "../threadMessages";

jest.mock("@/lib/api", () => ({ api: { get: jest.fn() } }));
const get = api.get as jest.Mock;

const time = (s: number) => new Date(Date.UTC(2026, 11, 28) + s * 1000).toISOString();
const msg = (id: string, content: string, s: number, extra = {}): ThreadMessage => ({
  id,
  senderId: "me",
  content,
  createdAt: time(s),
  ...extra,
});
const text = (list: ThreadMessage[]) => list.map((m) => m.content);

describe("mergeIncomingMessage", () => {
  it("keeps a second message with the same text as a delivered one", () => {
    const list = [
      msg("temp-1", "Thanks!", 1, { serverId: "a" }),
      msg("temp-2", "Thanks!", 9),
    ];
    const out = mergeIncomingMessage(list, msg("b", "Thanks!", 9));
    expect(out.map((m) => m.serverId)).toEqual(["a", "b"]);
  });
  it("ignores a message it already has", () => {
    const list = [msg("temp-1", "Hi", 1, { serverId: "a" })];
    expect(mergeIncomingMessage(list, msg("a", "Hi", 1))).toBe(list);
  });
});

describe("mergeHistory", () => {
  it("keeps my delivered messages in place after a reconnect", () => {
    const list = [
      msg("temp-1", "Free Friday?", 1, { serverId: "a" }),
      msg("b", "Yes", 5, { senderId: "them" }),
    ];
    const out = mergeHistory(list, [
      msg("a", "Free Friday?", 1),
      msg("b", "Yes", 5, { senderId: "them" }),
      msg("c", "See you then", 8, { senderId: "them" }),
    ]);
    expect(text(out)).toEqual(["Free Friday?", "Yes", "See you then"]);
    expect(out[0].id).toBe("temp-1"); // stable key: no flicker
  });
  it("leaves an unsent message last, whatever the phone's clock says", () => {
    const out = mergeHistory([msg("temp-1", "Thanks!", -500)], [msg("a", "Thanks!", 1)]);
    expect(out.map((m) => m.id)).toEqual(["a", "temp-1"]);
  });
  it("keeps a live message the fetch was too early to include", () => {
    const out = mergeHistory([msg("z", "new", 9)], [msg("a", "old", 1)]);
    expect(text(out)).toEqual(["old", "new"]);
  });
});

describe("loadThreadHistory", () => {
  const rows = (n: number) =>
    Array.from({ length: n }, (_, i) => ({
      MESSAGE_ID: `m${i}`,
      SENDER_USER_ID: "me",
      BODY: `body ${i}`,
      CREATED_AT: time(i),
    }));
  const serve = (all: ReturnType<typeof rows>, newestFirst: boolean) =>
    get.mockImplementation(async (url: string) => {
      const since = new URLSearchParams(url.split("?")[1]).get("since");
      const after = all.filter((r) => !since || r.CREATED_AT > since);
      return {
        messages: newestFirst
          ? after.slice(-HISTORY_PAGE)
          : after.slice(0, HISTORY_PAGE),
      };
    });
  beforeEach(() => get.mockReset());

  it("reaches the newest message of a long thread", async () => {
    serve(rows(450), false);
    const out = await loadThreadHistory("c");
    expect(out).toHaveLength(450);
    expect(out[449].id).toBe("m449");
    expect(get).toHaveBeenCalledTimes(3);
  });
  it("still works once the server returns the newest page", async () => {
    serve(rows(450), true);
    const out = await loadThreadHistory("c");
    expect(out[out.length - 1].id).toBe("m449");
    expect(get).toHaveBeenCalledTimes(2);
  });
  it("asks once for a short thread", async () => {
    serve(rows(3), false);
    expect(await loadThreadHistory("c")).toHaveLength(3);
    expect(get).toHaveBeenCalledTimes(1);
  });
  it("stops if the server ignores `since`", async () => {
    get.mockResolvedValue({ messages: rows(HISTORY_PAGE) });
    await loadThreadHistory("c");
    expect(get).toHaveBeenCalledTimes(2);
  });
});

describe("describeSendFailure", () => {
  it.each([
    ["Message contains inappropriate content", /wording/, false],
    ["Rate limit exceeded. Please wait before sending more messages.", /Wait a minute/, false],
    ["Conversation is closed", /closed/, true],
    ["Users are no longer matched for this job", /closed/, true],
    ["API Error: 500", /Please try again/, false],
  ])("%s", (raw, copy, closed) => {
    const out = describeSendFailure(new Error(raw));
    expect(out.message).toMatch(copy);
    expect(out.closed).toBe(closed);
  });
});

describe("splitLinks", () => {
  it("finds links and leaves sentence punctuation out", () => {
    expect(splitLinks("See https://a.co/x?y=1. Ok")).toEqual([
      { text: "See " },
      { text: "https://a.co/x?y=1", url: "https://a.co/x?y=1" },
      { text: ". Ok" },
    ]);
  });
  it.each([
    ["https://en.wikipedia.org/wiki/A_(b)", "https://en.wikipedia.org/wiki/A_(b)", ""],
    ["https://en.wikipedia.org/wiki/A_(b)).", "https://en.wikipedia.org/wiki/A_(b)", ")."],
    ["https://a.co/x)", "https://a.co/x", ")"],
  ])("keeps only its own closing bracket: %s", (text, url, rest) => {
    expect(splitLinks(text)).toEqual([
      { text: url, url },
      ...(rest ? [{ text: rest }] : []),
    ]);
  });
  it("opens www addresses", () => {
    expect(splitLinks("try www.foo.com, ok")).toEqual([
      { text: "try " },
      { text: "www.foo.com", url: "https://www.foo.com" },
      { text: ", ok" },
    ]);
    expect(splitLinks("www. what? www.foo")).toEqual([{ text: "www. what? www.foo" }]);
  });
  it("leaves plain text and other schemes alone", () => {
    expect(splitLinks("hi javascript:alert(1)")).toEqual([
      { text: "hi javascript:alert(1)" },
    ]);
  });
});
