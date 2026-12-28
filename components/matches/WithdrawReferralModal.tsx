import { BlurView } from "expo-blur";
import { AlertTriangle } from "@/components/ui/icons";
import React from "react";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { DismissibleSheet, SheetScrollView } from "../ui/DismissibleSheet";
import { BarFooter, canvasSheet, QuietAction } from "./JobSheetKit";
import type { Referral } from "./matchesQueries";
import { Colors, Fonts, Radii, Type } from "@/constants/theme";
import { useSheetMaxHeight } from "@/lib/responsive";

interface WithdrawReferralModalProps {
  /** The referral pending withdrawal confirmation, or null when closed. */
  referral: Referral | null;
  /** Resolved display name for the applicant being withdrawn — the caller
   * looks this up against its matches list (falls back to "this applicant"
   * if nothing is found), so this component doesn't need that list itself. */
  applicantName: string;
  isProcessing: boolean;
  /** The caller holds the withdrawal for a few seconds and shows Undo.
   * Leave off when it goes through right away. */
  canUndo?: boolean;
  onCancel: () => void;
  onConfirm: (referral: Referral) => void;
}

/**
 * Confirmation sheet for withdrawing a submitted referral. Extracted from
 * MatchesView as a self-contained modal (visible/data/callbacks in, no
 * shared animation or lazy-fetch state) — the same pattern already used by
 * ApplicantCheckInModal, SponsorCheckInModal, and ProfileCompletionModal.
 */
export function WithdrawReferralModal({
  referral,
  applicantName,
  isProcessing,
  canUndo = false,
  onCancel,
  onConfirm,
}: WithdrawReferralModalProps) {
  const sheetMaxHeight = useSheetMaxHeight();
  return (
    <View style={styles.modalOverlay}>
      <TouchableOpacity
        style={StyleSheet.absoluteFill}
        activeOpacity={1}
        onPress={onCancel}
      >
        <BlurView intensity={60} style={StyleSheet.absoluteFill} tint="dark" />
      </TouchableOpacity>

      <DismissibleSheet
        scrollDismiss
        fitsScreen
        onDismiss={onCancel}
        style={[styles.modalContent, canvasSheet, { maxHeight: sheetMaxHeight }]}
      >
        {referral && (
          <>
            <SheetScrollView>
            <View style={styles.withdrawIconCircle}>
              <AlertTriangle size={28} color={Colors.danger} strokeWidth={2.5} />
            </View>

            <Text style={styles.withdrawModalTitle}>Withdraw referral?</Text>
            <Text style={styles.withdrawModalSubtitle}>
              You&apos;re about to withdraw{" "}
              <Text style={styles.withdrawModalEmphasis}>
                {applicantName}
              </Text>
              {referral.jobTitle
                ? `'s referral for ${referral.jobTitle}.`
                : "'s referral."}
            </Text>

            <View style={styles.withdrawWarningCard}>
              {canUndo && (
                <View style={styles.withdrawWarningRow}>
                  <View style={styles.withdrawWarningDot} />
                  <Text style={styles.withdrawWarningText}>
                    You&apos;ll have a few seconds to undo this.
                  </Text>
                </View>
              )}
              <View style={styles.withdrawWarningRow}>
                <View style={styles.withdrawWarningDot} />
                <Text style={styles.withdrawWarningText}>
                  They&apos;ll see it as withdrawn in their Referrals.
                </Text>
              </View>
            </View>
            </SheetScrollView>
            {/* Destructive confirm: the SAFE path gets the primary pill;
                the destructive action is the quiet red text below it, so
                a reflexive tap keeps the referral. */}
            <BarFooter
              button={{
                label: "Keep referral",
                onPress: onCancel,
                disabled: isProcessing,
              }}
            >
              <QuietAction
                label="Yes, withdraw"
                destructive
                loading={isProcessing}
                onPress={() => onConfirm(referral)}
              />
            </BarFooter>
          </>
        )}
      </DismissibleSheet>
    </View>
  );
}

const styles = StyleSheet.create({
  modalOverlay: { flex: 1, justifyContent: "flex-end" },
  modalContent: {
    backgroundColor: Colors.paper,
    borderTopLeftRadius: Radii.xl,
    borderTopRightRadius: Radii.xl,
    // Same shell as sharedModalStyles.modalContent: the grabber hugs the
    // top edge at 12, not 28.
    paddingTop: 12,
    paddingHorizontal: 28,
    paddingBottom: 40,
  },
  withdrawIconCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: Colors.dangerLight,
    alignItems: "center",
    justifyContent: "center",
    alignSelf: "center",
    marginBottom: 18,
  },
  withdrawModalTitle: {
    ...Type.heading,
    color: Colors.ink,
    textAlign: "center",
    marginBottom: 10,
  },
  withdrawModalSubtitle: {
    fontSize: 14,
    color: Colors.body,
    textAlign: "center",
    lineHeight: 21,
    fontFamily: Fonts.sansMedium,
    marginBottom: 22,
    paddingHorizontal: 4,
  },
  withdrawModalEmphasis: {
    fontFamily: Fonts.sansBold,
    color: Colors.ink,
  },
  // Flat between hairlines; the red lives in the icon and the dots, not a box.
  withdrawWarningCard: {
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: Colors.border,
    paddingVertical: 14,
    marginBottom: 24,
    gap: 10,
  },
  withdrawWarningRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
  },
  withdrawWarningDot: {
    width: 5,
    height: 5,
    borderRadius: 3,
    backgroundColor: Colors.danger,
    marginTop: 7,
  },
  withdrawWarningText: {
    flex: 1,
    fontSize: 13,
    color: Colors.danger,
    lineHeight: 19,
    fontFamily: Fonts.sansSemiBold,
  },
});
