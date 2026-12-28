/**
 * SponsorCheckInModal — the sponsor's referral triage, rebuilt on the
 * CheckInStack card engine (one candidate per card, tappable StageTrack,
 * Skip, recap) in place of the old inline-chips batch list.
 *
 * Accumulate mode: answers collect across cards and submit ONCE from the
 * recap via the existing batch endpoint (POST /api/referrals/checkin/batch/,
 * 50-update cap). Behavioral improvement over the old sheet: every explicit
 * answer is submitted — including "Referred" ("still in pipeline, no
 * movement") — where the old sheet only sent stages that *changed* from the
 * default, meaning a no-movement confirmation never refreshed the stale
 * tracking. Skipped cards send nothing, exactly as before.
 */

import React, { useEffect, useMemo, useState } from "react";
import {
  trackCheckInFailed,
  trackSponsorBatchCheckInSubmitted,
} from "@/lib/analytics/mixpanel";
import {
  SPONSOR_CHECKIN_STAGES,
  SponsorCheckInStage,
  submitSponsorBatchCheckIn,
} from "@/lib/api";
import { useToastStore } from "@/stores/useToastStore";
import {
  getLocalCheckInTimes,
  saveLocalCheckInStages,
} from "@/utils/checkInStageCache";
import { CheckInSheetShell } from "./CheckInSheetShell";
import { CheckInStack, type StackCardItem } from "./CheckInStack";
import {
  currentStageIndex,
  daysSince,
  isStale,
  latestCheckInTimes,
  referralsForPass,
  sortStaleFirst,
} from "./checkInSession";
import { useStagesAtOpen } from "./useStagesAtOpen";

export interface SponsorCheckInReferral {
  referralId: string;
  applicantFirstName: string | null;
  applicantLastName: string | null;
  jobTitle: string | null;
  jobCompany: string | null;
  status: string; // "REFERRED" | "WITHDRAWN" | ...
  createdAt: string;
}

interface Props {
  visible: boolean;
  onDismiss: () => void;
  /** All referrals submitted by this sponsor — withdrawn ones are filtered out internally. */
  referrals: SponsorCheckInReferral[];
  /** Optional: surface the loading state while parent is fetching referrals. */
  loading?: boolean;
  /**
   * Fired right after a batch check-in successfully submits. This modal is
   * opened from a global header icon, decoupled from the Matches screen's
   * own data — without this, submitting while sitting on Matches wouldn't
   * refresh its (React Query-cached) pipeline list to show the new stages.
   */
  onSubmitted?: () => void;
  /**
   * Open on just this referral — a row's or a thread's "Update". Falls
   * back to the full stack if it isn't among the active referrals.
   */
  focusReferralId?: string | null;
}

/** Pipeline stages (in order); "No Longer Active" is the terminal exit. */
const TIMELINE_STAGES: SponsorCheckInStage[] = SPONSOR_CHECKIN_STAGES.filter(
  (s) => s !== "No Longer Active",
);
const TERMINAL_STAGE: SponsorCheckInStage = "No Longer Active";

/** Backend caps each batch request at 50 updates. We cap at the same number. */
const BATCH_LIMIT = 50;

function applicantName(r: SponsorCheckInReferral): string {
  const full = `${r.applicantFirstName || ""} ${r.applicantLastName || ""}`.trim();
  return full || "Applicant";
}

