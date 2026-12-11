// LaunchDoor — the cold-start brand moment.
//
// iOS only allows a still image as the launch screen, so the native
// splash (app.json → expo-splash-screen) shows the B with its door SHUT:
// assets/images/splash-door.png, a pixel-exact render of doorPath(0),
// centred at SPLASH_MARK_WIDTH on ink. This overlay mounts on the very
// first JS frame drawing exactly that, so the handoff from native to JS
// is invisible. Then one of two cuts plays on one master clock:
//
// FULL (3.1s): the very first launch, and the first launch of each new
// app version (lib/launchMode.ts).
//   1. The sealed B holds for a beat (still the "launch screen" to the eye).
//   2. The latch gives: a hairline crack opens down the door frame.
//   3. The door swings open on a damped spring: the whole door panel,
//      lower bowl included, turns toward the viewer, passes open by ~2.5%
//      and settles exactly on the real mark (launchDoorPath.ts). The
//      camera eases in toward the doorway meanwhile.
//   4. The camera pulls back; the mark glides left into lockup position
//      and "BackChannel" draws out beside it.
//   5. A held beat on the finished lockup, then the stage lifts and fades.
//
// SHORT (0.9s): every other cold start. Same latch and swing, compressed,
// with only a slight lean in. No pull-back, no wordmark, no haptics.
//
// SKIP: a cold start from a notification tap or a link. The sealed B
// just fades, since the person came for one specific screen.
//
// Same "quiet money" vocabulary as the other films (cinema/engine.tsx):
// ink and paper, no glow or light effects. The full cut has two soft
// haptic ticks (the latch, the name).
//
// Behaviour guarantees:
//   - Tap anywhere to skip (a quick fade from wherever it is).
//   - Reduce Motion: no swing or camera move. The finished mark (lockup
//     on the full cut) is shown and simply fades. Screen reader: skipped
//     immediately, so VoiceOver lands on the real first screen at once.
//   - It can never get stuck: a JS timer finishes it even if the UI-
//     thread animation is interrupted, and a render error just removes it.
//   - Plain absolutely-positioned View: deliberately NOT expo-splash-
//     screen's preventAutoHideAsync/hideAsync (see app/_layout.tsx's font
//     comment for the touch bug that choreography caused).

import { LOCKUP_WORD } from "@/assets/brand/BackChannelLogo";
import { Colors } from "@/constants/theme";
import { useLaunchIntro, type LaunchMode } from "@/lib/launchIntro";
import { markFullFilmPlayed, resolveLaunchMode } from "@/lib/launchMode";
import { useScreenReader } from "@/lib/useScreenReader";
import { StatusBar } from "expo-status-bar";
import React, { Component, useCallback, useEffect, useRef, useState } from "react";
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
import { doorPath, MARK_VIEWBOX, swing } from "./launchDoorPath";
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
export const LAUNCH_INK = Colors.ink;
export const LAUNCH_IVORY = "#F4F1EA";
/** Width (pt) of the closed B on the native splash = app.json imageWidth. */
export const SPLASH_MARK_WIDTH = 150;

// ── Timing (fractions of each cut's own clock) ──────────────────────────
type Span = readonly [number, number];
interface Cut {
  ms: number;
  crack: Span; // the latch gives: a hairline opens
  door: Span; // the swing, on a spring
  push: Span; // camera leans in
  pushScale: number; // how far (× splash size)
  pull: Span | null; // camera pulls back to the lockup
  name: Span | null; // wordmark draws out
  exit: Span; // stage lifts and fades
  restAt: number; // a frame where the finished mark is at rest
  beats: readonly CinemaBeat[];
}

const FULL: Cut = {
  ms: 3100,
  crack: [0.06, 0.09],
  door: [0.11, 0.47],
  push: [0.04, 0.42],
  pushScale: 1.32,
  pull: [0.36, 0.68],
  name: [0.62, 0.88],
  exit: [0.9, 1],
  restAt: 0.89,
  beats: [
    { at: 0.065, kind: "tick" }, // the latch gives
    { at: 0.66, kind: "tick" }, // the name arrives
  ],
};

