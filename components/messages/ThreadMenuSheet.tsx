import { REFERRALS_TAB_ENABLED } from "@/constants/config";
import { SheetOverlay } from "@/components/ui/SheetOverlay";
import { Check } from "@/components/ui/icons";
import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { DismissibleSheet, SheetScrollView } from "../ui/DismissibleSheet";
import { QuietAction } from "../matches/JobSheetKit";
import type { ReportReason } from "@/lib/api";
import { Colors, Fonts, Radii, Type } from "@/constants/theme";

interface ThreadMenuSheetProps {
  visible: boolean;
  participantName: string;
  /** The match has already ended: reporting is all that's left. */
  reportOnly?: boolean;
  isUnmatching: boolean;
  isReporting: boolean;
  onUnmatch: () => void;
  onReport: (reason: ReportReason, detail: string) => void;
  onClose: () => void;
}

/**
 * Thread overflow menu — Report/Unmatch/Cancel, with the report reason
 * picker as a second step in the same sheet. Extracted from MessagesView as
 * a self-contained modal: `threadMenuStep`/`reportReason`/`reportDetail`
 * have zero readers outside this sheet (confirmed by a state-ownership
 * audit before extraction). `handleUnmatch`/`handleSubmitReport` stay in
 * the parent (they mutate the conversations list + navigate away), so
 * they're passed in as `onUnmatch`/`onReport` instead.
 */
export function ThreadMenuSheet({
  visible,
  participantName,
  reportOnly = false,
  isUnmatching,
  isReporting,
  onUnmatch,
  onReport,
  onClose,
}: ThreadMenuSheetProps) {
  const [threadMenuStep, setThreadMenuStep] = useState<"actions" | "report">(
    "actions",
  );
  const [reportReason, setReportReason] = useState<ReportReason | null>(null);
  const [reportDetail, setReportDetail] = useState("");

  // Reset back to the default step whenever the sheet hides, so it doesn't
  // reopen mid-report next time — mirrors the original closeThreadMenu().
  useEffect(() => {
    if (visible) return;
    setThreadMenuStep("actions");
    setReportReason(null);
    setReportDetail("");
  }, [visible]);

  // Dismissal (backdrop tap / sheet swipe-down / Cancel) is a no-op while a
  // mutation is in flight — same guard the original inline handlers had.
  const handleDismiss = () => {
    if (isUnmatching || isReporting) return;
    onClose();
  };

  return (
    <SheetOverlay
      onClose={handleDismiss}
      keyboardAvoiding
      blurIntensity={30}
      style={styles.modalOverlay}
    >
      <DismissibleSheet
        scrollDismiss
        fitsScreen
        onDismiss={handleDismiss}
        style={styles.unmatchSheet}
      >
        {threadMenuStep === "actions" && !reportOnly ? (
          <>
            <Text style={styles.unmatchSheetTitle}>{participantName}</Text>
            <Text style={styles.unmatchSheetSubtitle}>
              Unmatching or reporting permanently ends your match and closes
              this conversation. You can still read it with your{" "}
              {REFERRALS_TAB_ENABLED ? "closed referrals" : "past connections"}.
              This can&apos;t be undone.
            </Text>

            <TouchableOpacity
              style={[styles.unmatchActionBtn, isUnmatching && { opacity: 0.6 }]}
              onPress={onUnmatch}
              disabled={isUnmatching}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityState={{ disabled: isUnmatching, busy: isUnmatching }}
            >
              {isUnmatching ? (
                <ActivityIndicator size="small" color={Colors.paper} />
              ) : (
                <Text style={styles.unmatchActionText}>Unmatch</Text>
              )}
            </TouchableOpacity>

            <View style={styles.quietRow}>
              <QuietAction
                label={`Report ${participantName.split(" ")[0]}`}
                onPress={() => setThreadMenuStep("report")}
              />
              <QuietAction label="Cancel" onPress={handleDismiss} />
            </View>
          </>
        ) : (
          <>
            <SheetScrollView
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag"
            >
            <Text style={styles.unmatchSheetTitle}>
              Report {participantName}
            </Text>
            <Text style={styles.unmatchSheetSubtitle}>
              {reportOnly
                ? "Reporting also blocks them: you won't be shown to each other again. What happened?"
                : "Reporting also blocks them, ends this match, and closes the conversation. What happened?"}
            </Text>

            <View style={styles.reportReasonList}>
              {(
                [
                  ["harassment", "Harassment or bullying"],
                  ["spam", "Spam or scam"],
                  ["inappropriate", "Inappropriate content"],
                  ["fake_profile", "Fake profile"],
                  ["other", "Something else"],
                ] as [ReportReason, string][]
              ).map(([value, label]) => {
                const isSelected = reportReason === value;
                return (
                  <TouchableOpacity
                    key={value}
                    style={[
                      styles.reportReasonRow,
                      isSelected && styles.reportReasonRowSelected,
                    ]}
                    onPress={() => setReportReason(value)}
                    activeOpacity={0.7}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: isSelected }}
                  >
                    <Text
                      style={[
                        styles.reportReasonText,
                        isSelected && styles.reportReasonTextSelected,
                      ]}
                    >
                      {label}
                    </Text>
                    {isSelected && (
                      <Check size={16} color={Colors.paper} strokeWidth={3} />
                    )}
                  </TouchableOpacity>
                );
              })}
            </View>
            </SheetScrollView>

            {/* Below the scrolling part, so it stays above the keyboard. */}
            <TextInput
              style={styles.reportDetailInput}
              placeholder="Add details (optional)"
              placeholderTextColor={Colors.muted}
              value={reportDetail}
              onChangeText={setReportDetail}
              multiline
              maxLength={500}
              returnKeyType="done"
              submitBehavior="blurAndSubmit"
              accessibilityLabel="Details, optional"
            />

            <TouchableOpacity
              style={[
                styles.unmatchActionBtn,
                (isReporting || !reportReason) && { opacity: 0.5 },
              ]}
              onPress={() => reportReason && onReport(reportReason, reportDetail)}
              disabled={isReporting || !reportReason}
              activeOpacity={0.7}
              accessibilityRole="button"
              accessibilityState={{
                disabled: isReporting || !reportReason,
                busy: isReporting,
              }}
              accessibilityHint={
                reportReason ? undefined : "Choose a reason first"
              }
            >
              {isReporting ? (
                <ActivityIndicator size="small" color={Colors.paper} />
              ) : (
                <Text style={styles.unmatchActionText}>Report and block</Text>
              )}
            </TouchableOpacity>
            <View style={styles.quietRow}>
              <QuietAction
                label={reportOnly ? "Cancel" : "Back"}
                onPress={
                  reportOnly
                    ? handleDismiss
                    : () => setThreadMenuStep("actions")
                }
                loading={isReporting}
              />
            </View>
          </>
        )}
      </DismissibleSheet>
    </SheetOverlay>
  );
}

