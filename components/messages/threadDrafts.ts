// Unsent text, per conversation. It lives outside ThreadScreen because a send
// can fail after the person has left the thread, and the text has to be there
// when they come back. In memory only.

import { create } from "zustand";

interface ThreadDraftState {
  drafts: Record<string, string>;
  setDraft: (key: string, text: string) => void;
}

/** Keyed by person too: two accounts used on one phone can share a thread. */
export const draftKey = (userId: string | null, conversationId: string) =>
  `${userId ?? ""}|${conversationId}`;

export const useThreadDrafts = create<ThreadDraftState>((set) => ({
  drafts: {},
  setDraft: (key, text) =>
    set((state) => {
      const { [key]: _old, ...rest } = state.drafts;
      return { drafts: text ? { ...rest, [key]: text } : rest };
    }),
}));
