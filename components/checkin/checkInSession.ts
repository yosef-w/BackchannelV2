// Pure session logic for the check-in stack — ordering, progress
// bookkeeping, and the recap summary. Extracted from the UI so the rules
// both role sheets share are unit-testable without render or storage mocks.

import { stageInfo, toMs } from "../referrals/referralRows";

/** Same "needs an update" window as the header badge / Matches nudge. */
export const STALE_MS = 7 * 24 * 60 * 60 * 1000;

export interface SortableReferral {
  referralId: string;
  createdAt: string;
}

/** Whole days since an ISO timestamp, or null when unparseable. */
export function daysSince(iso: string, now: number = Date.now()): number | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  if (isNaN(t)) return null;
  return Math.max(0, Math.floor((now - t) / (24 * 60 * 60 * 1000)));
}

/**
 * A referral "needs an update" when it's 7+ days old AND this device hasn't
 * submitted a check-in for it within the last 7 days — identical rule to
 * the header badge and the Matches nudge banner, so every surface agrees.
 */
export function isStale(
  referral: SortableReferral,
  checkInTimes: Record<string, string>,
  now: number = Date.now(),
): boolean {
  const created = Date.parse(referral.createdAt || "");
  if (isNaN(created) || created > now - STALE_MS) return false;
  const lastCheckIn = Date.parse(checkInTimes[referral.referralId] || "");
  return isNaN(lastCheckIn) || lastCheckIn <= now - STALE_MS;
}

/**
 * Session order: referrals needing an update first (oldest first within
 * each group) — the user opened this sheet because something needs
 * attention, so that something leads.
 */
export function sortStaleFirst<T extends SortableReferral>(
  referrals: T[],
  checkInTimes: Record<string, string>,
  now: number = Date.now(),
): T[] {
  return [...referrals].sort((a, b) => {
    const staleDiff =
      Number(isStale(b, checkInTimes, now)) -
      Number(isStale(a, checkInTimes, now));
    if (staleDiff !== 0) return staleDiff;
    return (
      (Date.parse(a.createdAt || "") || 0) -
      (Date.parse(b.createdAt || "") || 0)
    );
  });
}

/** The latest stage either side has reported on a referral. */
export interface ReportedStage {
  stage: string | null;
  updatedAt: string | null;
}

/**
 * The referrals a check-in pass covers. Withdrawn ones never; finished ones
 * (hired, or ended) only when the person opened that exact referral, so a
 * pass can't quietly reopen something that's over.
 */
export function referralsForPass<T extends { referralId: string; status: string }>(
  referrals: T[],
  stages: Record<string, ReportedStage>,
  focusReferralId?: string | null,
): T[] {
  const live = referrals.filter(
    (r) => (r.status || "").toUpperCase() !== "WITHDRAWN",
  );
  const focused = focusReferralId
    ? live.filter((r) => r.referralId === focusReferralId)
    : [];
  if (focused.length) return focused;
  return live.filter(
    (r) =>
      !stageInfo({
        status: r.status,
        checkInStage: stages[r.referralId]?.stage,
      }).closed,
  );
}

/** Last update per referral from either side: this device's own times,
 * overtaken by the server's when those are newer. */
export function latestCheckInTimes(
  localTimes: Record<string, string>,
  stages: Record<string, ReportedStage>,
): Record<string, string> {
  const times = { ...localTimes };
  for (const [id, { updatedAt }] of Object.entries(stages)) {
    const server = toMs(updatedAt);
    if (server > toMs(times[id])) times[id] = new Date(server).toISOString();
  }
  return times;
}

/** Where a referral sits on the track. Undefined when it isn't on it
 * (an ending) or the stage is unknown. */
export function currentStageIndex(
  timeline: readonly string[],
  reported: ReportedStage | undefined,
): number | undefined {
  if (!reported) return undefined;
  const i = timeline.indexOf(reported.stage || "Referred");
  return i >= 0 ? i : undefined;
}

export type CardResult =
  | { kind: "updated"; stageIndex: number; terminal: boolean }
  | { kind: "skipped" };

export type SessionResults = Record<string, CardResult | undefined>;

/**
 * The next card index without a result, searching forward from `after`
 * (exclusive) and wrapping to the start — so skipped cards come back around
 * at the end of the pass. Null when every card has been handled.
 */
export function nextPendingIndex(
  ids: string[],
  results: SessionResults,
  after: number,
): number | null {
  const n = ids.length;
  for (let step = 1; step <= n; step++) {
    const idx = (after + step) % n;
    if (!results[ids[idx]]) return idx;
  }
  return null;
}

export interface SessionSummary {
  updated: number;
  skipped: number;
  total: number;
}

export function summarize(
  ids: string[],
  results: SessionResults,
): SessionSummary {
  let updated = 0;
  let skipped = 0;
  for (const id of ids) {
    const r = results[id];
    if (r?.kind === "updated") updated++;
    else if (r?.kind === "skipped") skipped++;
  }
  return { updated, skipped, total: ids.length };
}
