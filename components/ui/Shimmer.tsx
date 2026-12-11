// Shimmer — the app's one loading material (2026-12). Placeholder blocks
// shaped like the content that's about to land, with a soft light that
// sweeps across every block in step. Loading → loaded is then a fill-in,
// not a spinner swapped for a layout.
//
// Usage: one `useShimmer()` per skeleton screen, its progress handed to
// every `ShimmerBlock` so the light travels together. Reduce Motion gets
// static blocks (useShimmer returns null).
//
// Born in the Home deck's SkeletonCard; shared so Referrals, My Roles and
// browse draw their own row/card shapes with the same light.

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
import { Colors } from "@/constants/theme";

const SWEEP_MS = 1400;
/** Stubs drawn ON a card read lighter than the card itself. */
export const SHIMMER_ON_CARD = "rgba(255,255,255,0.7)";

export type ShimmerProgress = SharedValue<number> | null;

/** One sweep clock for a whole skeleton; null under Reduce Motion. */
export function useShimmer(): ShimmerProgress {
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
  return reduceMotion ? null : progress;
}

/** One placeholder block with the travelling light. */
export function ShimmerBlock({
  progress,
  style,
  onCard = false,
  color,
}: {
  progress: ShimmerProgress;
  style?: StyleProp<ViewStyle>;
  /** Lighter stub for blocks drawn on top of another block. */
  onCard?: boolean;
  /** Override the base fill. */
  color?: string;
}) {
  const [w, setW] = useState(0);
  const band = Math.max(80, w * 0.5);
  const sweep = useAnimatedStyle(() => ({
    transform: [{ translateX: -band + (progress?.value ?? 0) * (w + band) }],
  }));
  return (
    <View
      style={[
        styles.block,
        { backgroundColor: color ?? (onCard ? SHIMMER_ON_CARD : Colors.surface) },
        style,
      ]}
      onLayout={(e) => setW(Math.round(e.nativeEvent.layout.width))}
    >
      {progress && w > 0 ? (
        <Animated.View style={[styles.band, { width: band }, sweep]}>
          <Svg width={band} height="100%" preserveAspectRatio="none">
            <Defs>
              <LinearGradient id="shimmerSweep" x1="0" y1="0" x2="1" y2="0">
                <Stop offset="0" stopColor="#FFFFFF" stopOpacity={0} />
                <Stop offset="0.5" stopColor="#FFFFFF" stopOpacity={0.6} />
                <Stop offset="1" stopColor="#FFFFFF" stopOpacity={0} />
              </LinearGradient>
            </Defs>
            <Rect x="0" y="0" width={band} height="100%" fill="url(#shimmerSweep)" />
          </Svg>
        </Animated.View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  block: { overflow: "hidden", borderRadius: 6 },
  band: { position: "absolute", top: 0, bottom: 0, left: 0 },
});
