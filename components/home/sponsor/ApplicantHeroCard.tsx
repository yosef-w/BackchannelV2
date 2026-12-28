// ApplicantHeroCard — the "hero" opening (Tori's Figma, "Back Channel"
// 151:11194): a full-bleed portrait with the name laid over a soft dark
// fade, and the decisive numbers on a paper band joined under the photo.
//
// 2026-12-15, "photo plus a fact band": the tag, the name and a frosted 2×2
// grid of facts used to share the photo and covered two thirds of it, which
// left the face about 80pt. The facts moved to FactBand (the job card's
// paper and ledger voice, so the two sides of the deck match), the
// "Strong match" tag moved into the strip under the card (it stays on the
// photo only when there's no strip), and the fade now starts just above the
// name instead of 20% down. The face gets about 2.5× the room.
//
// The card's HEIGHT still comes from the composer (SponsorApplicantCard),
// which ends the whole card a clear gap above the floating pills; the photo
// takes whatever the band doesn't. Everything on it is optional by the DATA
// HONESTY RULE, and no photo means an ink card with a serif initial, not a
// stock silhouette. Text is laid out bottom-up and allowed to wrap, so large
// Dynamic Type grows upward into the photo instead of clipping — and the
// fade is placed from the text's measured top, so it grows with it.
//
// Gradient is react-native-svg (expo-linear-gradient isn't in the binary,
// and a native dep would block OTA — runtimeVersion is fingerprint-based).

import { Image } from "expo-image";
import React, { useState } from "react";
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import { Flag } from "@/components/ui/icons";
import { Colors, Fonts } from "@/constants/theme";
import { hitSlopTo44 } from "@/lib/responsive";
import { CARD_RADIUS, GlassTag } from "../shared/CardParts";
import { joinFacts } from "../dossierFacts";
import { FactBand } from "./FactBand";
import type { FactBandLayout } from "./factBandLayout";
import type { ApplicantFacts, RoleContext } from "./model";
import { RoleChip } from "./RoleChip";
import { heroPhotoPosition } from "./photoFraming";
import { HERO_MIN } from "./stageLayout";

interface ApplicantHeroCardProps {
  facts: ApplicantFacts;
  strength: "strong" | null;
  /** The facts on the paper band under the photo (factBandLayout.ts decides how
   * many and how they're laid out). Omitted or empty → no band, and the
   * photo takes the whole card, by the DATA HONESTY RULE. */
  band?: FactBandLayout | null;
  /** The card's height (photo + band), computed by SponsorApplicantCard from
   * the room above the floating pills (stageLayout.heroPhotoHeight). A
   * minHeight, so large Dynamic Type grows the card instead of clipping. */
  height?: number;
  /** The glass tag on the photo. Omitted → "Strong match" when strength is
   * strong, otherwise none. The composer passes null when a strip is joined
   * under the card: the strip says it instead, beside the fit count. */
  tagText?: string | null;
  tagTone?: "go" | "amber";
  /** A ConnectionStrip is joined under it: rounded top, square bottom. */
  joined?: boolean;
  /** Report affordance on the photo's top-right corner (scrim flag). */
  onReport?: () => void;
  /** The role this card is for, as a glass chip on the photo's top-left
   * (RoleChip). Omitted → no chip. */
  role?: RoleContext | null;
  /** "Asked for" / "Suggested for" — the chip's lead words. */
  roleLabel?: string;
  onOpenRoleSwitcher?: () => void;
}

/** The photo never gets shorter than this, band or not: on a small phone
 * the card grows a little rather than squeezing the face out. */
export const PHOTO_MIN = 190;

/** The dark fade under the name, placed from the text's measured top (in
 * photo points): clear until well above the name, darkest at the bottom
 * edge. Four stops, eased, so it never reads as a band. Returns 0–1
 * offsets, strictly increasing. Before the first layout, a safe default. */
