import { Handshake } from "@/components/ui/icons";
import React from "react";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { Colors, Fonts } from "@/constants/theme";

interface MatchesEmptyStateProps {
  userType: "applicant" | "sponsor";
  /** Optional — e.g. jump to the daily deck / Jobs tab. Omitted when the caller has no navigation hook wired up yet. */
  actionLabel?: string;
  onPressAction?: () => void;
}

/**
 * The single empty state shown when every Matches group is empty — replaces
 * the old layout's problem of a brand-new user seeing five separate empty
 * sections stacked on top of each other before they've done anything.
 */
export function MatchesEmptyState({
  userType,
  actionLabel,
  onPressAction,
}: MatchesEmptyStateProps) {
  return (
    <View style={styles.container}>
      <View style={styles.iconCircle}>
        <Handshake size={28} color={Colors.ink} strokeWidth={1.75} />
      </View>
      <Text style={styles.title}>Nothing here yet</Text>
      <Text style={styles.subtitle}>
        {userType === "applicant"
          ? "Your matches, referrals, and sponsor interest will show up here as you connect with jobs."
          : "Applicant matches, sponsor requests, and your referral pipeline will show up here as they come in."}
      </Text>
      {!!actionLabel && !!onPressAction && (
        <TouchableOpacity style={styles.actionBtn} onPress={onPressAction}>
          <Text style={styles.actionText}>{actionLabel}</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: "center",
    paddingVertical: 56,
    paddingHorizontal: 32,
  },
  iconCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    borderWidth: 1,
    borderColor: Colors.border,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 16,
  },
  title: { fontSize: 17, fontFamily: Fonts.sansBold, color: Colors.ink, marginBottom: 6 },
  subtitle: {
    fontFamily: Fonts.sans,
    fontSize: 13,
    color: Colors.muted,
    textAlign: "center",
    lineHeight: 19,
  },
  // The app's CTA pill, not the pre-rebrand squared button.
  actionBtn: {
    marginTop: 20,
    backgroundColor: Colors.ink,
    paddingHorizontal: 24,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },
  actionText: { color: Colors.paper, fontSize: 14, fontFamily: Fonts.sansBold },
});
