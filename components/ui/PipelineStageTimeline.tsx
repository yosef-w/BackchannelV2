import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { Colors, Fonts } from "@/constants/theme";

// Shared "on track" stage sequence — a superset of both
// APPLICANT_CHECKIN_STAGES and SPONSOR_CHECKIN_STAGES minus their
// respective terminal off-track values ("Didn't move forward" /
// "No Longer Active"), which get their own muted rendering instead of a
// dot position.
const CORE_STAGES = [
  "Referred",
  "Recruiter Screen",
  "HM Interview",
  "Final Round",
  "Offer",
  "Hired",
] as const;

const OFF_TRACK_VALUES = ["Didn't move forward", "No Longer Active"];

interface PipelineStageTimelineProps {
  /** The current stage, e.g. from a referral's checkInStage. Falls back to
   * "Referred" when absent — matching every referral's actual starting
   * state. */
  currentStage?: string | null;
  /**
   * True when `currentStage` is only this device's locally-cached mirror,
   * not a backend-confirmed value (see Referral.checkInStageIsLocal). Shows
   * a quiet "as reported by you" qualifier so the stage doesn't read as
   * confirmed by the other party when it's really just a local echo of
   * what this user last submitted.
   */
  isLocalOnly?: boolean;
}

/**
 * Compact horizontal stepper for a referral's pipeline stage — segments
 * fill up to the current stage, with the stage name as a label underneath.
 * Designed to sit inline on a referral list row (see MatchesView), not as
 * a full-screen visualization.
 */
export function PipelineStageTimeline({
  currentStage,
  isLocalOnly,
}: PipelineStageTimelineProps) {
  const stage = currentStage || "Referred";
  // Short by design: appended inside a numberOfLines={1} label alongside
  // the stage name itself (e.g. "Recruiter Screen") on a compact match
  // row — the longer "· as reported by you" phrasing was the first thing
  // to get silently clipped on a real stage name, defeating the whole
  // point of the qualifier.
  const qualifier = isLocalOnly ? " · unconfirmed" : "";

  if (OFF_TRACK_VALUES.includes(stage)) {
    return (
      <View style={styles.offTrackRow}>
        <View style={styles.offTrackDot} />
        <Text style={styles.offTrackText}>
          {stage}
          {qualifier}
        </Text>
      </View>
    );
  }

  // -1 when `stage` isn't one of the known values — a future backend stage
  // vocabulary, or a stale/legacy value. The label must never silently
  // substitute a lookup into CORE_STAGES for what was actually received —
  // that's what previously mislabeled any unrecognized stage as "Referred"
  // with no indication anything was off. Segments follow the same honesty:
  // an unrecognized stage fills NONE (not one, which visually asserted the
  // "Referred" position right next to a label that plainly disagreed with
  // it — the bar and the label told two different stories for the same
  // referral).
  const knownIndex = (CORE_STAGES as readonly string[]).indexOf(stage);
  const label = knownIndex >= 0 ? CORE_STAGES[knownIndex] : stage;

  return (
    <View style={styles.container}>
      <View style={styles.segmentsRow}>
        {CORE_STAGES.map((s, i) => (
          <View
            key={s}
            style={[
              styles.segment,
              knownIndex >= 0 && i <= knownIndex && styles.segmentFilled,
            ]}
          />
        ))}
      </View>
      <Text style={styles.stageLabel} numberOfLines={1}>
        {label}
        {qualifier}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { marginTop: 6 },
  segmentsRow: {
    flexDirection: "row",
    gap: 3,
  },
  segment: {
    flex: 1,
    height: 3,
    borderRadius: 2,
    backgroundColor: Colors.surface,
  },
  segmentFilled: {
    backgroundColor: Colors.ink,
  },
  stageLabel: {
    fontSize: 11,
    fontFamily: Fonts.sansBold,
    color: Colors.body,
    marginTop: 4,
  },
  offTrackRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: 6,
  },
  offTrackDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: Colors.faint,
  },
  offTrackText: {
    fontSize: 11,
    fontFamily: Fonts.sansBold,
    color: Colors.muted,
  },
});