export function fadeStops(
  photoH: number,
  textTop: number | null,
): { offset: number; opacity: number }[] {
  if (!(photoH > 0) || textTop === null) {
    return [
      { offset: 0.42, opacity: 0 },
      { offset: 0.58, opacity: 0.22 },
      { offset: 0.72, opacity: 0.5 },
      { offset: 1, opacity: 0.74 },
    ];
  }
  const at = (y: number) => Math.min(0.995, Math.max(0, y / photoH));
  const raw = [
    { offset: at(textTop - 96), opacity: 0 },
    { offset: at(textTop - 40), opacity: 0.22 },
    { offset: at(textTop + 14), opacity: 0.5 },
    { offset: 1, opacity: 0.74 },
  ];
  // Text that grows to the top of the photo squeezes the stops together;
  // keep them ordered so the gradient stays valid.
  for (let i = 1; i < raw.length; i++) {
    if (raw[i].offset <= raw[i - 1].offset) {
      raw[i].offset = Math.min(1, raw[i - 1].offset + 0.001);
    }
  }
  return raw;
}

export function ApplicantHeroCard({
  facts,
  strength,
  band = null,
  tagText,
  tagTone,
  height = HERO_MIN,
  joined = false,
  onReport,
  role = null,
  roleLabel = "Suggested for",
  onOpenRoleSwitcher,
}: ApplicantHeroCardProps) {
  const { fontScale } = useWindowDimensions();
  const photo = (facts.photoUrl || "").trim();
  // Framing: where to crop the photo so the face stays above the name
  // (photoFraming.ts). The photo's own box (card minus band) and the
  // photo's real size (known once it loads) feed it; until then it assumes
  // the square every upload is cropped to. Keyed to the url so a stale size
  // never frames the next applicant's photo.
  const [box, setBox] = useState<{ w: number; h: number } | null>(null);
  const [textTop, setTextTop] = useState<number | null>(null);
  const [textH, setTextH] = useState(0);
  const [natural, setNatural] = useState<{ url: string; w: number; h: number } | null>(null);
  const known = natural && natural.url === photo ? natural : null;
  const hasBand = !!band && band.shown.length > 0;
  const photoH = box?.h ?? Math.max(PHOTO_MIN, height - (hasBand ? 62 : 0));
  const position = heroPhotoPosition({
    imgW: known?.w ?? 1,
    imgH: known?.h ?? 1,
    boxW: box?.w || 370,
    boxH: photoH,
  });
  const subline = joinFacts([facts.currentTitle, facts.currentCompany, facts.location]);
  const tag =
    tagText !== undefined ? tagText : strength === "strong" ? "Strong match" : null;
  const tone = tagTone ?? (strength === "strong" ? "go" : "amber");
  const stops = fadeStops(photoH, textTop);

  const a11y = [
    facts.name || "Applicant",
    subline,
    tag,
    ...(hasBand ? band!.shown.map((c) => `${c.label}: ${c.value}`) : []),
  ]
    .filter(Boolean)
    .join(". ");

  return (
    <View>
    <View
      style={[styles.card, { minHeight: height }, joined ? styles.cardJoined : styles.cardAlone]}
      accessible
      accessibilityRole="summary"
      accessibilityLabel={a11y}
    >
      <View
        style={styles.photo}
        onLayout={(e) => {
          const w = Math.round(e.nativeEvent.layout.width);
          const h = Math.round(e.nativeEvent.layout.height);
          setBox((prev) => (prev && prev.w === w && prev.h === h ? prev : { w, h }));
        }}
      >
        {/* Keyed on the photo's height: it settles a few frames after it
            first mounts (estimate → measured stage → measured strip and
            band), and the native image and gradient views kept the frame
            they were first drawn at — a black band above the photo and a
            fade that stopped short. Remounting them when the height changes
            redraws both at the final size. Only while the deck is settling
            or on rotation. */}
        <View key={Math.round(photoH)} style={StyleSheet.absoluteFill} pointerEvents="none">
          {photo ? (
            <Image
              source={{ uri: photo }}
              style={StyleSheet.absoluteFill}
              contentFit="cover"
              contentPosition={position}
              onLoad={(e) =>
                setNatural({ url: photo, w: e.source.width, h: e.source.height })
              }
              cachePolicy="memory-disk"
              transition={150}
              accessibilityIgnoresInvertColors
            />
          ) : (
            // Centred in the room above the name, not behind it.
            <View style={[styles.initialWrap, { paddingBottom: textH }]} pointerEvents="none">
              <Text style={styles.initial} maxFontSizeMultiplier={1}>
                {(facts.firstName || facts.name || "?").trim().charAt(0).toUpperCase()}
              </Text>
            </View>
          )}

          <Svg
            width="100%"
            height="100%"
            style={StyleSheet.absoluteFill}
            pointerEvents="none"
            preserveAspectRatio="none"
          >
            <Defs>
              <LinearGradient id="heroFade" x1="0" y1="0" x2="0" y2="1">
                {stops.map((st, i) => (
                  <Stop
                    key={i}
                    offset={st.offset}
                    stopColor={Colors.ink}
                    stopOpacity={st.opacity}
                  />
                ))}
              </LinearGradient>
            </Defs>
            <Rect x="0" y="0" width="100%" height="100%" fill="url(#heroFade)" />
          </Svg>
        </View>

        {onReport ? (
          <Pressable
            onPress={onReport}
            style={({ pressed }) => [styles.flag, pressed && styles.flagPressed]}
            hitSlop={hitSlopTo44(30, 30)}
            accessibilityRole="button"
            accessibilityLabel={`Report ${facts.name || "this applicant"}`}
          >
            <Flag size={14} color={Colors.paper} strokeWidth={2.25} />
          </Pressable>
        ) : null}

        <View
          style={styles.bottom}
          onLayout={(e) => {
            const { y, height: h } = e.nativeEvent.layout;
            const top = Math.round(y);
            setTextTop((prev) => (prev === top ? prev : top));
            setTextH((prev) => (Math.abs(prev - h) < 1 ? prev : Math.round(h)));
          }}
        >
          {tag ? <GlassTag text={tag} tone={tone} /> : null}
          <Text style={styles.name} numberOfLines={fontScale > 1.3 ? 3 : 2}>
            {facts.name}
          </Text>
          {subline ? <Text style={styles.subline}>{subline}</Text> : null}
        </View>
      </View>

      {hasBand ? <FactBand cells={band!.shown} mode={band!.mode} /> : null}
    </View>
    {/* Outside the card's grouped a11y element so it stays reachable. */}
    {role ? (
      <View style={styles.chipAnchor} pointerEvents="box-none">
        <RoleChip role={role} label={roleLabel} onPress={onOpenRoleSwitcher} />
      </View>
    ) : null}
    </View>
  );
}