export function SponsorCheckInModal({
  visible,
  onDismiss,
  referrals,
  loading = false,
  onSubmitted,
  focusReferralId,
}: Props) {
  const showToast = useToastStore((s) => s.showToast);

  const [checkInTimes, setCheckInTimes] = useState<Record<string, string>>({});
  useEffect(() => {
    if (visible) getLocalCheckInTimes().then(setCheckInTimes);
  }, [visible]);

  // Session identity: remount the stack (fresh session state) each open.
  const [sessionKey, setSessionKey] = useState(0);
  useEffect(() => {
    if (visible) setSessionKey((k) => k + 1);
  }, [visible]);

  const stages = useStagesAtOpen(visible, "sponsor");
  const items: StackCardItem[] = useMemo(() => {
    if (!stages) return [];
    const active = referralsForPass(referrals, stages, focusReferralId);
    const times = latestCheckInTimes(checkInTimes, stages);
    return sortStaleFirst(active, times).map((r) => {
      const d = daysSince(r.createdAt);
      const when =
        d === null
          ? ""
          : d === 0
            ? " · referred today"
            : ` · referred ${d} day${d === 1 ? "" : "s"} ago`;
      const role = r.jobTitle || "Role";
      const at = r.jobCompany ? ` at ${r.jobCompany}` : "";
      return {
        id: r.referralId,
        heading: applicantName(r),
        subheading: `${role}${at}`,
        meta: `You referred them${when}`,
        stale: isStale(r, times),
        currentStageIndex: currentStageIndex(
          TIMELINE_STAGES,
          stages[r.referralId],
        ),
      };
    });
  }, [referrals, checkInTimes, focusReferralId, stages]);

  // Without every card's stage, "no change" would have to be a guess.
  const canBulk = items.every((i) => i.currentStageIndex !== undefined);

  const sheetState = loading || !stages
    ? ("loading" as const)
    : items.length === 0
      ? ("empty" as const)
      : ("content" as const);

  return (
    <CheckInSheetShell
      visible={visible}
      onClose={onDismiss}
      state={sheetState}
      heightFraction={0.78}
      loadingText="Loading your referrals…"
      emptyTitle="No active referrals"
      emptyText="Nothing to update right now. When you refer someone, you can track and update their progress here."
    >
      <CheckInStack
        key={sessionKey}
        items={items}
        stages={TIMELINE_STAGES}
        terminalLabel={TERMINAL_STAGE}
        recapSubtitle={(n) =>
          n === 1
            ? "1 pipeline update ready to send."
            : `${n} pipeline updates ready to send.`
        }
        finalizeLabel={(n) =>
          n === 1 ? "Send 1 update" : `Send ${n} updates`
        }
        // One-tap "no movement" for the whole remaining pass. Every card keeps
        // the stage it's at.
        bulkAction={
          canBulk
            ? {
                label: (n) =>
                  n === 1
                    ? "Mark 1 remaining as still in pipeline"
                    : `Mark ${n} remaining as still in pipeline`,
                stageIndex: 0,
              }
            : undefined
        }
        onFinalize={async (updates) => {
          // Backend rejects > 50 updates per call. Slice to the limit and
          // surface a toast if any changes were dropped (they'll be stale
          // again next pass).
          const mapped = updates.map((u) => ({
            referral_id: u.id,
            stage: u.terminal
              ? TERMINAL_STAGE
              : TIMELINE_STAGES[u.stageIndex],
          }));
          const toSubmit = mapped.slice(0, BATCH_LIMIT);
          const dropped = mapped.length - toSubmit.length;

          let res: { checkin_ids: string[]; count: number; message: string };
          try {
            res = await submitSponsorBatchCheckIn(toSubmit);
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            trackCheckInFailed({ role: "sponsor", reason: msg || "unknown" });
            showToast(msg || "Failed to save updates. Try again.", "error");
            throw err; // stay on the recap so nothing is lost
          }

          // The endpoint can partially apply a batch (e.g. one referral was
          // withdrawn by the applicant moments earlier) and reports how many
          // actually landed via `count` — it doesn't return here failed.
          // The response doesn't say WHICH updates landed, so when the count
          // comes back short we can't tell which of toSubmit to trust: caching
          // all of them locally would show stages the backend never recorded
          // (and they'd silently vanish once §N2 ships and the backend value
          // takes over), so we only mirror locally on a full match.
          const appliedCount =
            typeof res?.count === "number" ? res.count : toSubmit.length;
          const shortBy = toSubmit.length - appliedCount;
          trackSponsorBatchCheckInSubmitted({ updateCount: appliedCount });

          if (shortBy <= 0) {
            // Mirror locally so the Matches screen's pipeline timeline
            // reflects these updates immediately — see checkInStageCache.ts
            // for why this is necessary until the backend returns stages on
            // GET /api/referrals/.
            saveLocalCheckInStages(
              toSubmit.map((u) => ({ referralId: u.referral_id, stage: u.stage })),
            );
          }
          onSubmitted?.();

          // shortBy (the backend silently applying fewer than it was sent)
          // takes priority over the dropped-by-the-50-cap notice below —
          // these two conditions are independent and can co-occur (56
          // updates → 50 sent, backend only applies 48 of THOSE), and an
          // `else if` here used to let the dropped>0 branch win outright,
          // showing a plain success toast for a batch that actually failed
          // partway, with no error, no retry, and the sheet dismissing as
          // if everything had gone through.
          if (shortBy > 0) {
            trackCheckInFailed({
              role: "sponsor",
              reason: `partial batch: ${appliedCount}/${toSubmit.length} applied`,
            });
            const droppedNote =
              dropped > 0
                ? ` (${dropped} more weren't sent this pass either and will need a second pass regardless.)`
                : "";
            showToast(
              (appliedCount === 0
                ? "None of those updates went through. Try again."
                : `Only ${appliedCount} of ${toSubmit.length} updates went through. Try again to finish the rest.`) +
                droppedNote,
              "error",
            );
            // Stay on the recap (like a hard failure above) instead of
            // dismissing — the batch endpoint sets stages rather than
            // diffing them, so re-sending the ones that already landed is a
            // harmless no-op, and this is the only way to retry the ones
            // that didn't.
            throw new Error("Partial batch check-in");
          } else if (dropped > 0) {
            showToast(
              `Updated ${appliedCount} referrals; ${dropped} more will need a second pass.`,
              "success",
            );
          }
        }}
        onDone={onDismiss}
      />
    </CheckInSheetShell>
  );
}
