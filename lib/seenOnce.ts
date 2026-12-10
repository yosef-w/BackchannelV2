/**
 * Session memory for entrance animations.
 *
 * The tab screens unmount on blur (see app/(tabs)/*.tsx), so a mount-time
 * `entering=` animation replays on every visit — even when the content is
 * cached and identical. Played again on each visit, a cascade of fading rows
 * reads as the screen reloading. Hold one of these at module scope: an item
 * makes its entrance the first time it shows this session, and a return
 * visit paints it in place. Anything genuinely new still animates in.
 */
export interface SeenOnce {
  /** True if `key` hasn't been marked seen yet this session. */
  isNew(key: string): boolean;
  /** Record that these keys have been shown. Call after commit. */
  markSeen(keys: Iterable<string>): void;
  /** Forget everything (tests; a fresh session). */
  reset(): void;
}

export function createSeenOnce(): SeenOnce {
  const seen = new Set<string>();
  return {
    isNew: (key) => !seen.has(key),
    markSeen: (keys) => {
      for (const key of keys) seen.add(key);
    },
    reset: () => seen.clear(),
  };
}
