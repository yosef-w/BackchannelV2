// threadMessages — the open thread's message list, kept pure (plus one
// paged loader) so the ordering and de-duplication rules can be tested
// without a socket or a screen. MessagesView owns the state.

import { isRateLimited } from "@/lib/apiError";
import { api } from "@/lib/api";

/** One chat message as the thread renders it. `id` is "temp-…" for an
 * optimistic send, and stays that way once delivered (a stable key avoids a
 * flicker): `serverId` is what says it arrived. */
export interface ThreadMessage {
  id: string;
  serverId?: string;
  senderId: string;
  content: string;
  messageType?: "text";
  isRead?: boolean;
  createdAt: string;
}

/** Still on its way: optimistic, with no word from the server yet. */
export const isUnsent = (m: ThreadMessage) =>
  m.id.startsWith("temp-") && !m.serverId;

const at = (iso: string) => Date.parse(iso) || 0;

/** Apply one live (socket) message, reconciling the optimistic copy of our
 * own send in place. */
export function mergeIncomingMessage(
  prev: ThreadMessage[],
  incoming: ThreadMessage,
): ThreadMessage[] {
  // Already have this message by serverId or id — nothing to do.
  if (prev.some((msg) => msg.serverId === incoming.id || msg.id === incoming.id)) {
    return prev;
  }

  // An optimistic message from the same sender with the same text — replace
  // it in place rather than appending a duplicate. Only one still waiting:
  // a delivered "Thanks!" is a different message from a second "Thanks!".
  const tempIndex = prev.findIndex(
    (msg) =>
      isUnsent(msg) &&
      msg.senderId === incoming.senderId &&
      msg.content === incoming.content,
  );
  if (tempIndex >= 0) {
    const updated = [...prev];
    updated[tempIndex] = {
      ...updated[tempIndex],
      serverId: incoming.id,
      createdAt: incoming.createdAt,
      isRead: true,
    };
    return updated;
  }

  return [...prev, incoming];
}

/**
 * Fold freshly fetched history into what's on screen, by server id only.
 * Matching on text here would let an old "Thanks!" claim one that's still
 * sending; if history already holds that send, its own response drops the
 * optimistic copy.
 *
 * Delivered messages sort by the server's clock. Unsent ones carry the
 * phone's clock, which can be off, so they always stay last.
 */
export function mergeHistory(
  prev: ThreadMessage[],
  history: ThreadMessage[],
): ThreadMessage[] {
  const onScreen = new Map(prev.map((m) => [m.serverId ?? m.id, m]));
  const fetchedIds = new Set(history.map((m) => m.id));
  const fetched = history.map((m) => {
    const mine = onScreen.get(m.id);
    return mine ? { ...mine, serverId: m.id, createdAt: m.createdAt } : m;
  });
  const rest = prev.filter((m) => !fetchedIds.has(m.serverId ?? m.id));
  return [
    ...[...fetched, ...rest.filter((m) => !isUnsent(m))].sort(
      (a, b) => at(a.createdAt) - at(b.createdAt),
    ),
    ...rest.filter(isUnsent),
  ];
}

interface HistoryRow {
  MESSAGE_ID: string;
  SENDER_USER_ID: string;
  BODY: string;
  CREATED_AT: string;
}

/** The server's own cap on one page. */
export const HISTORY_PAGE = 200;
/** Safety stop (10,000 messages), far past any real thread. */
const MAX_PAGES = 50;
/** The thread isn't a virtualized list, so very long ones open on their
 * most recent stretch. */
export const HISTORY_KEEP = 500;

/**
 * The thread's most recent messages, oldest first.
 *
 * The server returns the OLDEST rows when there are more than `limit`, so a
 * long thread has to be walked forward with `since` (strictly after) to
 * reach the new ones. Against a server that returns the newest rows
 * instead, the second request comes back empty and this stops there.
 */
export async function loadThreadHistory(
  conversationId: string,
  isCancelled: () => boolean = () => false,
): Promise<ThreadMessage[]> {
  const byId = new Map<string, ThreadMessage>();
  let since: string | null = null;
  for (let page = 0; page < MAX_PAGES && !isCancelled(); page++) {
    const query: string =
      `conversation_id=${encodeURIComponent(conversationId)}&limit=${HISTORY_PAGE}` +
      (since ? `&since=${encodeURIComponent(since)}` : "");
    const { messages }: { messages: HistoryRow[] } = await api.get(
      `/api/messages/history/?${query}`,
    );
    const before = byId.size;
    for (const row of messages) {
      byId.set(row.MESSAGE_ID, {
        id: row.MESSAGE_ID,
        serverId: row.MESSAGE_ID,
        senderId: row.SENDER_USER_ID,
        content: row.BODY,
        messageType: "text",
        isRead: true, // Backend doesn't track per-message read status
        createdAt: row.CREATED_AT,
      });
      if (!since || at(row.CREATED_AT) >= at(since)) since = row.CREATED_AT;
    }
    // A short page is the end; a page with nothing new would loop forever.
    if (messages.length < HISTORY_PAGE || byId.size === before) break;
  }
  return [...byId.values()]
    .sort((a, b) => at(a.createdAt) - at(b.createdAt))
    .slice(-HISTORY_KEEP);
}

/** What to tell someone whose message didn't send. */
export interface SendFailure {
  message: string;
  /** The conversation is over: no retry can work. */
  closed: boolean;
  /** An answer the server gives on purpose, not a fault worth reporting. */
  expected: boolean;
}

export function describeSendFailure(err: unknown): SendFailure {
  const raw = err instanceof Error ? err.message : String(err);
  if (/inappropriate content/i.test(raw)) {
    return {
      message: "That wording isn't allowed here. Edit your message and try again.",
      closed: false,
      expected: true,
    };
  }
  if (isRateLimited(err)) {
    return {
      message: "You're sending messages too quickly. Wait a minute, then try again.",
      closed: false,
      expected: true,
    };
  }
  if (/conversation is closed|no longer matched/i.test(raw)) {
    return {
      message: "This conversation has closed, so your message wasn't sent.",
      closed: true,
      expected: true,
    };
  }
  if (err instanceof Error && err.name === "NetworkError") {
    return { message: raw, closed: false, expected: true };
  }
  return {
    message: "Failed to send message. Please try again.",
    closed: false,
    expected: false,
  };
}

export interface TextPart {
  text: string;
  url?: string;
}

/** A link without the punctuation that follows it. A closing bracket stays
 * when it closes one inside the link, as in ".../wiki/Mercury_(planet)". */
function trimLink(raw: string): string {
  const count = (text: string, char: string) => text.split(char).length - 1;
  let link = raw;
  for (;;) {
    const last = link.slice(-1);
    const open = last === ")" ? "(" : last === "]" ? "[" : "";
    const loose = open
      ? count(link, last) > count(link, open)
      : /[.,!?;:'"]/.test(last);
    if (!loose) return link;
    link = link.slice(0, -1);
  }
}

/** Split a message into plain text and its web links. */
export function splitLinks(content: string): TextPart[] {
  const parts: TextPart[] = [];
  let last = 0;
  for (const match of content.matchAll(
    /https?:\/\/[^\s<>"]+|\bwww\.[a-z0-9-]+\.[a-z0-9][^\s<>"]*/gi,
  )) {
    const text = trimLink(match[0]);
    const url = /^www\./i.test(text) ? `https://${text}` : text;
    if (match.index > last) parts.push({ text: content.slice(last, match.index) });
    parts.push({ text, url });
    last = match.index + text.length;
  }
  if (last < content.length) parts.push({ text: content.slice(last) });
  return parts;
}
