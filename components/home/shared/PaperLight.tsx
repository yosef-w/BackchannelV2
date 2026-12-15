// PaperLight — the cards' paper (2026-12-13, "paper with grain"): warm white
// lit from above, a fine grain tile over it, like printed card stock.
// Neutral on purpose: the app is ink and paper, and company colors read as
// foreign to it. Shared by the job card's hero and the sponsor card's fact
// band, so the two sides of the deck are cut from the same stock.
//
// Absolute-fill and non-interactive: drop it in as the first child of any
// view with `overflow: "hidden"` and lay content on top.

import React from "react";
import { Image, StyleSheet, View } from "react-native";
import Svg, { Defs, RadialGradient, Rect, Stop } from "react-native-svg";

export const PAPER_TOP = "#FFFFFF";
export const PAPER_MID = "#F5F4EF";
export const PAPER_LOW = "#ECEBE5";
const GRAIN = require("@/assets/textures/grain.png");

export function PaperLight({ id = "paperLight" }: { id?: string }) {
  return (
    <View style={StyleSheet.absoluteFill} pointerEvents="none">
      <Svg style={StyleSheet.absoluteFill} preserveAspectRatio="none">
        <Defs>
          <RadialGradient id={id} cx="50%" cy="0%" rx="120%" ry="72%">
            <Stop offset="0" stopColor={PAPER_TOP} stopOpacity={1} />
            <Stop offset="0.6" stopColor={PAPER_MID} stopOpacity={1} />
            <Stop offset="1" stopColor={PAPER_LOW} stopOpacity={1} />
          </RadialGradient>
        </Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill={`url(#${id})`} />
      </Svg>
      {/* Under everything you read, so it never touches the type. */}
      <Image
        source={GRAIN}
        resizeMode="repeat"
        style={styles.grain}
        accessibilityIgnoresInvertColors
      />
    </View>
  );
}

const styles = StyleSheet.create({
  grain: { width: "100%", height: "100%" },
});
