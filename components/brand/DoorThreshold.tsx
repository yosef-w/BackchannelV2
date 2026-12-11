// Signing a referral: after hold-to-sign, the ivory B on the dark signing
// screen swings open and paper floods out of the doorway into the receipt.
// The sponsor just opened a door for someone; this is the one place the
// app says so out loud. Rendered by ReferralSigningScreen between the
// sign act and the receipt; tap to skip; skipped under reduce motion.

import React, { useCallback, useEffect, useRef } from "react";
import { Pressable, StyleSheet, useWindowDimensions, View } from "react-native";
import Animated, {
  Easing,
  ReduceMotion,
  runOnJS,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { easeIn, settle, win } from "@/components/cinema/engine";
import { MARK_VIEWBOX } from "@/components/cinema/launchDoorPath";
import { Colors } from "@/constants/theme";
import { DoorMark } from "./DoorMark";

const TOTAL_MS = 1500;
const MARK_W = 96;
const MARK_H = (MARK_W * MARK_VIEWBOX.height) / MARK_VIEWBOX.width;
/** When the latch gives, from the start. */
const DOOR_AT_MS = 260;
/** A point inside the open doorway (mark units): the paper floods from here. */
const DOORWAY = {
  x: (77 / MARK_VIEWBOX.width) * MARK_W,
  y: (150 / MARK_VIEWBOX.height) * MARK_H,
};
const SEED = 20;
const FAILSAFE_MS = TOTAL_MS + 1500;
// Beats, as fractions of the clock (plain numbers so worklets can read them).
const MARK_IN: [number, number] = [0, 240 / TOTAL_MS];
const FLOOD: [number, number] = [900 / TOTAL_MS, 1440 / TOTAL_MS];

export function SignedDoor({ onDone }: { onDone: () => void }) {
  const reduceMotion = useReducedMotion();
  const { width, height } = useWindowDimensions();
  const t = useSharedValue(0);
  const doneRef = useRef(false);
  const finish = useCallback(() => {
    if (doneRef.current) return;
    doneRef.current = true;
    onDone();
  }, [onDone]);

  useEffect(() => {
    if (reduceMotion) {
      finish();
      return;
    }
    t.set(
      withTiming(
        1,
        { duration: TOTAL_MS, easing: Easing.linear, reduceMotion: ReduceMotion.Never },
        (fin) => {
          if (fin) runOnJS(finish)();
        },
      ),
    );
    const id = setTimeout(finish, FAILSAFE_MS);
    return () => clearTimeout(id);
  }, [t, finish, reduceMotion]);

  // Big enough to cover the screen from anywhere near its middle.
  const floodScale = (Math.hypot(width, height) * 1.1) / SEED;

  const mark = useAnimatedStyle(() => {
    const a = settle(win(t.value, MARK_IN[0], MARK_IN[1]));
    return { opacity: a, transform: [{ scale: 0.9 + 0.1 * a }] };
  });
  const flood = useAnimatedStyle(() => ({
    transform: [{ scale: easeIn(win(t.value, FLOOD[0], FLOOD[1])) * floodScale }],
  }));

  if (reduceMotion) return null;
  return (
    <Pressable
      style={[StyleSheet.absoluteFill, styles.ink]}
      onPress={finish}
      accessibilityRole="button"
      accessibilityLabel="Referral sent. Tap to continue."
    >
      <View style={styles.center}>
        <View style={{ width: MARK_W, height: MARK_H }}>
          <Animated.View style={mark}>
            <DoorMark size={MARK_W} color={Colors.paper} mode="swing" delayMs={DOOR_AT_MS} />
          </Animated.View>
          <Animated.View pointerEvents="none" style={[styles.flood, flood]} />
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  ink: { backgroundColor: Colors.ink, zIndex: 50, elevation: 50 },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  flood: {
    position: "absolute",
    left: DOORWAY.x - SEED / 2,
    top: DOORWAY.y - SEED / 2,
    width: SEED,
    height: SEED,
    borderRadius: SEED / 2,
    backgroundColor: Colors.paper,
  },
});