const styles = StyleSheet.create({
  modalOverlay: { flex: 1, justifyContent: "flex-end" },
  unmatchSheet: {
    backgroundColor: Colors.paper,
    borderTopLeftRadius: Radii.xl,
    borderTopRightRadius: Radii.xl,
    // Gripper hugs the sheet edge (PM: it floated too far down) —
    // 12 matches the sheets that already looked right.
    paddingTop: 12,
    paddingHorizontal: 28,
    paddingBottom: 52,
  },
  unmatchSheetTitle: {
    ...Type.heading,
    fontSize: 20,
    color: Colors.ink,
    textAlign: "center",
    marginBottom: 8,
    marginTop: 4,
  },
  unmatchSheetSubtitle: {
    fontFamily: Fonts.sans,
    fontSize: 14,
    color: Colors.muted,
    textAlign: "center",
    lineHeight: 20,
    marginBottom: 28,
  },
  // Unmatch CTA — solid black to match the rest of the app's primary action
  // pattern (Match button, Send button, etc.). The destructive context is
  // communicated by the modal subtitle ("This cannot be undone."), not by
  // the button color — keeps the brand palette consistent across surfaces.
  // Pill CTAs — the rebrand's primary-action shape.
  unmatchActionBtn: {
    height: 54,
    borderRadius: 27,
    backgroundColor: Colors.ink,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 12,
  },
  unmatchActionText: {
    fontFamily: Fonts.sansSemiBold,
    fontSize: 15.5,
    letterSpacing: -0.2,
    color: Colors.paper,
  },
  // One filled ink pill per surface (Unmatch / Submit Report); Report and
  // Cancel/Back are quiet text, same as every other sheet in the app.
  quietRow: {
    flexDirection: "row",
    justifyContent: "center",
    gap: 24,
    marginTop: 4,
  },
  reportReasonList: {
    gap: 8,
    marginBottom: 16,
  },
  reportReasonRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: 14,
    backgroundColor: Colors.offWhite,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  reportReasonRowSelected: {
    backgroundColor: Colors.ink,
    borderColor: Colors.ink,
  },
  reportReasonText: {
    fontSize: 15,
    fontFamily: Fonts.sansSemiBold,
    color: Colors.ink,
  },
  reportReasonTextSelected: {
    color: Colors.paper,
  },
  reportDetailInput: {
    backgroundColor: Colors.offWhite,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 14,
    paddingHorizontal: 16,
    paddingVertical: 12,
    fontFamily: Fonts.sans,
    fontSize: 14,
    color: Colors.ink,
    minHeight: 70,
    textAlignVertical: "top",
    marginBottom: 20,
  },
});
