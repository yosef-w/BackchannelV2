// Paging the conversation list. The server's `total_count` is only the size
// of the page it just sent (BACKEND_CHANGES_NEEDED §AH 12), so it can't say
// whether older conversations exist.

import { getConversations, type ConversationRow } from "@/lib/api";

export const CONVERSATIONS_PAGE = 20;
/** The server's own cap on one page. */
const SERVER_MAX = 200;

/** The real total travels on each row, under a name nothing documents. */
type CountedRow = ConversationRow & { _TOTAL_COUNT?: number };

/** `count` conversations from `offset`, newest activity first. */
export async function fetchConversationRows(
  offset: number,
  count: number,
): Promise<{ rows: ConversationRow[]; hasMore: boolean }> {
  const byId = new Map<string, ConversationRow>();
  let next = offset;
  let hasMore = true;
  while (hasMore && next < offset + count) {
    const limit = Math.min(SERVER_MAX, offset + count - next);
    const page: CountedRow[] =
      (await getConversations({ limit, offset: next })).conversations || [];
    for (const row of page) byId.set(row.CONVERSATION_ID, row);
    next += page.length;
    // A short page is the end. A full one may be too, when the total says so.
    const total = Number(page[0]?._TOTAL_COUNT) || Infinity;
    hasMore = page.length === limit && next < total;
  }
  return { rows: [...byId.values()], hasMore };
}
