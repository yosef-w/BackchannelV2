// deckOrder — the sponsor's deck, people who asked first (2026-12, "one
// card, two sides"; docs/HOME_DECK.md).
//
// A sponsor's time is the scarce thing. The people who asked for their
// referral on this role come first; the ones we think fit come after, past
// a divider that says so ("That's everyone who asked for Product Designer").
// The order is stable inside each group, so the server's ranking still
// decides who leads within "asked" and within "suggested".

/** True when this applicant asked for the sponsor's referral on the role. */
export function hasAsked(card: unknown): boolean {
  return !!card && (card as { HAS_LIKED_JOB?: unknown }).HAS_LIKED_JOB === true;
}

/** Stable sort: asked first, then everyone else, each in server order. */
export function askedFirst<T>(cards: T[]): T[] {
  const asked: T[] = [];
  const rest: T[] = [];
  for (const c of cards) (hasAsked(c) ? asked : rest).push(c);
  return asked.length === 0 || rest.length === 0 ? cards : [...asked, ...rest];
}

/**
 * Should the divider show in front of the card at `index`? Only at the first
 * suggested card that follows at least one asked card, and only once per
 * deck (the caller remembers it was passed).
 */
export function isDividerAt<T>(cards: T[], index: number): boolean {
  if (index <= 0 || index >= cards.length) return false;
  return !hasAsked(cards[index]) && hasAsked(cards[index - 1]);
}

/** How many suggested cards follow the divider. */
export function suggestedCount<T>(cards: T[]): number {
  return cards.filter((c) => !hasAsked(c)).length;
}

/**
 * The role to open on. A role remembered from last time keeps its place
 * unless nobody is waiting on it and somebody is waiting on another role —
 * then the sponsor lands where the work is. Ties go to the first role in the
 * list (the server sends the newest first).
 */
export function roleToOpen(
  roles: { jobId: string; waiting: number }[],
  remembered: string | null,
): string | null {
  if (roles.length === 0) return remembered;
  const busiest = roles.reduce((best, r) => (r.waiting > best.waiting ? r : best), roles[0]);
  if (!remembered) return busiest.jobId;
  const current = roles.find((r) => r.jobId === remembered);
  if (!current) return busiest.jobId;
  if (current.waiting === 0 && busiest.waiting > 0) return busiest.jobId;
  return remembered;
}
