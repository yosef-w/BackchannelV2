// The lifted card: the hero and its strip as one object you could pick up —
// a soft layered shadow and a hairline edge — with the rest of the deck
// peeking out underneath (two cards at most; none once this is the last
// one). The peek is always reserved below the card so every card in a deck
// lays out the same, last one included. Its own file with no icon imports,
// so the loading card can use it too.

import React from "react";
import { StyleSheet, View } from "react-native";
import { Colors } from "@/constants/theme";

/** Matches CardParts' CARD_RADIUS (every Home card's corner). */
const RADIUS = 24;

/** How far each card behind shows below the one in front. */
export const STACK_STEP = 11;
/** Space reserved under the card for the cards behind (two steps). */
export const STACK_PEEK = STACK_STEP * 2;
const STACK_INSET = 14;
const STACK_TONES = ["#DCDCD5", "#E9E9E4"] as const;

export function LiftedCard({
  behind,
  children,
}: {
  /** Cards still to come after this one (only up to two are drawn). */
  behind: number;
  children: React.ReactNode;
}) {
  const count = Math.max(0, Math.min(2, Math.floor(behind)));
  return (
    <View style={styles.liftWrap}>
      <View>
        {Array.from({ length: count }).map((_, k) => {
          // Farthest first, so the nearer card paints over it.
          const i = count - k;
          return (
            <View
              key={i}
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
              ]}
            />
          );
        })}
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
