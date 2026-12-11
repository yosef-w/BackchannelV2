// Finishing sign-up: the questionnaire clears to the sealed B, the door
// opens, and the camera walks through the doorway into Home. It mirrors
// the launch film, so joining starts and ends with the same door. Seen
// once per person; tap to skip. Hosted in app/_layout.tsx and started by
// app/onboarding.tsx right before it replaces itself with the dashboard,
// so the route swap happens underneath the paper.

import React, { useCallback, useEffect, useRef } from "react";
import { Pressable, StyleSheet } from "react-native";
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
import { useBrandMoments } from "@/lib/brandMoments";
import { DoorMark } from "./DoorMark";

const TOTAL_MS = 2100;
const MARK_W = 112;
/** When the latch gives, from the start of the passage. */
const DOOR_AT_MS = 620;
/** A point inside the open doorway (mark units): the camera aims here. */
const DOORWAY = { x: 77, y: 150 };
const ORIGIN = `${((DOORWAY.x / MARK_VIEWBOX.width) * 100).toFixed(1)}% ${((DOORWAY.y / MARK_VIEWBOX.height) * 100).toFixed(1)}%`;
/** Hard ceiling: the overlay is gone by then whatever happens. */
const FAILSAFE_MS = TOTAL_MS + 1500;
// Beats, as fractions of the clock (plain numbers so worklets can read them).
const PAPER_OUT = 1720 / TOTAL_MS;
const MARK_IN: [number, number] = [140 / TOTAL_MS, 520 / TOTAL_MS];
const FLY: [number, number] = [1320 / TOTAL_MS, 1880 / TOTAL_MS];

function Passage({ onDone }: { onDone: () => void }) {
  const t = useSharedValue(0);
  const skip = useSharedValue(1);
  const doneRef = useRef(false);
  const finish = useCallback(() => {
    if (doneRef.current) return;
    doneRef.current = true;
    onDone();
  }, [onDone]);

  useEffect(() => {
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
  }, [t, finish]);

  const onSkip = useCallback(() => {
    skip.set(
      withTiming(0, { duration: 240 }, (fin) => {
        if (fin) runOnJS(finish)();
      }),
    );
  }, [skip, finish]);

  const overlay = useAnimatedStyle(() => ({
    // Opaque from the first frame, so the route swap underneath is never
    // seen (the questionnaire is white too); lifts off Home at the end.
    opacity: (1 - win(t.value, PAPER_OUT, 1)) * skip.value,
  }));
  const mark = useAnimatedStyle(() => {
    const a = settle(win(t.value, MARK_IN[0], MARK_IN[1]));
    const fly = easeIn(win(t.value, FLY[0], FLY[1]));
    return {
      opacity: a,
      transform: [{ scale: (0.94 + 0.06 * a) * (1 + fly * 60) }],
    };
  });

  return (
    <Animated.View style={[StyleSheet.absoluteFill, styles.paper, overlay]}>
      <Pressable
        style={styles.center}
        onPress={onSkip}
        accessibilityRole="button"
        accessibilityLabel="Entering BackChannel. Tap to skip."
      >
        <Animated.View style={[{ transformOrigin: ORIGIN }, mark]}>
          <DoorMark size={MARK_W} color={Colors.ink} mode="swing" delayMs={DOOR_AT_MS} />
        </Animated.View>
      </Pressable>
    </Animated.View>
  );
}

export function DoorPassageHost() {
  const passage = useBrandMoments((s) => s.passage);
  const end = useBrandMoments((s) => s.endPassage);
  const reduceMotion = useReducedMotion();
  useEffect(() => {
    if (passage && reduceMotion) end();
  }, [passage, reduceMotion, end]);
  if (!passage || reduceMotion) return null;
  return <Passage onDone={end} />;
}

const styles = StyleSheet.create({
  paper: {
    backgroundColor: Colors.paper,
    zIndex: 900,
    elevation: 900,
  },
  center: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
});
