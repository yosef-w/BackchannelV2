// The lifted card: the hero and its strip as one object you could pick up —
// a soft layered shadow and a hairline edge — with the rest of the deck
// peeking out underneath (two cards at most; none once this is the last
// one). The peek is always reserved below the card so every card in a deck
// lays out the same, last one included. Given the deck's scroll, it settles
// flat as the record below fades in and lifts again at the top. Its own
// file with no icon imports, so the loading card can use it too.

import React from "react";
import { StyleSheet, View } from "react-native";
import Animated, {
  Extrapolation,
  interpolate,
  useAnimatedStyle,
  useDerivedValue,
  useReducedMotion,
  type SharedValue,
} from "react-native-reanimated";
import { REVEAL_END, REVEAL_START } from "../RevealOnScroll";
import { Colors } from "@/constants/theme";

/** Matches CardParts' CARD_RADIUS (every Home card's corner). */
const RADIUS = 24;

/** How far each card behind shows below the one in front. */
export const STACK_STEP = 11;
/** Space reserved under the card for the cards behind (two steps). */
export const STACK_PEEK = STACK_STEP * 2;
const STACK_INSET = 14;
const STACK_TONES = ["#DCDCD5", "#E9E9E4"] as const;

/** Scroll → 0 (raised) … 1 (settled flat), over the record's fade-in. */
function useSettle(scrollY: SharedValue<number> | undefined) {
  const reduceMotion = useReducedMotion();
  return useDerivedValue(() => {
    if (!scrollY) return 0;
    const p = interpolate(scrollY.value, [REVEAL_START, REVEAL_END], [0, 1], Extrapolation.CLAMP);
    // Reduce Motion: no in-between, just raised or flat.
    return reduceMotion ? (p > 0 ? 1 : 0) : p;
  }, [scrollY, reduceMotion]);
}

function StackCard({ i, settle }: { i: number; settle: SharedValue<number> }) {
  // Tucks up under the card and fades as the page settles.
  const style = useAnimatedStyle(() => ({
    opacity: 1 - settle.value,
    transform: [{ translateY: -i * STACK_STEP * settle.value }],
  }));
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.stackCard,
        {
          left: i * STACK_INSET,
          right: i * STACK_INSET,
          top: i * STACK_STEP,
          bottom: -i * STACK_STEP,
          backgroundColor: STACK_TONES[i - 1],
        },
        style,
      ]}
    />
  );
}

export function LiftedCard({
  behind,
  scrollY,
  children,
}: {
  /** Cards still to come after this one (only up to two are drawn). */
  behind: number;
  /**
   * The deck's scroll offset. When given, the card settles flat (shadow
   * and the cards behind ease away) over the same stretch the record below
   * fades in (RevealOnScroll), and lifts again back at the top: raised means
   * "the card you're deciding on", not decoration that rides along while
   * you read. Tracks the finger directly, no timer.
   */
  scrollY?: SharedValue<number>;
  children: React.ReactNode;
}) {
  const count = Math.max(0, Math.min(2, Math.floor(behind)));
  const settle = useSettle(scrollY);
  // The shadow lives on its own layer so it can fade (a boxShadow itself
  // isn't animated); the thin edge stays, so a flat card keeps an outline.
  const shadow = useAnimatedStyle(() => ({ opacity: 1 - settle.value }));
  return (
    <View style={styles.liftWrap}>
      <View>
        {Array.from({ length: count }).map((_, k) => {
          // Farthest first, so the nearer card paints over it.
          const i = count - k;
          return <StackCard key={i} i={i} settle={settle} />;
        })}
        <Animated.View pointerEvents="none" style={[styles.shadow, shadow]} />
        <View style={styles.lifted}>
          {children}
          <View pointerEvents="none" style={styles.liftEdge} />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  liftWrap: { paddingBottom: STACK_PEEK },
  stackCard: {
    position: "absolute",
    borderRadius: RADIUS,
    boxShadow: "0 8px 20px -10px rgba(10,10,10,0.2)",
  },
  lifted: {
    borderRadius: RADIUS,
    backgroundColor: Colors.paper,
  },
  shadow: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderRadius: RADIUS,
    backgroundColor: Colors.paper,
    boxShadow:
      "0 1px 2px rgba(10,10,10,0.08), 0 10px 24px -6px rgba(10,10,10,0.18), 0 28px 48px -18px rgba(10,10,10,0.22)",
  },
  liftEdge: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    borderRadius: RADIUS,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(10,10,10,0.08)",
  },
});
