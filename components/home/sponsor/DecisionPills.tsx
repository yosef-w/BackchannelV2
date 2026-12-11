// DecisionPills — the deck's decide control, "Split, with weight" (2026-12).
// Two pieces, not one capsule: a round glass Pass button cut from the same
// frosted glass as the tab bar, and a wide ink pill for the accept verb
// (Connect / Interested / Waitlist) that carries the weight — soft depth,
// a hairline of light along its top edge, and a quick sheen across it the
// moment it's tapped. The split says, without any styling tricks, which
// action matters: Pass is a small, quiet circle; the accept verb is the
// one filled shape on the surface.
//
// It replaced the letterpress capsule (ink hairline, spaced caps), which
// read as a form control next to the glass tab bar. Labels are sentence
// case at 16pt now — spaced capitals read as a stamp, not as money.
//
// Kept from before: light haptic on pass, medium on accept; labels capped
// at FontScale.label; and at accessibility text sizes the two stack (Pass
// grows back into a labelled pill so it never relies on the glyph alone).
// Heights live in stageLayout so the hero math reserves exactly this much.
//
// Shadows: only the accept pill has one, and it's opaque, so iOS draws the
// shadow from its path. The glass circle gets none — a shadow on a
// non-opaque view over a BlurView smears (see FloatingTabBar).
//
// `disabled` blocks both presses but no longer dims: HomeView holds it
// for the length of every card change, so a dim flashed the bar grey on
// each decision.

