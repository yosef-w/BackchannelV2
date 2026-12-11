import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { Colors, Fonts } from "@/constants/theme";
import { TRACK_STEPS, type StageInfo } from "./referralRows";
import { DoorMark } from "@/components/brand/DoorMark";

/** How far the door stands open per step; fully open only once hired. */
function stageDoor(stage: StageInfo): number | null {
  if (stage.tone === "off") return null;
  if (stage.tone === "won") return 1;
  return 0.12 + stage.step * 0.22;
}

interface ReferralStageBarProps {
  stage: StageInfo;
  /**
   * compact — four ruled segments and one caps caption, sized to sit under
   * a list row's text. full — the same segments with every step named
   * underneath, for the conversation's status strip.
   */
  variant?: "compact" | "full";
  /** Trailing caption detail, e.g. "3d ago". Compact only. */
  detail?: string;
}

/**
 * Where a referral stands: Matched → Submitted → Interviewing → Outcome.
 * Ink fills up to the current step (all four once hired); a relationship
 * that ended without an offer keeps its segments but greys them, so the
 * history reads honestly without looking like progress.
 */
export function ReferralStageBar({
  stage,
  variant = "compact",
  detail,
}: ReferralStageBarProps) {
  const stepName = TRACK_STEPS[stage.step];
  const filled = stage.tone === "won" ? 4 : stage.step + 1;
  const fill = stage.tone === "off" ? Colors.borderStrong : Colors.ink;
  // "Submitted · Referred" says the same thing twice — name the stage once
  // when it IS the step.
  const caption =
    stage.label === stepName ||
    (stage.step === 1 && stage.label === "Referred")
      ? stepName
      : stage.tone === "off"
        ? stage.label
        : `${stepName} · ${stage.label}`;

  const door = variant === "full" ? stageDoor(stage) : null;
  const bar = (
    <View
      style={variant === "full" ? styles.fullWrap : styles.compactWrap}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={`Referral status: ${caption}`}
      accessibilityValue={{ min: 1, max: 4, now: stage.step + 1 }}
    >
      <View style={styles.track}>
        {TRACK_STEPS.map((step, i) => (
          <View
            key={step}
            style={[
              styles.segment,
              { backgroundColor: i < filled ? fill : Colors.border },
            ]}
          />
        ))}
      </View>
      {variant === "full" ? (
        <View style={styles.labels} importantForAccessibility="no-hide-descendants">
          {TRACK_STEPS.map((step, i) => {
            const current = i === stage.step;
            return (
              <Text
                key={step}
                style={[
                  styles.stepLabel,
                  i === 0 && styles.alignStart,
                  i === TRACK_STEPS.length - 1 && styles.alignEnd,
                  current &&
                    (stage.tone === "off" ? styles.stepOff : styles.stepCurrent),
                ]}
                numberOfLines={1}
              >
                {step}
              </Text>
            );
          })}
        </View>
      ) : (
        <Text
          style={[styles.caption, stage.tone === "off" && styles.captionOff]}
          numberOfLines={1}
          importantForAccessibility="no"
        >
          {caption}
          {detail ? <Text style={styles.captionDetail}>{`  ·  ${detail}`}</Text> : null}
        </Text>
      )}
    </View>
  );
  if (variant !== "full") return bar;
  // The status strip carries the door: a little more open per step, the
  // full logo once hired, and none for a referral that ended.
  return (
    <View style={styles.fullRow}>
      <View style={styles.door}>
        {door !== null && <DoorMark size={14} color={Colors.ink} mode="level" level={door} />}
      </View>
      <View style={styles.flex}>{bar}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  compactWrap: { marginTop: 9, gap: 6 },
  fullWrap: { gap: 7 },
  fullRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  door: { width: 14, alignItems: "center" },
  flex: { flex: 1 },
  track: { flexDirection: "row", gap: 3 },
  segment: { flex: 1, height: 3, borderRadius: 2 },
  // The ledger-key voice, same as the inbox's role line.
  caption: {
    fontSize: 10,
    fontFamily: Fonts.sansBold,
    letterSpacing: 0.8,
    textTransform: "uppercase",
    color: Colors.ink,
  },
  captionOff: { color: Colors.muted },
  captionDetail: { color: Colors.muted, fontFamily: Fonts.sansBold },
  labels: { flexDirection: "row" },
  stepLabel: {
    flex: 1,
    textAlign: "center",
    fontSize: 9.5,
    fontFamily: Fonts.sansBold,
    letterSpacing: 0.6,
    textTransform: "uppercase",
    // `faint` fails text contrast — muted is the quietest legible grey.
    color: Colors.muted,
  },
  alignStart: { textAlign: "left" },
  alignEnd: { textAlign: "right" },
  stepCurrent: { color: Colors.ink, fontFamily: Fonts.sansBold },
  stepOff: { color: Colors.muted, fontFamily: Fonts.sansBold },
});
