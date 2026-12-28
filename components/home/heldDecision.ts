// heldDecision — gates that remember (2026-12; docs/HOME_DECK.md).
//
// When a gate stops an accept (an applicant's profile isn't finished, a
// sponsor's work email isn't verified), we used to drop the decision: they
// went off to fix it and had to find the card again. Now the decision is
// held here and HomeView sends it the moment the gate clears ("Your interest
// in Stripe went out."). One at a time, the latest wins. Module-level, so
// it survives HomeView unmounting while they're on the Profile tab; not
// persisted, so a cold start forgets it (better than sending something
// days later that they no longer remember choosing).

export type HeldDecision =
  | {
      kind: "interest";
      jobId: string;
      /** The company (or title), for the toast: "Your interest in Stripe went out." */
      label: string;
      /** No sponsor on the role yet: the held decision is an ask, not a like. */
      ask: boolean;
      /** Sponsor user id, for "Say hi" if the like turns into a match. */
      sponsorUserId?: string;
    }
  | { kind: "connect"; applicantUserId: string; jobId: string | null; name: string };

let held: HeldDecision | null = null;

export function holdDecision(d: HeldDecision): void {
  held = d;
}

export function peekHeldDecision(): HeldDecision | null {
  return held;
}

/** Returns the held decision and clears it, so it can only be sent once. */
export function takeHeldDecision(kind: HeldDecision["kind"]): HeldDecision | null {
  if (!held || held.kind !== kind) return null;
  const d = held;
  held = null;
  return d;
}

/**
 * The person has since passed on (or reported) this card, so what they held
 * for it must never go out. `itemId` is a job id for applicants, an applicant
 * user id for sponsors.
 */
export function dropHeldDecisionFor(itemId: string, jobId?: string | null): void {
  if (!held) return;
  const same =
    held.kind === "interest"
      ? held.jobId === itemId
      : held.applicantUserId === itemId &&
        (jobId === undefined || held.jobId === jobId);
  if (same) held = null;
}

/** Signing out: the next account must never send this one's decision. */
export function clearHeldDecision(): void {
  held = null;
}
