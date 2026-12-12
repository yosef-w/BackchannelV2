// CardParts — the pieces both Home cards are built from (2026-12, "one
// card, two sides"; docs/HOME_DECK.md). The sponsor sees a person, the
// applicant sees a role, but each card has the same layers made of the same
// materials:
//   hero (dark, full-bleed) → GlassTag (where you stand) → name or title →
//   FrostedLedger (four facts) → ConnectionStrip (the other side's stake,
//   joined under the hero) → the read.
// Change a material here and both sides move together.

import { BlurView } from "expo-blur";
import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { PressableScale } from "@/components/ui/PressableScale";
import { ChevronRight } from "@/components/ui/icons";
import { Colors, Fonts, Glass } from "@/constants/theme";
import { FontScale } from "@/lib/responsive";
import type { StatCell } from "../sponsor/model";

/** Corner radius of every Home card (hero top, strip bottom). */
export const CARD_RADIUS = 24;

/** What the hero is drawn on: a dark photo, or the light company card. */
export type Surface = "ink" | "paper";

/** "Where you stand", on the hero: a frosted pill with a status dot. */
export function GlassTag({
  text,
  tone = "go",
  surface = "ink",
}: {
  text: string;
  /** go: a strong fit. amber: a partial one. */
  tone?: "go" | "amber";
  /** ink: frosted over a photo. paper: a white pill on a light card. */
  surface?: Surface;
}) {
  const light = surface === "paper";
  return (
    <View style={[styles.tag, light && styles.tagLight]} accessible accessibilityLabel={text}>
      {light ? null : (
        <>
          <BlurView tint="dark" intensity={25} style={StyleSheet.absoluteFill} />
          <View style={[StyleSheet.absoluteFill, styles.tint]} />
        </>
      )}
      <View
        style={[
          styles.dot,
          tone === "go" ? (light ? styles.dotGoLight : styles.dotGo) : light ? styles.dotAmberLight : styles.dotAmber,
        ]}
      />
      <Text style={[styles.tagText, light && styles.textInk]} maxFontSizeMultiplier={FontScale.control}>
        {text}
      </Text>
    </View>
  );
}

/** The four decisive facts, frosted over the hero. 2×2, values in serif. */
export function FrostedLedger({
  cells,
  surface = "ink",
}: {
  cells: StatCell[];
  /** ink: frosted over a photo. paper: a white box on a light card. */
  surface?: Surface;
}) {
  const light = surface === "paper";
  const shown = cells.slice(0, 4);
  if (shown.length === 0) return null;
  const rows: StatCell[][] = [];
  for (let i = 0; i < shown.length; i += 2) rows.push(shown.slice(i, i + 2));
  return (
    <View style={[styles.grid, light && styles.gridLight]}>
      {light ? null : (
        <>
          <BlurView tint="dark" intensity={25} style={StyleSheet.absoluteFill} />
          <View style={[StyleSheet.absoluteFill, styles.tint]} />
        </>
      )}
      {rows.map((row, i) => (
        <View key={i} style={[styles.gridRow, i > 0 && styles.gridRowGap]}>
          {row.map((cell) => (
            <View key={cell.label} style={styles.cell}>
              <Text style={[styles.cellLabel, light && styles.labelMuted]} numberOfLines={1}>
                {cell.label.toUpperCase()}
              </Text>
              <Text style={[styles.cellValue, light && styles.textInk]} numberOfLines={2}>
                {cell.value}
              </Text>
            </View>
          ))}
          {row.length === 1 ? <View style={styles.cell} /> : null}
        </View>
      ))}
    </View>
  );
}

/**
 * Joined under the hero: what the other side brings. The applicant sees the
 * sponsor who can refer them; the sponsor sees their own role and how this
 * person fits it.
 */
export function ConnectionStrip({
  lead,
  eyebrow,
  title,
  detail,
  onPress,
  accessibilityLabel,
}: {
  lead: React.ReactNode;
  eyebrow: string;
  title: string;
  detail?: string | null;
  onPress?: () => void;
  accessibilityLabel?: string;
}) {
  const body = (
    <>
      {lead}
      <View style={styles.stripText}>
        <Text style={styles.stripEyebrow} maxFontSizeMultiplier={FontScale.label}>
          {eyebrow.toUpperCase()}
        </Text>
        <Text style={styles.stripTitle}>{title}</Text>
        {detail ? <Text style={styles.stripDetail}>{detail}</Text> : null}
      </View>
      {onPress ? <ChevronRight size={18} color={Colors.muted} strokeWidth={2.2} /> : null}
    </>
  );
  if (!onPress) {
    return (
      <View style={styles.strip} accessible accessibilityLabel={accessibilityLabel ?? `${eyebrow}. ${title}. ${detail ?? ""}`}>
        {body}
      </View>
    );
  }
  return (
    <PressableScale
      pressedScale={0.985}
      onPress={onPress}
      style={styles.strip}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? `${eyebrow}. ${title}. ${detail ?? ""}`}
    >
      {body}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  tint: { backgroundColor: "rgba(255,255,255,0.10)" },
  tag: {
    alignSelf: "flex-start",
    minHeight: 28,
    borderRadius: 14,
    paddingHorizontal: 11,
    marginBottom: 10,
    overflow: "hidden",
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.26)",
  },
  dot: { width: 7, height: 7, borderRadius: 4 },
  dotGo: { backgroundColor: Colors.goOnInk },
  dotAmber: { backgroundColor: Colors.amberOnInk },
  tagText: { fontFamily: Fonts.sansSemiBold, fontSize: 13, color: Colors.paper },
  // On the light card: a white pill on a hairline, ink text, AA-safe dots.
  tagLight: { backgroundColor: "rgba(255,255,255,0.86)", borderColor: Glass.hairline },
  dotGoLight: { backgroundColor: Colors.go },
  dotAmberLight: { backgroundColor: Colors.pending },
  textInk: { color: Colors.ink },
  labelMuted: { color: Colors.muted },

  grid: {
    marginTop: 16,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.22)",
    overflow: "hidden",
    padding: 17,
  },
  gridLight: { backgroundColor: Colors.paper, borderColor: Colors.border },
  gridRow: { flexDirection: "row", gap: 14 },
  gridRowGap: { marginTop: 14 },
  cell: { flex: 1, minWidth: 0 },
  cellLabel: {
    fontFamily: Fonts.sansMedium,
    fontSize: 11,
    lineHeight: 14,
    letterSpacing: 1.5,
    color: "rgba(255,255,255,0.7)",
  },
  cellValue: {
    fontFamily: Fonts.serif,
    fontSize: 20,
    lineHeight: 24,
    color: Colors.paper,
    marginTop: 2,
  },

  strip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: Glass.group,
    borderBottomLeftRadius: CARD_RADIUS,
    borderBottomRightRadius: CARD_RADIUS,
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  stripText: { flex: 1, minWidth: 0 },
  stripEyebrow: {
    fontFamily: Fonts.sansSemiBold,
    fontSize: 11,
    lineHeight: 14,
    letterSpacing: 1.5,
    color: Colors.muted,
  },
  stripTitle: {
    fontFamily: Fonts.sansSemiBold,
    fontSize: 15.5,
    lineHeight: 20,
    color: Colors.ink,
    marginTop: 3,
  },
  stripDetail: {
    fontFamily: Fonts.sans,
    fontSize: 13,
    lineHeight: 18,
    color: Colors.muted,
    marginTop: 1,
  },
});
