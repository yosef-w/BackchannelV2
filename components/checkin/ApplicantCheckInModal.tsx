/**
 * ApplicantCheckInModal — the applicant's referral check-in, rebuilt on the
 * CheckInStack card engine (one referral per card, tappable StageTrack,
 * Skip, recap exit) in place of the old timeline-display + radio-list form.
 *
 * This file is now a thin role config: it maps referrals into stack cards
 * (stale-first) and wires the per-card submit to the SAME pipeline as
 * before — submitApplicantCheckIn per referral (the sponsor is notified per
 * update), Mixpanel tracking, the local stage/time mirror, and the
 * onSubmitted cache invalidation.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  trackApplicantCheckInSubmitted,
  trackCheckInFailed,
} from "@/lib/analytics/mixpanel";
import {
  ApplicantCheckInStage,
  submitApplicantCheckIn,
} from "@/lib/api";
import { useToastStore } from "@/stores/useToastStore";
import { AFTER_SHEET_MS, useBrandMoments, type HiredInfo } from "@/lib/brandMoments";
import {
  getLocalCheckInTimes,
  saveLocalCheckInStage,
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

export interface CheckInReferral {
  referralId: string;
  jobTitle: string | null;
  jobCompany: string | null;
  sponsorFirstName: string | null;
  sponsorLastName: string | null;
  status: string; // "REFERRED" | "WITHDRAWN" | ...
  createdAt: string;
}

interface Props {
  visible: boolean;
  onDismiss: () => void;
  /** All referrals the applicant has — withdrawn ones are filtered out internally. */
  referrals: CheckInReferral[];
  /** Optional: surface the loading state while parent is fetching referrals. */
  loading?: boolean;
  /**
   * Fired right after a check-in successfully submits. This modal is opened
   * from a global header icon, decoupled from the Matches screen's own data
   * — without this, submitting a check-in while sitting on Matches wouldn't
   * refresh its (React Query-cached) pipeline list to show the new stage.
   */
  onSubmitted?: () => void;
  /**
   * Open on just this referral — a row's or a thread's "Update". Falls
   * back to the full stack if it isn't among the active referrals.
   */
  focusReferralId?: string | null;
}

/** Visual pipeline stages (in order). The terminal "Didn't move forward"
 * is the StageTrack's separate exit affordance, not a node. */
const TIMELINE_STAGES: ApplicantCheckInStage[] = [
  "Referred",
  "Recruiter Screen",
  "HM Interview",
  "Final Round",
  "Offer",
  "Hired",
];

const TERMINAL_STAGE: ApplicantCheckInStage = "Didn't move forward";

function sponsorName(r: CheckInReferral): string {
  const full = `${r.sponsorFirstName || ""} ${r.sponsorLastName || ""}`.trim();
  return full || "your sponsor";
}

export function ApplicantCheckInModal({
  visible,
  onDismiss,
  referrals,
  loading = false,
  onSubmitted,
  focusReferralId,
}: Props) {
  const showToast = useToastStore((s) => s.showToast);
  const showHired = useBrandMoments((s) => s.showHired);

  // Checking in as Hired earns the full-screen door moment, shown once
  // this sheet has closed (two modals can't overlap on iOS).
  const hiredRef = useRef<HiredInfo | null>(null);
  const close = useCallback(() => {
    const hired = hiredRef.current;
    hiredRef.current = null;
    onDismiss();
    if (hired) setTimeout(() => showHired(hired), AFTER_SHEET_MS);
  }, [onDismiss, showHired]);

  // Last locally-submitted check-in per referral — drives stale-first
  // ordering and the per-card "needs an update" tag.
  const [checkInTimes, setCheckInTimes] = useState<Record<string, string>>({});
  useEffect(() => {
    if (visible) getLocalCheckInTimes().then(setCheckInTimes);
  }, [visible]);

  // Session identity: remount the stack (fresh session state) each open.
  const [sessionKey, setSessionKey] = useState(0);
  useEffect(() => {
    if (visible) setSessionKey((k) => k + 1);
  }, [visible]);

  const stages = useStagesAtOpen(visible, "applicant");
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
      return {
        id: r.referralId,
        heading: r.jobCompany || "Company",
        subheading: r.jobTitle || "Referred role",
        meta: `via ${sponsorName(r)}${when}`,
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
      onClose={close}
      state={sheetState}
      heightFraction={0.78}
      loadingText="Loading your referrals…"
      emptyTitle="No active referrals"
      emptyText="You don't have any active referrals to update right now. Once a sponsor refers you, your pipeline will show up here."
    >
      <CheckInStack
        key={sessionKey}
        items={items}
        stages={TIMELINE_STAGES}
        terminalLabel={TERMINAL_STAGE}
        noteEnabled
        notePlaceholder="Add a note for your sponsor (optional)"
        recapSubtitle={(n) =>
          n === 1
            ? "Your sponsor will be notified of your progress."
            : `${n} updates sent. Your sponsors will be notified.`
        }
        // The most common answer by far — lets a 10-referral pass finish in
        // one tap from the overview. Every card keeps the stage it's at.
        bulkAction={
          canBulk
            ? {
                label: (n) =>
                  n === 1
                    ? "Mark 1 remaining as still waiting"
                    : `Mark ${n} remaining as still waiting`,
                stageIndex: 0,
              }
            : undefined
        }
        onSubmitCard={async (item, selection) => {
          const stage: ApplicantCheckInStage = selection.terminal
            ? TERMINAL_STAGE
            : TIMELINE_STAGES[selection.stageIndex];
          try {
            await submitApplicantCheckIn(item.id, stage, selection.note);
          } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            trackCheckInFailed({ role: "applicant", reason: msg || "unknown" });
            showToast(msg || "Failed to submit check-in. Try again.", "error");
            throw err; // keep the card open
          }
          trackApplicantCheckInSubmitted({
            referralId: item.id,
            stage,
            hasNote: selection.note.length > 0,
          });
          // Mirror locally so the Matches screen's pipeline timeline reflects
          // this update immediately — see checkInStageCache.ts for why this
          // is necessary until the backend returns stages on GET /api/referrals/.
          saveLocalCheckInStage(item.id, stage);
          if (stage === "Hired") {
            const r = referrals.find((x) => x.referralId === item.id);
            hiredRef.current = {
              role: r?.jobTitle ?? null,
              company: r?.jobCompany ?? null,
              sponsorFirstName: r?.sponsorFirstName ?? null,
            };
          }
          onSubmitted?.();
        }}
        onDone={close}
      />
    </CheckInSheetShell>
  );
}
