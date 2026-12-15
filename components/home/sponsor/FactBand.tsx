// FactBand — the paper band joined under the sponsor card's photo
// (2026-12-15, "photo plus a fact band"). The facts used to sit in a
// frosted 2×2 box ON the photo and, with the tag and the name, covered two
// thirds of it. Here they sit on the job card's paper (PaperLight), in the
// same voice as its ledger — small caps labels over serif values — split by
// hairlines. Layout comes from factBandLayout.ts (columns or a stacked list).
//
// Visual only: the card is one grouped accessibility element whose label
// already reads every fact shown here.

import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { Colors, Fonts } from "@/constants/theme";
import { FontScale } from "@/lib/responsive";
import {
  BAND_PAD_X,
  CELL_PAD_X,
  LABEL_SIZE,
  LABEL_TRACKING,
  VALUE_SIZE,
  type FactBandMode,
} from "./factBandLayout";
import type { StatCell } from "./model";
import { PaperLight } from "../shared/PaperLight";

export function FactBand({ cells, mode }: { cells: StatCell[]; mode: FactBandMode }) {
  if (cells.length === 0) return null;
  return (
    <View style={styles.band}>
      <PaperLight id="bandLight" />
      {mode === "columns" ? (
        <View style={styles.columns}>
          {cells.map((c, i) => (
            <View key={c.label} style={[styles.cell, i > 0 && styles.cellDivided]}>
              <Text style={styles.label} numberOfLines={1} maxFontSizeMultiplier={FontScale.label}>
                {c.label.toUpperCase()}
              </Text>
              <Text
                style={styles.value}
                numberOfLines={2}
                adjustsFontSizeToFit
                minimumFontScale={0.85}
              >
                {c.value}
              </Text>
            </View>
          ))}
        </View>
      ) : (
        <View style={styles.list}>
          {cells.map((c, i) => (
            <View key={c.label} style={[styles.listRow, i > 0 && styles.listRowDivided]}>
              <Text style={styles.label} maxFontSizeMultiplier={FontScale.label}>
                {c.label.toUpperCase()}
              </Text>
              <Text style={[styles.value, styles.listValue]}>{c.value}</Text>
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  band: {
    overflow: "hidden",
    // Where the photo meets the paper: a hairline, so the edge is cut
    // clean rather than left to the photo's darkest pixels.
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: "rgba(10,10,10,0.18)",
  },
  columns: {
    flexDirection: "row",
    paddingHorizontal: BAND_PAD_X,
    paddingVertical: 13,
  },
  cell: { flex: 1, minWidth: 0, paddingHorizontal: CELL_PAD_X },
  cellDivided: {
    borderLeftWidth: StyleSheet.hairlineWidth,
    borderLeftColor: Colors.border,
  },
  label: {
    fontFamily: Fonts.sansMedium,
    fontSize: LABEL_SIZE,
    lineHeight: 15,
    letterSpacing: LABEL_TRACKING,
    color: Colors.muted,
  },
  value: {
    fontFamily: Fonts.serif,
    fontSize: VALUE_SIZE,
    lineHeight: 23,
    color: Colors.ink,
    marginTop: 3,
  },
  list: { paddingHorizontal: BAND_PAD_X + CELL_PAD_X, paddingVertical: 6 },
  listRow: { paddingVertical: 9 },
  listRowDivided: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Colors.border,
  },
  listValue: { marginTop: 2 },
});
