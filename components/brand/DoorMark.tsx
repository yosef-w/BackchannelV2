// The B with a working door, for brand moments inside the app.
//
// The launch film (components/cinema/LaunchDoor.tsx) made the door the
// brand's one gesture: a sealed B whose door cracks, then swings open on a
// spring. This is that same mark as a small reusable piece, so the gesture
// keeps one meaning everywhere:
//
//   open door   = something is here for you (a confirmation, an arrival)
//   sealed door = nothing yet (empty states)
//   a breathing crack = still working (full-screen loads)
//
// Restraint is the point (see docs/BRAND_MOMENTS.md): it appears at
// thresholds, never as decoration on everyday screens.

import React, { useEffect } from "react";
import { View } from "react-native";
import Animated, {
  Easing,
  ReduceMotion,
  useAnimatedProps,
  useDerivedValue,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import Svg, { Path } from "react-native-svg";
import { doorPath, MARK_VIEWBOX, swing } from "@/components/cinema/launchDoorPath";
import { fireBeat, settle, win } from "@/components/cinema/engine";

const AnimatedPath = Animated.createAnimatedComponent(Path);

/** How far the latch cracks before the swing takes over (as in the film). */
const CRACK = 0.025;
/** One open, latch to rest. */
export const DOOR_SWING_MS = 760;
/** How far the loader's crack opens, and one breath. */
const BREATH_OPEN = 0.1;
const BREATH_MS = 650;


/** Door progress for a one-shot open on a 0…1 clock: crack, then spring. */
export function doorOpenAt(t: number): number {
  "worklet";
  const k = CRACK * settle(win(t, 0, 0.1));
  return k + (1 - k) * swing(win(t, 0.12, 1));
}

export type DoorMode = "sealed" | "open" | "swing" | "breathe";

interface DoorMarkProps {
  /** Width in points. */
  size: number;
  color: string;
  /**
   * sealed: closed B. open: the logo. swing: plays the open once on mount.
   * breathe: the loader, a crack opening and closing.
   * Ignored when `progress` is given.
   */
  mode?: DoorMode;
  /** For swing: wait this long before the latch gives. */
  delayMs?: number;
  /** For swing: a soft tick as the latch gives. Default true. */
  haptic?: boolean;
  /** Drive the door directly (0 sealed … 1 open), e.g. from a pull gesture. */
  progress?: SharedValue<number>;
  accessibilityLabel?: string;
}

export function DoorMark({
  size,
  color,
  mode = "sealed",
  delayMs = 0,
  haptic = true,
  progress,
  accessibilityLabel,
}: DoorMarkProps) {
  const reduceMotion = useReducedMotion();
  // swing: 0…1 clock. breathe: 0…1 crack amount. Others: fixed.
  const clock = useSharedValue(mode === "open" ? 1 : 0);

  useEffect(() => {
    if (progress) return;
    if (mode === "swing") {
      if (reduceMotion) {
        clock.set(withDelay(delayMs, withTiming(1, { duration: 0 })));
        return;
      }
      clock.set(0);
      clock.set(
        withDelay(
          delayMs,
          withTiming(1, {
            duration: DOOR_SWING_MS,
            easing: Easing.linear,
            reduceMotion: ReduceMotion.Never,
          }),
        ),
      );
    } else if (mode === "breathe") {
      if (reduceMotion) {
        clock.set(BREATH_OPEN / 2);
        return;
      }
      clock.set(
        withRepeat(
          withSequence(
            withTiming(BREATH_OPEN, { duration: BREATH_MS, easing: Easing.inOut(Easing.sin) }),
            withTiming(0, { duration: BREATH_MS, easing: Easing.inOut(Easing.sin) }),
          ),
          -1,
          false,
        ),
      );
    } else {
      clock.set(mode === "open" ? 1 : 0);
    }
  }, [mode, delayMs, reduceMotion, progress, clock]);

  // The latch tick. A JS timer, not a clock beat: one open is short
  // enough that a 60Hz frame can step over a beat window.
  useEffect(() => {
    if (progress || mode !== "swing" || !haptic) return;
    const id = setTimeout(() => fireBeat("tick"), delayMs + 40);
    return () => clearTimeout(id);
  }, [progress, mode, haptic, delayMs]);

  const p = useDerivedValue(() => {
    if (progress) return progress.value;
    return mode === "swing" ? doorOpenAt(clock.value) : clock.value;
  });
  const animatedProps = useAnimatedProps(() => ({ d: doorPath(p.value) }));

  const height = (size * MARK_VIEWBOX.height) / MARK_VIEWBOX.width;
  return (
    <View
      style={{ width: size, height }}
      accessible={!!accessibilityLabel}
      accessibilityLabel={accessibilityLabel}
      accessibilityRole={accessibilityLabel ? "image" : undefined}
    >
      <Svg
        width={size}
        height={height}
        viewBox={`0 0 ${MARK_VIEWBOX.width} ${MARK_VIEWBOX.height}`}
      >
        <AnimatedPath
          animatedProps={animatedProps}
          d={doorPath(mode === "open" ? 1 : 0)}
          fill={color}
          fillRule="evenodd"
        />
      </Svg>
    </View>
  );
}
