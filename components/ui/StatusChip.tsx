import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { Colors, Fonts } from "@/constants/theme";

export type StatusTone = "active" | "waiting" | "muted";

const TONE_STYLES: Record<StatusTone, { dot: string; text: string }> = {
  // Something moved forward / needs no further waiting — e.g. "Referred",
  // "Matched", "Now Sponsored".
  active: { dot: Colors.ink, text: Colors.ink },
  // Sitting in a queue, nothing to do but wait — "Pending", "Waitlisted".
  waiting: { dot: Colors.muted, text: Colors.muted },
  // Terminal / de-emphasized — "Withdrawn", "Didn't move forward".
  // `faint` is non-text only (3.48:1); the dot keeps it, the label doesn't.
  muted: { dot: Colors.faint, text: Colors.muted },
};

interface StatusChipProps {
  label: string;
  tone?: StatusTone;
  /** Swap the plain dot for a custom icon (e.g. a checkmark for "Matched"). */
  icon?: React.ReactNode;
}

/**
 * Passive/waiting state at a glance — Docket rebrand: a flat caps
 * micro-status (dot + tracked caps text), no chip box. Filled pills are
 * reserved for the row's single action.
 */
export function StatusChip({ label, tone = "waiting", icon }: StatusChipProps) {
  const t = TONE_STYLES[tone];
  return (
    <View style={styles.chip}>
      {icon ?? <View style={[styles.dot, { backgroundColor: t.dot }]} />}
      <Text style={[styles.label, { color: t.text }]} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    alignSelf: "flex-start",
  },
  dot: { width: 5, height: 5, borderRadius: 2.5 },
  label: {
    fontSize: 10,
    fontFamily: Fonts.sansBold,
    letterSpacing: 0.8,
    textTransform: "uppercase",
  },
});
