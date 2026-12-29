import { trackReferralWithdrawn } from "@/lib/analytics/mixpanel";
import { withdrawReferral } from "@/lib/api";
import { useToastStore } from "@/stores/useToastStore";
import { getRelativeTime } from "@/utils/relativeTime";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import React, { useState } from "react";
import { Modal, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { Colors, Fonts } from "@/constants/theme";
import { hitSlopTo44 } from "@/lib/responsive";
import {
  checkInHistoryQuery,
  matchesScreenKeys,
  referralsQuery,
  type Referral,
} from "../matches/matchesQueries";
import { ReferralDetailModal } from "../matches/ReferralDetailModal";
import { SponsorReferralDetailModal } from "../matches/SponsorReferralDetailModal";
import { WithdrawReferralModal } from "../matches/WithdrawReferralModal";
import { ReferralStageBar } from "./ReferralStageBar";
import {
  findReferralFor,
  otherFirstName,
  stageInfo,
  type ReferralRole,
  type StageInfo,
} from "./referralRows";

interface ThreadStatusCardProps {
  role: ReferralRole;
  jobId: string;
  otherUserId: string;
  otherName: string;
  /** The sponsor referred in this session and the list hasn't refetched
   * yet — show "Submitted" instead of flashing back to "Matched". */
  referredLocally: boolean;
  onUpdateStatus: (referralId: string) => void;
  /** The sponsor withdrew from here — lets the thread header drop its
   * "Referred" state without waiting for a refetch. */
  onWithdrawn?: () => void;
}

const when = (iso?: string | null) => {
  const rel = iso ? getRelativeTime(iso) : "";
  return rel === "Today" || rel === "Yesterday" ? rel.toLowerCase() : rel;
};

/**
 * The conversation's status strip: where this referral stands, who last
 * moved it, and the one next action. Sits under the role strip at the top
 * of every Referrals-tab thread — the thread IS the referral now, so its
 * status lives with it instead of on a separate tab.
 *
 * Reads the shared referrals cache (the same entry the list uses, so the
 * two can never disagree) plus that referral's check-in timeline for the
 * "updated by" line. Renders nothing it doesn't know: no referral yet just
 * says what comes next.
 */
export function ThreadStatusCard({
  role,
  jobId,
  otherUserId,
  otherName,
  referredLocally,
  onUpdateStatus,
  onWithdrawn,
}: ThreadStatusCardProps) {
  const queryClient = useQueryClient();
  const showToast = useToastStore((s) => s.showToast);
  const { data: referrals = [] } = useQuery(referralsQuery(role));
  const referral = findReferralFor(referrals, role, jobId, otherUserId);
  const live =
    !!referral && (referral.status || "").toUpperCase() === "REFERRED";
  const { data: history = [] } = useQuery(
    checkInHistoryQuery(live ? referral?.referralId : null),
  );

  const [detailOpen, setDetailOpen] = useState(false);
  const [confirmWithdraw, setConfirmWithdraw] = useState<Referral | null>(null);
  const [withdrawing, setWithdrawing] = useState(false);

  const first = otherFirstName(otherName || "");
  const stage: StageInfo =
    !referral && referredLocally
      ? { step: 1, label: "Referred", tone: "on", closed: false }
      : stageInfo(referral);

  // ── The one line under the bar ──────────────────────────────────────────
  let line: React.ReactNode;
  if (!referral) {
    line = referredLocally ? (
      <Text style={styles.lineMuted}>
        <Text style={styles.lineStrong}>Referred</Text> · just now
      </Text>
    ) : (
      <Text style={styles.lineMuted}>
        {role === "applicant"
          ? `Next step: ${first} refers you`
          : `Refer ${first} when you're ready`}
      </Text>
    );
  } else {
    const latest = history[0];
    const byYou =
      latest && latest.role.toLowerCase() === role ? "you" : first;
    const detail = latest
      ? `updated by ${byYou} ${when(latest.createdAt)}`
      : role === "applicant"
        ? `${first} referred you ${when(referral.createdAt)}`
        : `you referred ${first} ${when(referral.createdAt)}`;
    line = (
      <Text style={styles.lineMuted} numberOfLines={2}>
        <Text style={styles.lineStrong}>{stage.label}</Text>
        {detail.trim() ? ` · ${detail}` : ""}
      </Text>
    );
  }

  const confirmWithdrawReferral = async (r: Referral) => {
    setWithdrawing(true);
    try {
      await withdrawReferral(r.referralId);
      trackReferralWithdrawn({ referralId: r.referralId });
      setConfirmWithdraw(null);
      onWithdrawn?.();
      showToast("Referral withdrawn.", "success");
      queryClient.invalidateQueries({ queryKey: matchesScreenKeys.root });
    } catch {
      showToast("Something went wrong. Your referral is still active.", "error");
    } finally {
      setWithdrawing(false);
    }
  };

  return (
    <View style={styles.strip}>
      <ReferralStageBar stage={stage} variant="full" />
      <View style={styles.footer}>
        <View style={styles.lineWrap}>{line}</View>
        {referral && (
          <TouchableOpacity
            onPress={() => setDetailOpen(true)}
            hitSlop={hitSlopTo44(56, 24)}
            accessibilityRole="button"
            accessibilityLabel="Referral details"
          >
            <Text style={styles.link}>Details</Text>
          </TouchableOpacity>
        )}
        {live && referral && (
          <TouchableOpacity
            style={styles.pill}
            onPress={() => onUpdateStatus(referral.referralId)}
            hitSlop={hitSlopTo44(70, 28)}
            accessibilityRole="button"
            accessibilityLabel="Update referral status"
          >
            <Text style={styles.pillText}>Update</Text>
          </TouchableOpacity>
        )}
      </View>

      {/* Details — the same sheets the list's long-press opens. For a
          sponsor it's the permanent referral packet, with withdraw. */}
      <Modal
        visible={detailOpen && !!referral}
        onRequestClose={() => setDetailOpen(false)}
        transparent
        animationType="none"
        supportedOrientations={["portrait", "landscape"]}
      >
        {role === "sponsor" ? (
          <SponsorReferralDetailModal
            referral={detailOpen ? referral ?? null : null}
            onClose={() => setDetailOpen(false)}
            // Already in this conversation — "Message" just closes.
            onMessage={() => setDetailOpen(false)}
            onWithdraw={(r) => {
              setDetailOpen(false);
              // Let the detail sheet finish leaving before the confirm
              // presents (iOS queues a second sibling Modal).
              setTimeout(() => setConfirmWithdraw(r), 350);
            }}
          />
        ) : (
          <ReferralDetailModal
            referral={detailOpen ? referral ?? null : null}
            onClose={() => setDetailOpen(false)}
            onNavigateToMessages={() => setDetailOpen(false)}
          />
        )}
      </Modal>

      <Modal
        visible={!!confirmWithdraw}
        transparent
        animationType="none"
        onRequestClose={() => setConfirmWithdraw(null)}
      >
        <WithdrawReferralModal
          referral={confirmWithdraw}
          applicantName={otherName || "this applicant"}
          isProcessing={withdrawing}
          onCancel={() => setConfirmWithdraw(null)}
          onConfirm={confirmWithdrawReferral}
        />
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  // Flat strip on the paper under the role strip — the Docket ledger, not
  // a floating card.
  strip: {
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 11,
    backgroundColor: Colors.paper,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
    gap: 9,
  },
  footer: { flexDirection: "row", alignItems: "center", gap: 14 },
  lineWrap: { flex: 1, minWidth: 0 },
  lineMuted: { fontFamily: Fonts.sans, fontSize: 12.5, color: Colors.muted, lineHeight: 17 },
  lineStrong: { color: Colors.ink, fontFamily: Fonts.sansBold },
  link: {
    fontSize: 12.5,
    fontFamily: Fonts.sansBold,
    color: Colors.ink,
    textDecorationLine: "underline",
  },
  pill: {
    backgroundColor: Colors.ink,
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderRadius: 999,
  },
  pillText: {
    color: Colors.paper,
    fontSize: 12,
    fontFamily: Fonts.sansBold,
    letterSpacing: 0.6,
    textTransform: "uppercase",
  },
});