// A soft shadow under the type: invisible on a dark photo, the difference
// between legible and not on a bright one. Same on every line.
const TEXT_SHADOW = {
  textShadowColor: "rgba(10,10,10,0.35)",
  textShadowOffset: { width: 0, height: 1 },
  textShadowRadius: 8,
} as const;

const styles = StyleSheet.create({
  // Top-left, clear of the report flag (14 + 30 + a gap) on the right.
  chipAnchor: { position: "absolute", top: 14, left: 14, right: 58 },
  // Same dark scrim circle HomeView's floating report flag uses, so it
  // reads on any photo.
  flag: {
    position: "absolute",
    top: 14,
    right: 14,
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: "rgba(10,10,10,0.4)",
    alignItems: "center",
    justifyContent: "center",
  },
  flagPressed: { opacity: 0.7 },
  card: {
    width: "100%",
    overflow: "hidden",
    backgroundColor: Colors.ink,
  },
  cardAlone: { borderRadius: CARD_RADIUS },
  cardJoined: { borderTopLeftRadius: CARD_RADIUS, borderTopRightRadius: CARD_RADIUS },
  photo: {
    flexGrow: 1,
    minHeight: PHOTO_MIN,
    justifyContent: "flex-end",
  },
  initialWrap: {
    position: "absolute", top: 0, left: 0, right: 0, bottom: 0,
    alignItems: "center",
    justifyContent: "center",
  },
  initial: {
    fontFamily: Fonts.serif,
    fontSize: 120,
    lineHeight: 136,
    color: Colors.mutedOnInk,
  },
  bottom: {
    // Keeps text that grows at large sizes clear of the chip and flag.
    marginTop: 60,
    paddingHorizontal: 20,
    paddingBottom: 18,
  },
  name: {
    fontFamily: Fonts.serif,
    fontSize: 34,
    lineHeight: 40,
    color: Colors.paper,
    ...TEXT_SHADOW,
  },
  subline: {
    fontFamily: Fonts.sansMedium,
    fontSize: 15,
    lineHeight: 20,
    color: Colors.paper,
    marginTop: 3,
    ...TEXT_SHADOW,
  },
});
