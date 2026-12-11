// LaunchDoor — the cold-start brand moment.
//
// iOS only allows a still image as the launch screen, so the native
// splash (app.json → expo-splash-screen) shows the B with its door SHUT:
// assets/images/splash-door.png, a pixel-exact render of
// doorPath(0), centred at SPLASH_MARK_WIDTH on ink. This overlay mounts on
// the very first JS frame drawing exactly that, so the handoff from
// native to JS is invisible — then the film plays, ~3s on one clock:
//
//   1. Hold the closed B for a beat (still the "launch screen" to the eye).
//   2. The door swings open — the logo outline itself morphs (see
//      launchDoorPath.ts), landing byte-for-byte on the real mark — while
//      the camera eases in toward the doorway.
//   3. The camera pulls back; the mark glides left into lockup position
//      and "BackChannel" draws out beside it.
//   4. A held beat on the finished lockup, then the whole stage lifts and
//      fades, revealing the app underneath.
//
// Same "quiet money" vocabulary as the other films (cinema/engine.tsx):
// ink and paper, no glow or light effects, calm curves that settle
// without overshoot, and two soft haptic ticks (the latch, the name).
//
// Behaviour guarantees:
//   - Tap anywhere to skip (a quick fade from wherever it is).
//   - Reduce Motion: no door swing or camera move — the finished lockup
//     is shown and simply fades. Screen reader: skipped immediately, so
//     VoiceOver lands on the real first screen at once.
//   - It can never get stuck: a JS timer finishes it even if the UI-
//     thread animation is interrupted, and a render error just removes it.
//   - Plain absolutely-positioned View — deliberately NOT expo-splash-
//     screen's preventAutoHideAsync/hideAsync (see app/_layout.tsx's font
//     comment for the touch bug that choreography caused).

import { LOCKUP_WORD } from "@/assets/brand/BackChannelLogo";
import { useLaunchIntro } from "@/lib/launchIntro";
import { useScreenReader } from "@/lib/useScreenReader";
import { StatusBar } from "expo-status-bar";
import React, { Component, useCallback, useEffect, useRef } from "react";
import { Pressable, StyleSheet, useWindowDimensions } from "react-native";
import Animated, {
  cancelAnimation,
  Easing,
  ReduceMotion,
  runOnJS,
  useAnimatedProps,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
} from "react-native-reanimated";
import Svg, { Path } from "react-native-svg";
import { doorPath, MARK_VIEWBOX } from "./launchDoorPath";
import {
  easeIn,
  easeInOut,
  settle,
  useCinemaHaptics,
  win,
  type CinemaBeat,
} from "./engine";

// ── Look ────────────────────────────────────────────────────────────────
// Must match app.json's expo-splash-screen backgroundColor and the colour
// baked into assets/images/splash-door.png, or the native→JS handoff
// shows a seam.
export const LAUNCH_INK = "#0A0A0A";
export const LAUNCH_IVORY = "#F4F1EA";
/** Width (pt) of the closed B on the native splash = app.json imageWidth. */
export const SPLASH_MARK_WIDTH = 150;

// ── Timing (fractions of TOTAL_MS on one master clock) ──────────────────
const TOTAL_MS = 3100;
const DOOR: [number, number] = [0.08, 0.44]; // latch → fully open
const PUSH: [number, number] = [0.04, 0.42]; // camera leans in
const PULL: [number, number] = [0.36, 0.68]; // camera pulls back to lockup
const NAME: [number, number] = [0.62, 0.88]; // wordmark draws out
const EXIT: [number, number] = [0.9, 1]; // stage lifts and fades
const LOCKUP_AT = 0.89; // a frame where the finished lockup is at rest
const SKIP_MS = 280;
const REDUCED_HOLD_MS = 650;
/** Hard ceiling — the overlay is gone by then whatever happened. */
const FAILSAFE_MS = TOTAL_MS + 2000;

/** How far the camera leans in while the door opens (× splash size). */
const PUSH_SCALE = 1.32;

