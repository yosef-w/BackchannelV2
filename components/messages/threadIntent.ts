// threadIntent — one-shot instructions for the next thread to open.
//
// The Referrals tab's Up next card finishes the job it names: "Say hi"
// opens the thread with the opener already in the composer, "Refer Maya"
// opens it with the referral flow up. The card can't reach into the thread
// (MessagesView owns it), so it leaves the intent here and ThreadScreen
// takes it on mount. Keyed by conversation id, so an intent can never land
// in the wrong thread, and it expires so a thread opened much later doesn't
// surprise anyone.

export interface ThreadIntent {
  /** Text to put in an empty composer. */
  draft?: string;
  /** Open the referral flow (sponsor, not yet referred). */
  openReferral?: boolean;
}

const TTL_MS = 60_000;
let pending: (ThreadIntent & { conversationId: string; at: number }) | null =
  null;

export function setThreadIntent(conversationId: string, intent: ThreadIntent) {
  pending = { ...intent, conversationId, at: Date.now() };
}

/** Take (and clear) the intent for this conversation, if there is one. */
export function takeThreadIntent(conversationId: string): ThreadIntent | null {
  if (!pending || pending.conversationId !== conversationId) return null;
  const fresh = Date.now() - pending.at <= TTL_MS;
  const { draft, openReferral } = pending;
  pending = null;
  return fresh ? { draft, openReferral } : null;
}