const SHORT: Cut = {
  ms: 900,
  crack: [0, 0.07],
  door: [0.08, 0.62],
  push: [0, 0.62],
  pushScale: 1.04,
  pull: null,
  name: null,
  exit: [0.58, 1],
  restAt: 0.58,
  beats: [],
};

/** How far the latch cracks the door before the swing takes over. */
const CRACK = 0.025;
const SKIP_MS = 280;
const REDUCED_HOLD_MS = 650;
/** Longest the overlay can stay, decision wait included. */
const FAILSAFE_MS = FULL.ms + 2000;
/** The layout is sized for the biggest lean, and only ever scaled down. */
const LAYOUT_SCALE = FULL.pushScale;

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

  // Until the mode is known the overlay holds the sealed B, which is
  // identical to the native splash, so the wait (≤350ms) is invisible.
  const [mode, setMode] = useState<LaunchMode | null>(null);
  const cut = mode === "full" ? FULL : SHORT;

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
  const layoutW = SPLASH_MARK_WIDTH * LAYOUT_SCALE;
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

  const fadeOut = useCallback(() => {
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

  // ── Which cut ──
  useEffect(() => {
    let live = true;
    resolveLaunchMode().then((m) => {
      if (live) setMode(m);
    });
    const failsafe = setTimeout(finish, FAILSAFE_MS);
    return () => {
      live = false;
      clearTimeout(failsafe);
    };
  }, [finish]);

  // ── Clock ──
  useEffect(() => {
    if (!mode) return;
    if (mode === "skip") {
      fadeOut();
      return;
    }
    if (mode === "full") markFullFilmPlayed();
    const c = mode === "full" ? FULL : SHORT;
    const done = (fin?: boolean) => {
      "worklet";
      if (fin) runOnJS(finish)();
    };
    if (reduceMotion) {
      master.value = c.restAt;
      master.value = withDelay(
        REDUCED_HOLD_MS,
        withTiming(
          1,
          {
            duration: (1 - c.restAt) * c.ms,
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
          duration: c.ms,
          easing: Easing.linear,
          reduceMotion: ReduceMotion.Never,
        },
        done,
      );
    }
    return () => cancelAnimation(master);
  }, [mode, master, reduceMotion, finish, fadeOut]);

  useCinemaHaptics(master, cut.beats);

  useEffect(() => {
    if (screenReader) finish();
  }, [screenReader, finish]);

  const crack = cut.crack;
  const door = cut.door;
  const push = cut.push;
  const pushScale = cut.pushScale;
  const pull = cut.pull;
  const name = cut.name;
  const exit = cut.exit;

  const doorProps = useAnimatedProps(() => {
    const t = master.value;
    const k = CRACK * settle(win(t, crack[0], crack[1]));
    return { d: doorPath(k + (1 - k) * swing(win(t, door[0], door[1]))) };
  });

  const markStyle = useAnimatedStyle(() => {
    const t = master.value;
    const lean = easeInOut(win(t, push[0], push[1]));
    const back = pull ? easeInOut(win(t, pull[0], pull[1])) : 0;
    const leaned = 1 + (pushScale - 1) * lean; // × splash size
    const shown = leaned + (endScale - leaned) * back;
    return {
      transform: [
        { translateX: markEndX * back },
        { scale: shown / LAYOUT_SCALE },
      ],
    };
  });

  const wordMaskStyle = useAnimatedStyle(() => {
    const p = name ? settle(win(master.value, name[0], name[1])) : 0;
    return { width: wordW * p, opacity: Math.min(1, p * 1.6) };
  });
  const wordInnerStyle = useAnimatedStyle(() => {
    const p = name ? settle(win(master.value, name[0], name[1])) : 0;
    return { transform: [{ translateX: (1 - p) * -14 }] };
  });

  const stageStyle = useAnimatedStyle(() => {
    const e = easeIn(win(master.value, exit[0], exit[1]));
    return {
      opacity: 1 - e,
      transform: [{ translateY: -10 * e }, { scale: 1 + 0.035 * e }],
    };
  });
  const overlayStyle = useAnimatedStyle(() => {
    const e = easeIn(win(master.value, exit[0], exit[1]));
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
      <Pressable style={StyleSheet.absoluteFill} onPress={fadeOut}>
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
