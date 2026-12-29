// The server marks every incoming message unread, even one that arrived while
// its thread was on screen; only a history read clears the flag.

import { getConversationMessages } from "@/lib/api";

const inFlight = new Set<Promise<unknown>>();

/** How long a list load waits for mark-reads: a stuck one can't block it. */
const SETTLE_MS = 5000;

/** Tell the server this conversation has been read up to now. */
export function markThreadRead(conversationId: string): Promise<void> {
  const request: Promise<void> = getConversationMessages(conversationId, {
    limit: 1,
  }).then(() => {});
  inFlight.add(request);
  const done = () => inFlight.delete(request);
  request.then(done, done);
  return request;
}

/** Resolves once no mark-read is on its way, so a list fetched next can't
 * still call a just-read thread unread. */
export async function readsSettled(): Promise<void> {
  if (inFlight.size === 0) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([
    Promise.allSettled([...inFlight]),
    new Promise((resolve) => (timer = setTimeout(resolve, SETTLE_MS))),
  ]);
  clearTimeout(timer);
}