const BEATS: readonly CinemaBeat[] = [
  { at: DOOR[0] + 0.005, kind: "tick" }, // the latch gives
  { at: NAME[0] + 0.04, kind: "tick" }, // the name arrives
];

// Lockup proportions, straight from BackChannelLogo's lockup viewBox
// (0 0 1247.25 248.75): the word starts at x≈250 and its glyphs sit in
// y 45…187.
const LOCKUP_W_UNITS = 1247.25;
const WORD_BOX = { x: 250, y: 45, w: 1000, h: 142 };

const AnimatedPath = Animated.createAnimatedComponent(Path);

function LaunchDoorFilm({ onDone }: { onDone: () => void }) {
  const { width: screenW, height: screenH } = useWindowDimensions();
  const reduceMotion = useReducedMotion();
  const screenReader = useScreenReader();

  const master = useSharedValue(0);
  const skipFade = useSharedValue(1);
  const finishedRef = useRef(false);

  const finish = useCallback(() => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    onDone();
  }, [onDone]);

  // ── Geometry ──
  const aspect = MARK_VIEWBOX.height / MARK_VIEWBOX.width;
  // The mark's view is laid out at its LARGEST on-screen size (the
  // lean-in) and only ever scaled DOWN from there, so the vector is
  // never upscaled from a smaller raster mid-move.
  const layoutW = SPLASH_MARK_WIDTH * PUSH_SCALE;
  const layoutH = layoutW * aspect;
  const lockupW = Math.min(252, screenW * 0.64);
  const u = lockupW / LOCKUP_W_UNITS; // pt per logo unit in the lockup
  const markEndW = MARK_VIEWBOX.width * u;
  const endScale = markEndW / SPLASH_MARK_WIDTH;
  // Lockup is centred on screen; the mark's centre ends here (x, from
  // screen centre). Vertically both states share the viewBox centre.
  const markEndX = -lockupW / 2 + markEndW / 2;
  const wordW = WORD_BOX.w * u;
  const wordH = WORD_BOX.h * u;
  const wordLeft = screenW / 2 - lockupW / 2 + WORD_BOX.x * u;
  const wordTop = screenH / 2 - (MARK_VIEWBOX.height * u) / 2 + WORD_BOX.y * u;

  // ── Clock ──
  useEffect(() => {
    const done = (fin?: boolean) => {
      "worklet";
      if (fin) runOnJS(finish)();
    };
    if (reduceMotion) {
      // No swing, no camera: the finished lockup, a held beat, a fade.
      master.value = LOCKUP_AT;
      master.value = withDelay(
        REDUCED_HOLD_MS,
        withTiming(
          1,
          {
            duration: (1 - LOCKUP_AT) * TOTAL_MS,
            easing: Easing.linear,
            reduceMotion: ReduceMotion.Never,
          },
          done,
        ),
      );
    } else {
      master.value = withTiming(
        1,
        {
          duration: TOTAL_MS,
          easing: Easing.linear,
          // Gated by hand above; the system default would jump to the end.
          reduceMotion: ReduceMotion.Never,
        },
        done,
      );
    }
    const failsafe = setTimeout(finish, FAILSAFE_MS);
    return () => {
      clearTimeout(failsafe);
      cancelAnimation(master);
    };
  }, [master, reduceMotion, finish]);

  useCinemaHaptics(master, BEATS);

  const skip = useCallback(() => {
    cancelAnimation(master);
    skipFade.set(
      withTiming(
        0,
        {
          duration: SKIP_MS,
          easing: Easing.out(Easing.quad),
          reduceMotion: ReduceMotion.Never,
        },
        (fin) => {
          if (fin) runOnJS(finish)();
        },
      ),
    );
  }, [master, skipFade, finish]);

  // VoiceOver users get the real first screen straight away.
  useEffect(() => {
    if (screenReader) finish();
  }, [screenReader, finish]);

  // ── Animated pieces ──
  const doorProps = useAnimatedProps(() => ({
    d: doorPath(settle(win(master.value, DOOR[0], DOOR[1]))),
  }));

  const markStyle = useAnimatedStyle(() => {
    const t = master.value;
    const lean = easeInOut(win(t, PUSH[0], PUSH[1]));
    const pull = easeInOut(win(t, PULL[0], PULL[1]));
    const leaned = 1 + (PUSH_SCALE - 1) * lean; // × splash size
    const shown = leaned + (endScale - leaned) * pull;
    return {
      transform: [
        { translateX: markEndX * pull },
        { scale: shown / PUSH_SCALE },
      ],
    };
  });

  // Wordmark: a left-anchored mask widens to reveal it while the glyphs
  // drift the last few points into place — it reads as being drawn out
  // from behind the door.
  const wordMaskStyle = useAnimatedStyle(() => {
    const p = settle(win(master.value, NAME[0], NAME[1]));
    return { width: wordW * p, opacity: Math.min(1, p * 1.6) };
  });
  const wordInnerStyle = useAnimatedStyle(() => {
    const p = settle(win(master.value, NAME[0], NAME[1]));
    return { transform: [{ translateX: (1 - p) * -14 }] };
  });

  const stageStyle = useAnimatedStyle(() => {
    const e = easeIn(win(master.value, EXIT[0], EXIT[1]));
    return {
      opacity: 1 - e,
      transform: [{ translateY: -10 * e }, { scale: 1 + 0.035 * e }],
    };
  });
  const overlayStyle = useAnimatedStyle(() => {
    const e = easeIn(win(master.value, EXIT[0], EXIT[1]));
    return { opacity: (1 - e) * skipFade.value };
  });

  return (
    <Animated.View
      style={[StyleSheet.absoluteFill, styles.overlay, overlayStyle]}
      accessible
      accessibilityLabel="BackChannel"
      accessibilityHint="Tap to skip the intro"
    >
      <StatusBar style="light" />
      <Pressable style={StyleSheet.absoluteFill} onPress={skip}>
        <Animated.View style={[StyleSheet.absoluteFill, stageStyle]}>
          <Animated.View
            style={[
              styles.mark,
              {
                width: layoutW,
                height: layoutH,
                left: screenW / 2 - layoutW / 2,
                top: screenH / 2 - layoutH / 2,
              },
              markStyle,
            ]}
          >
            <Svg
              width={layoutW}
              height={layoutH}
              viewBox={`0 0 ${MARK_VIEWBOX.width} ${MARK_VIEWBOX.height}`}
            >
              <AnimatedPath
                animatedProps={doorProps}
                d={doorPath(0)}
                fill={LAUNCH_IVORY}
                fillRule="evenodd"
              />
            </Svg>
          </Animated.View>

          <Animated.View
            style={[
              styles.wordMask,
              { left: wordLeft, top: wordTop, height: wordH },
              wordMaskStyle,
            ]}
          >
            <Animated.View style={wordInnerStyle}>
              <Svg
                width={wordW}
                height={wordH}
                viewBox={`${WORD_BOX.x} ${WORD_BOX.y} ${WORD_BOX.w} ${WORD_BOX.h}`}
              >
                <Path d={LOCKUP_WORD} fill={LAUNCH_IVORY} fillRule="evenodd" />
              </Svg>
            </Animated.View>
          </Animated.View>
        </Animated.View>
      </Pressable>
    </Animated.View>
  );
}

/**
 * A render error inside the film must never leave the app covered: drop
 * the overlay and mark the intro done so the welcome screen still plays.
 */
class LaunchDoorBoundary extends Component<
  { onError: () => void; children: React.ReactNode },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    this.props.onError();
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

/** Mounted once in app/_layout.tsx, above everything else. */
export function LaunchDoor() {
  const done = useLaunchIntro((s) => s.done);
  const finish = useLaunchIntro((s) => s.finish);
  if (done) return null;
  return (
    <LaunchDoorBoundary onError={finish}>
      <LaunchDoorFilm onDone={finish} />
    </LaunchDoorBoundary>
  );
}

const styles = StyleSheet.create({
  overlay: {
    backgroundColor: LAUNCH_INK,
    zIndex: 1000,
    elevation: 1000,
  },
  mark: {
    position: "absolute",
  },
  wordMask: {
    position: "absolute",
    overflow: "hidden",
  },
});
