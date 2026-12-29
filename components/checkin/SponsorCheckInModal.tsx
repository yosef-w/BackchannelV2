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

import { errorText } from "@/lib/apiError";
import { toMs } from "@/utils/serverTime";
import React, { useEffect, useMemo, useRef, useState } from "react";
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
  saveLocalCheckInStages,
} from "@/utils/checkInStageCache";
import { CheckInSheetShell } from "./CheckInSheetShell";
import { CheckInStack, type StackCardItem } from "./CheckInStack";
import {
  currentStageIndex,
  daysSince,
  isStale,
  lastCheckInTimes,
  referralsForPass,
  sortStaleFirst,
  type CardResult,
  type SessionResults,
} from "./checkInSession";
import type { Referral } from "../matches/matchesQueries";
import { useStagesAtOpen } from "./useStagesAtOpen";

interface Props {
  visible: boolean;
  onDismiss: () => void;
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

/** The referral a refused batch names as withdrawn or deleted. */
function goneReferral(err: unknown): string | null {
  const msg = err instanceof Error ? err.message : "";
  return msg.match(/^Referral (\S+) (?:is withdrawn|not found)/i)?.[1] ?? null;
}

function applicantName(r: Referral): string {
  const full = `${r.applicantFirstName || ""} ${r.applicantLastName || ""}`.trim();
  return full || "Applicant";
}

export function SponsorCheckInModal({
  visible,
  onDismiss,
  onSubmitted,
  focusReferralId,
}: Props) {
  const showToast = useToastStore((s) => s.showToast);

  // Session identity: remount the stack (fresh session state) each open.
  const [sessionKey, setSessionKey] = useState(0);
  // Answers not sent yet. A tapped notification closes this sheet, and they
  // shouldn't have to answer everyone again. Merged, not replaced: a pass on
  // one referral only reports that one.
  const draftRef = useRef<Record<string, { result: CardResult; at: number }>>({});
  useEffect(() => {
    if (visible) setSessionKey((k) => k + 1);
  }, [visible]);

  const { referrals, stages, failed, retry } = useStagesAtOpen(
    visible,
    "sponsor",
  );
  const items: StackCardItem[] = useMemo(() => {
    if (!referrals) return [];
    const active = referralsForPass(referrals, stages, focusReferralId);
    const times = lastCheckInTimes(referrals);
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
  }, [referrals, focusReferralId, stages]);

  // An answer from before the referral last moved is out of date.
  const waitingAnswers = (): SessionResults => {
    const times = lastCheckInTimes(referrals ?? []);
    return Object.fromEntries(
      Object.entries(draftRef.current)
        .filter(([id, { at }]) => toMs(times[id]) <= at)
        .map(([id, { result }]) => [id, result]),
    );
  };

  // Without every card's stage, "no change" would have to be a guess.
  const canBulk = items.every((i) => i.currentStageIndex !== undefined);

  const sheetState = failed
    ? ("failed" as const)
    : !referrals
    ? ("loading" as const)
    : items.length === 0
      ? ("empty" as const)
      : ("content" as const);

  return (
    <CheckInSheetShell
      visible={visible}
      onClose={onDismiss}
      state={sheetState}
      onRetry={retry}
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
          `Nothing is sent until you tap Send ${n} update${n === 1 ? "" : "s"}.`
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
          let toSubmit = mapped.slice(0, BATCH_LIMIT);
          const dropped = mapped.length - toSubmit.length;

          let res: Awaited<ReturnType<typeof submitSponsorBatchCheckIn>> | null = null;
          while (!res) {
            try {
              res = await submitSponsorBatchCheckIn(toSubmit);
            } catch (err) {
              // One referral withdrawn since the sheet opened refuses the
              // whole batch, every time: leave it out and send the rest.
              const gone = goneReferral(err);
              if (gone && toSubmit.some((u) => u.referral_id === gone)) {
                toSubmit = toSubmit.filter((u) => u.referral_id !== gone);
                delete draftRef.current[gone];
                if (toSubmit.length > 0) continue;
                onSubmitted?.();
                showToast(
                  "That referral isn't active anymore, so there was nothing to update.",
                  "info",
                );
                return;
              }
              const msg = err instanceof Error ? err.message : String(err);
              trackCheckInFailed({ role: "sponsor", reason: msg || "unknown" });
              showToast(
                errorText(err, "Couldn't send those updates. Your answers are kept, so try again in a bit."),
                "error",
              );
              throw err; // stay on the recap so nothing is lost
            }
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
          if (shortBy <= 0) {
            for (const u of toSubmit) delete draftRef.current[u.referral_id];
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
        draft={waitingAnswers()}
        onDraftChange={(results) => {
          for (const [id, result] of Object.entries(results)) {
            if (result && draftRef.current[id]?.result !== result) {
              draftRef.current[id] = { result, at: Date.now() };
            }
          }
        }}
      />
    </CheckInSheetShell>
  );
}
