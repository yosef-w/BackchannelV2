// GlassSegmented — the app's one tab switcher (2026-12).
//
// The floating tab bar's language at page scale: a warm grey glass track
// with a hairline edge, and a white lens that springs to the chosen
// segment. Sentence-case labels; an optional serif count beside a label
// (the stat-number voice). Replaces three different controls that grew up
// separately — Account's ink-pill Edit/Preview, My Roles' underlined caps
// tabs, and the side switcher's ink-hairline capsule.
//
// Reduce Motion: the lens moves on a short timing, no spring.

import * as Haptics from "expo-haptics";
import React, { useEffect, useRef, useState } from "react";
import {
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { Colors, Fonts, Glass } from "@/constants/theme";
import { FontScale } from "@/lib/responsive";

const PAD = 3;
const LENS_SPRING = { damping: 20, stiffness: 260, mass: 0.7 };

export interface SegmentOption<K extends string> {
  key: K;
  label: string;
  /** Serif figure beside the label; hidden when null/undefined. */
  count?: number | null;
  accessibilityLabel?: string;
}

interface GlassSegmentedProps<K extends string> {
  options: readonly SegmentOption<K>[];
  value: K;
  onChange: (key: K) => void;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export function GlassSegmented<K extends string>({
  options,
  value,
  onChange,
  style,
  testID,
}: GlassSegmentedProps<K>) {
  const reduceMotion = useReducedMotion();
  const [width, setWidth] = useState(0);
  const n = Math.max(1, options.length);
  const segW = width > 0 ? (width - PAD * 2) / n : 0;
  const index = Math.max(0, options.findIndex((o) => o.key === value));
  const x = index * segW;

  // The lens lands in place on first layout, then springs on every change.
  const tx = useSharedValue(0);
  const placed = useRef(false);
  useEffect(() => {
    if (segW === 0) return;
    if (!placed.current) {
      placed.current = true;
      tx.value = x;
      return;
    }
    tx.value = reduceMotion ? withTiming(x, { duration: 160 }) : withSpring(x, LENS_SPRING);
  }, [x, segW, reduceMotion, tx]);
  const lensStyle = useAnimatedStyle(() => ({ transform: [{ translateX: tx.value }] }));

  return (
    <View
      style={[styles.track, style]}
      accessibilityRole="tablist"
      testID={testID}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
    >
      {segW > 0 && (
        <Animated.View style={[styles.lens, { width: segW }, lensStyle]} pointerEvents="none" />
      )}
      {options.map((o) => {
        const on = o.key === value;
        const label =
          o.accessibilityLabel ?? (o.count != null ? `${o.label}, ${o.count}` : o.label);
        return (
          <Pressable
            key={o.key}
            style={styles.segment}
            onPress={() => {
              if (on) return;
              Haptics.selectionAsync().catch(() => {});
              onChange(o.key);
            }}
            accessibilityRole="tab"
            accessibilityState={{ selected: on }}
            accessibilityLabel={label}
          >
            {/* Before the first layout there's no lens yet: the chosen
                segment gets a plain white fill so it never flashes empty. */}
            {segW === 0 && on && <View style={[StyleSheet.absoluteFill, styles.lensStatic]} />}
            <Text
              style={[styles.label, on && styles.labelOn]}
              numberOfLines={1}
              maxFontSizeMultiplier={FontScale.label}
            >
              {o.label}
              {o.count != null ? <Text style={styles.count}>{`  ${o.count}`}</Text> : null}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  track: {
    flexDirection: "row",
    padding: PAD,
    borderRadius: 999,
    backgroundColor: Glass.onPaper,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Glass.hairline,
  },
  lens: {
    position: "absolute",
    top: PAD,
    bottom: PAD,
    left: PAD,
    borderRadius: 999,
    backgroundColor: Colors.paper,
    ...Glass.lensShadow,
  },
  lensStatic: { borderRadius: 999, backgroundColor: Colors.paper },
  segment: {
    flex: 1,
    minHeight: 40,
    paddingHorizontal: 12,
    paddingVertical: 8,
    alignItems: "center",
    justifyContent: "center",
  },
  label: {
    fontFamily: Fonts.sansMedium,
    fontSize: 14,
    color: Colors.muted,
  },
  labelOn: { fontFamily: Fonts.sansSemiBold, color: Colors.ink },
  count: { fontFamily: Fonts.serif, fontSize: 15, color: Colors.muted },
});
