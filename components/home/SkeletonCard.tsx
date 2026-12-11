// SkeletonCard — the Home deck's loading placeholder, drawn as the exact
// screen that's about to land, so loading → loaded is a fill-in, not a
// layout change (2026-12):
//
//   sponsor   — the hero photo card: role chip top-left, name, subline and
//               the frosted stat grid at the bottom (SponsorApplicantCard
//               + ApplicantHeroCard + RoleChip)
//   applicant — the role brief: logo panel, the title band with its stat
//               grid, and the "your way in" row under the card (JobBriefCard)
//
// plus a ghost of the floating decision controls where DecisionPills sits.
// The card's height comes from the same stage math the real cards use
// (stageLayout), fed by this view's own measured height — HomeView renders
// it in the same flex box (cardStage) the real card gets. Nothing below the
// card: the record under a real card is hidden at rest (RevealOnScroll).
//
// A soft light sweeps across every block in step; Reduce Motion gets
// static blocks.

import React, { useEffect, useState } from "react";
import {
  Platform,
  StyleSheet,
  View,
  useWindowDimensions,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import Animated, {
  Easing,
  type SharedValue,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from "react-native-reanimated";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import { Colors, Spacing } from "@/constants/theme";
import { shouldStackForFontScale } from "@/lib/responsive";
import { QUIET_FILL } from "./sponsor/Eyebrow";
import {
  FLOATING_NAV_CLEARANCE,
  SEGMENT_MIN_HEIGHT,
  SEGMENT_STACK_GAP,
  floatingActionsBottom,
  heroOpeningMinHeight,
  heroPhotoHeight,
  pillsReserve,
} from "./sponsor/stageLayout";

const BASE = QUIET_FILL;
/** Stubs drawn ON a card read lighter than the card itself. */
const ON_CARD = "rgba(255,255,255,0.7)";
const SWEEP_MS = 1400;
/** JobBriefCard's "your way in" row as it usually measures: 14pt top pad
 * + eyebrow, title and one detail line (the real card measures it; this is
 * the common case, so the card lands within a few points). */
const WAY_IN_HEIGHT = 70;

/** One placeholder block with the travelling light. */
function Block({
  progress,
  style,
  onCard = false,
}: {
  progress: SharedValue<number> | null;
  style?: StyleProp<ViewStyle>;
  onCard?: boolean;
}) {
  const [w, setW] = useState(0);
  const band = Math.max(80, w * 0.5);
  const sweep = useAnimatedStyle(() => ({
    transform: [{ translateX: -band + (progress?.value ?? 0) * (w + band) }],
  }));
  return (
    <View
      style={[styles.block, { backgroundColor: onCard ? ON_CARD : BASE }, style]}
      onLayout={(e) => setW(Math.round(e.nativeEvent.layout.width))}
    >
      {progress && w > 0 ? (
        <Animated.View style={[styles.band, { width: band }, sweep]}>
          <Svg width={band} height="100%" preserveAspectRatio="none">
            <Defs>
              <LinearGradient id="skeletonSweep" x1="0" y1="0" x2="1" y2="0">
                <Stop offset="0" stopColor="#FFFFFF" stopOpacity={0} />
                <Stop offset="0.5" stopColor="#FFFFFF" stopOpacity={0.6} />
                <Stop offset="1" stopColor="#FFFFFF" stopOpacity={0} />
              </LinearGradient>
            </Defs>
            <Rect x="0" y="0" width={band} height="100%" fill="url(#skeletonSweep)" />
          </Svg>
        </Animated.View>
      ) : null}
    </View>
  );
}

/** Two rows of two cells, like the real stat grids. */
function GridStub({ progress }: { progress: SharedValue<number> | null }) {
  return (
    <View style={styles.gridRows}>
      {[0, 1].map((r) => (
        <View key={r} style={styles.gridRow}>
          {[0, 1].map((c) => (
            <View key={c} style={styles.gridCell}>
              <Block progress={progress} style={styles.cellLabel} />
              <Block progress={progress} style={styles.cellValue} />
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}

interface SkeletonCardProps {
  variant: "sponsor" | "applicant";
}

export function SkeletonCard({ variant }: SkeletonCardProps) {
  const reduceMotion = useReducedMotion();
  const progress = useSharedValue(0);
  useEffect(() => {
    if (reduceMotion) return;
    progress.value = withRepeat(
      withTiming(1, { duration: SWEEP_MS, easing: Easing.inOut(Easing.quad) }),
      -1,
      false,
    );
  }, [progress, reduceMotion]);
  const p = reduceMotion ? null : progress;

  // Same stage math as the real cards.
  const { height: windowHeight, fontScale } = useWindowDimensions();
  const [stageHeight, setStageHeight] = useState<number | null>(null);
  const stacked = shouldStackForFontScale(fontScale);
  const bottom = floatingActionsBottom(Platform.OS);
  const opening = heroOpeningMinHeight(
    stageHeight,
    windowHeight,
    pillsReserve(bottom, stacked),
  );
  const cardHeight = heroPhotoHeight(
    opening,
    variant === "applicant" ? WAY_IN_HEIGHT : 0,
    0,
  );

  return (
    <View
      style={styles.root}
      onLayout={(e) => {
        const h = Math.round(e.nativeEvent.layout.height);
        setStageHeight((prev) => (prev === h ? prev : h));
      }}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel="Loading"
    >
      <View style={styles.heroWrap}>
        {variant === "sponsor" ? (
          <View style={[styles.photo, { height: cardHeight }]}>
            <Block progress={p} style={StyleSheet.absoluteFill} />
            <Block progress={p} onCard style={styles.chip} />
            <View style={styles.photoBottom}>
              <Block progress={p} onCard style={styles.name} />
              <Block progress={p} onCard style={styles.subline} />
              <View style={[styles.grid, styles.gridOnPhoto]}>
                <GridStub progress={p} />
              </View>
            </View>
          </View>
        ) : (
          <>
            <View style={[styles.brief, { height: cardHeight }]}>
              <View style={styles.logoPanel}>
                <View style={styles.logoTile} />
              </View>
              <View style={styles.band}>
                <Block progress={p} style={styles.title} />
                <Block progress={p} style={styles.subline} />
                <View style={[styles.grid, styles.gridOnBand]}>
                  <GridStub progress={p} />
                </View>
              </View>
            </View>
            <View style={styles.wayIn}>
              <Block progress={p} style={styles.avatar} />
              <View style={styles.wayInText}>
                <Block progress={p} style={styles.wayInEyebrow} />
                <Block progress={p} style={styles.wayInLine} />
              </View>
            </View>
          </>
        )}
      </View>

      {/* Ghost of the decision controls, at DecisionPills' resting spot
          with the tab bar showing (HomeView lifts them by the clearance). */}
      <View
        style={[styles.pillsRow, { bottom: bottom + FLOATING_NAV_CLEARANCE }]}
        pointerEvents="none"
      >
        <View style={[styles.pills, stacked && styles.pillsStacked]}>
          <Block progress={p} style={stacked ? styles.pillWide : styles.pillRound} />
          <Block progress={p} style={[styles.pillWide, !stacked && styles.pillFlex]} />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  // The real card's footprint: the page padding cancelled (sponsorV2Bleed),
  // then the card's own 16pt gutters and 8pt top (heroWrap).
  root: { flex: 1, marginHorizontal: -Spacing.xxl },
  heroWrap: { paddingHorizontal: 16, paddingTop: 8 },
  block: { overflow: "hidden", borderRadius: 6 },
  band: {
    backgroundColor: Colors.surface,
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 18,
  },

  // ── Sponsor: the photo card ──
  photo: { borderRadius: 24, overflow: "hidden", justifyContent: "flex-end" },
  chip: {
    position: "absolute",
    top: 14,
    left: 14,
    width: 210,
    height: 38,
    borderRadius: 19,
  },
  photoBottom: { paddingHorizontal: 20, paddingBottom: 20 },
  name: { height: 32, width: "64%", borderRadius: 8 },
  subline: { height: 14, width: "46%", marginTop: 10 },
  grid: { marginTop: 16, borderRadius: 16, padding: 17 },
  gridOnPhoto: { backgroundColor: "rgba(255,255,255,0.35)" },
  gridOnBand: {
    backgroundColor: Colors.paper,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  gridRows: { gap: 14 },
  gridRow: { flexDirection: "row", gap: 14 },
  gridCell: { flex: 1, gap: 6 },
  cellLabel: { height: 10, width: "55%", borderRadius: 4 },
  cellValue: { height: 20, width: "75%", borderRadius: 5 },

  // ── Applicant: the role brief ──
  brief: { borderRadius: 24, overflow: "hidden", backgroundColor: BASE },
  logoPanel: { flex: 1, minHeight: 120, alignItems: "center", justifyContent: "center" },
  logoTile: {
    width: 112,
    height: 112,
    borderRadius: 26,
    backgroundColor: ON_CARD,
  },
  title: { height: 30, width: "78%", borderRadius: 8 },
  wayIn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 4,
    paddingTop: 14,
  },
  avatar: { width: 46, height: 46, borderRadius: 23 },
  wayInText: { flex: 1, gap: 7 },
  wayInEyebrow: { height: 10, width: "30%", borderRadius: 4 },
  wayInLine: { height: 14, width: "58%" },

  // ── Ghost decision controls (DecisionPills' row) ──
  pillsRow: { position: "absolute", left: 0, right: 0, paddingHorizontal: 16 },
  pills: {
    width: "100%",
    maxWidth: 370,
    alignSelf: "center",
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  pillsStacked: { flexDirection: "column", alignItems: "stretch", gap: SEGMENT_STACK_GAP },
  pillRound: {
    width: SEGMENT_MIN_HEIGHT,
    height: SEGMENT_MIN_HEIGHT,
    borderRadius: SEGMENT_MIN_HEIGHT / 2,
  },
  pillWide: { height: SEGMENT_MIN_HEIGHT, borderRadius: SEGMENT_MIN_HEIGHT / 2 },
  pillFlex: { flex: 1 },
});
