// SkeletonCard — the Home deck's loading placeholder, shaped like the card
// that's about to land (2026-12): the tall photo card with its name, subline
// and frosted stat grid stubs, then the first lines of the record. A soft
// light sweeps across every block in step, instead of grey rectangles
// blinking — the old version was also still the retired dossier layout
// (square ID photo + ledger), so loading looked like a different app.
//
// Reduce Motion: static blocks, no sweep.

import React, { useEffect, useState } from "react";
import { StyleSheet, View, type StyleProp, type ViewStyle } from "react-native";
import Animated, {
  Easing,
  type SharedValue,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from "react-native-reanimated";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import { Spacing } from "@/constants/theme";
import { contentColumn } from "@/lib/responsive";

const BASE = "#EDEDEA";
const ON_PHOTO = "rgba(255,255,255,0.6)";
const SWEEP_MS = 1400;

/** One placeholder block with the travelling light. */
function Block({
  progress,
  style,
  onPhoto = false,
}: {
  progress: SharedValue<number> | null;
  style?: StyleProp<ViewStyle>;
  onPhoto?: boolean;
}) {
  const [w, setW] = useState(0);
  const band = Math.max(80, w * 0.5);
  const sweep = useAnimatedStyle(() => ({
    transform: [{ translateX: -band + (progress?.value ?? 0) * (w + band) }],
  }));
  return (
    <View
      style={[styles.block, { backgroundColor: onPhoto ? ON_PHOTO : BASE }, style]}
      onLayout={(e) => setW(Math.round(e.nativeEvent.layout.width))}
    >
      {progress && w > 0 ? (
        <Animated.View style={[styles.band, { width: band }, sweep]}>
          <Svg width={band} height="100%" preserveAspectRatio="none">
            <Defs>
              <LinearGradient id="skeletonSweep" x1="0" y1="0" x2="1" y2="0">
                <Stop offset="0" stopColor="#FFFFFF" stopOpacity={0} />
                <Stop offset="0.5" stopColor="#FFFFFF" stopOpacity={onPhoto ? 0.5 : 0.65} />
                <Stop offset="1" stopColor="#FFFFFF" stopOpacity={0} />
              </LinearGradient>
            </Defs>
            <Rect x="0" y="0" width={band} height="100%" fill="url(#skeletonSweep)" />
          </Svg>
        </Animated.View>
      ) : null}
    </View>
  );
}

export function SkeletonCard() {
  const reduceMotion = useReducedMotion();
  const progress = useSharedValue(0);
  useEffect(() => {
    if (reduceMotion) return;
    progress.value = withRepeat(
      withTiming(1, { duration: SWEEP_MS, easing: Easing.inOut(Easing.quad) }),
      -1,
      false,
    );
  }, [progress, reduceMotion]);
  const p = reduceMotion ? null : progress;

  return (
    <View
      style={styles.root}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel="Loading"
    >
      <View style={[contentColumn, styles.column]}>
        {/* The photo card, with the identity and stat-grid stubs where the
            real card puts them (bottom-up, over the photo). */}
        <View style={styles.photo}>
          <Block progress={p} style={StyleSheet.absoluteFill} />
          <View style={styles.photoBottom}>
            <Block progress={p} onPhoto style={styles.name} />
            <Block progress={p} onPhoto style={styles.subline} />
            <Block progress={p} onPhoto style={styles.grid} />
          </View>
        </View>
        <Block progress={p} style={styles.eyebrow} />
        <Block progress={p} style={styles.line} />
        <Block progress={p} style={[styles.line, styles.lineShort]} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  // Same footprint as the real card: the page's padding cancelled, then the
  // card's own 16pt gutters (SponsorApplicantCard / JobBriefCard heroWrap).
  root: {
    flex: 1,
    alignSelf: "stretch",
    marginHorizontal: -Spacing.xxl,
    paddingHorizontal: 16,
    paddingTop: 8,
    // Ends the stubs above the floating tab bar, like the real card.
    paddingBottom: 30,
  },
  column: { flex: 1 },
  block: { overflow: "hidden", borderRadius: 6 },
  band: { position: "absolute", top: 0, bottom: 0, left: 0 },
  // Fills the room it has, within the real photo card's floor and cap.
  photo: {
    flexGrow: 1,
    flexShrink: 1,
    minHeight: 220,
    maxHeight: 508,
    borderRadius: 24,
    overflow: "hidden",
    justifyContent: "flex-end",
  },
  photoBottom: { padding: 20, gap: 8 },
  name: { height: 30, width: "62%", borderRadius: 8 },
  subline: { height: 14, width: "44%" },
  grid: { height: 104, borderRadius: 16, marginTop: 10 },
  eyebrow: { height: 11, width: "28%", marginTop: 28, marginLeft: 4 },
  line: { height: 15, marginTop: 14, marginHorizontal: 4 },
  lineShort: { width: "70%", marginTop: 8 },
});