import { BlurView } from "expo-blur";
import * as Haptics from "expo-haptics";
import React, { useState } from "react";
import {
  type LayoutChangeEvent,
  Platform,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import { PressableScale } from "@/components/ui/PressableScale";
import { ArrowRight, X } from "@/components/ui/icons";
import { Colors, Fonts } from "@/constants/theme";
import { FontScale, shouldStackForFontScale } from "@/lib/responsive";
import { SEGMENT_MIN_HEIGHT, SEGMENT_STACK_GAP } from "./stageLayout";

const RADIUS = SEGMENT_MIN_HEIGHT / 2;
/** The sheen is a soft band this fraction of the pill's width. */
const SHEEN_FRACTION = 0.45;

interface DecisionPillsProps {
  passLabel?: string;
  acceptLabel: string;
  onPass: () => void;
  onAccept: () => void;
  passAccessibilityLabel?: string;
  acceptAccessibilityLabel?: string;
  disabled?: boolean;
}

export function DecisionPills({
  passLabel = "Pass",
  acceptLabel,
  onPass,
  onAccept,
  passAccessibilityLabel,
  acceptAccessibilityLabel,
  disabled,
}: DecisionPillsProps) {
  const stacked = shouldStackForFontScale(useWindowDimensions().fontScale);

  // The sheen: a light band that sweeps left → right across the ink pill
  // on tap. 0 = parked off the left edge, 1 = gone off the right.
  const [acceptWidth, setAcceptWidth] = useState(0);
  const sheen = useSharedValue(0);
  const band = acceptWidth * SHEEN_FRACTION;
  const sheenStyle = useAnimatedStyle(() => ({
    transform: [
      { translateX: -band + sheen.value * (acceptWidth + band) },
    ],
    opacity: sheen.value > 0 && sheen.value < 1 ? 1 : 0,
  }));

  return (
    <View style={[styles.row, stacked && styles.rowStacked]}>
      <PressableScale
        pressedScale={stacked ? 0.97 : 0.92}
        onPress={() => {
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
          onPass();
        }}
        disabled={disabled}
        style={[styles.glass, stacked ? styles.glassStacked : styles.glassRound]}
        accessibilityRole="button"
        accessibilityLabel={passAccessibilityLabel ?? passLabel}
        accessibilityState={{ disabled: !!disabled }}
        hitSlop={6}
      >
        {/* Same recipe as the tab bar: system blur under a warm grey wash
            (Android: the wash alone, opaque). The blur carries its own
            radius — iOS can paint a halo past a parent-only clip. */}
        {Platform.OS === "ios" ? (
          <BlurView
            intensity={38}
            tint="light"
            style={[StyleSheet.absoluteFill, styles.blur]}
          />
        ) : null}
        <View style={styles.wash} pointerEvents="none" />
        <X size={20} color={Colors.ink} strokeWidth={2.2} />
        {stacked ? (
          <Text
            style={styles.passLabel}
            numberOfLines={1}
            maxFontSizeMultiplier={FontScale.label}
          >
            {passLabel}
          </Text>
        ) : null}
      </PressableScale>

      <PressableScale
        pressedScale={0.97}
        onPress={() => {
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
          sheen.value = 0;
          sheen.value = withTiming(1, {
            duration: 560,
            easing: Easing.out(Easing.cubic),
          });
          onAccept();
        }}
        onLayout={(e: LayoutChangeEvent) =>
          setAcceptWidth(Math.round(e.nativeEvent.layout.width))
        }
        disabled={disabled}
        style={[styles.accept, stacked && styles.acceptStacked]}
        accessibilityRole="button"
        accessibilityLabel={acceptAccessibilityLabel ?? acceptLabel}
        accessibilityState={{ disabled: !!disabled }}
      >
        {/* Clipped layer for the light: the pill itself can't clip, or
            its shadow would go with it. */}
        <View style={styles.acceptClip} pointerEvents="none">
          <View style={styles.acceptEdgeLight} />
          {band > 0 ? (
            <Animated.View style={[styles.sheen, { width: band }, sheenStyle]}>
              <Svg width={band} height={SEGMENT_MIN_HEIGHT}>
                <Defs>
                  <LinearGradient id="decisionSheen" x1="0" y1="0" x2="1" y2="0">
                    <Stop offset="0" stopColor="#FFFFFF" stopOpacity={0} />
                    <Stop offset="0.5" stopColor="#FFFFFF" stopOpacity={0.2} />
                    <Stop offset="1" stopColor="#FFFFFF" stopOpacity={0} />
                  </LinearGradient>
                </Defs>
                <Rect
                  x="0"
                  y="0"
                  width={band}
                  height={SEGMENT_MIN_HEIGHT}
                  fill="url(#decisionSheen)"
                />
              </Svg>
            </Animated.View>
          ) : null}
        </View>
        <Text
          style={styles.acceptLabel}
          numberOfLines={1}
          maxFontSizeMultiplier={FontScale.label}
        >
          {acceptLabel}
        </Text>
        <ArrowRight size={18} color={Colors.paper} strokeWidth={2.2} />
      </PressableScale>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    width: "100%",
    // Figma content width; HomeView positions the wrapper, this caps it.
    maxWidth: 370,
    alignSelf: "center",
  },
  rowStacked: {
    flexDirection: "column",
    alignItems: "stretch",
    gap: SEGMENT_STACK_GAP,
  },

  // ── Pass: the glass circle ──
  glass: {
    minHeight: SEGMENT_MIN_HEIGHT,
    borderRadius: RADIUS,
    overflow: "hidden",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(10,10,10,0.14)",
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  glassRound: { width: SEGMENT_MIN_HEIGHT, height: SEGMENT_MIN_HEIGHT },
  glassStacked: { width: "100%", paddingHorizontal: 20 },
  blur: { borderRadius: RADIUS, overflow: "hidden" },
  wash: {
    ...StyleSheet.absoluteFill,
    backgroundColor:
      Platform.OS === "android"
        ? "rgba(240,240,236,0.96)"
        : "rgba(236,236,231,0.7)",
  },
  passLabel: {
    fontFamily: Fonts.sansSemiBold,
    fontSize: 16,
    letterSpacing: 0.2,
    color: Colors.ink,
    flexShrink: 1,
  },

  // ── Accept: the ink pill ──
  accept: {
    flex: 1,
    minHeight: SEGMENT_MIN_HEIGHT,
    borderRadius: RADIUS,
    paddingHorizontal: 22,
    backgroundColor: Colors.ink,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 10,
    // A long, soft shadow rather than a hard edge — the pill sits a little
    // above the page. Opaque, so it's cheap and stable on iOS.
    shadowColor: Colors.ink,
    shadowOpacity: 0.24,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 7 },
    elevation: 6,
  },
  acceptStacked: { flex: 0, width: "100%" },
  acceptClip: {
    ...StyleSheet.absoluteFill,
    borderRadius: RADIUS,
    overflow: "hidden",
  },
  // Light catching the top edge — the difference between a flat black
  // shape and a polished one.
  acceptEdgeLight: {
    position: "absolute",
    top: 0,
    left: RADIUS - 6,
    right: RADIUS - 6,
    height: 1,
    backgroundColor: "rgba(255,255,255,0.18)",
  },
  sheen: {
    position: "absolute",
    top: 0,
    bottom: 0,
    left: 0,
  },
  acceptLabel: {
    fontFamily: Fonts.sansSemiBold,
    fontSize: 16,
    letterSpacing: 0.2,
    color: Colors.paper,
    flexShrink: 1,
  },
});
