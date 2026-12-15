// SkeletonCard — the Home deck's loading placeholder, drawn as the exact
// screen that's about to land, so loading → loaded is a fill-in, not a
// layout change (2026-12):
//
//   sponsor   — the hero photo card: role chip top-left, name and subline
//               low on the photo, the paper fact band and the "for your
//               role" strip under it (SponsorApplicantCard +
//               ApplicantHeroCard + FactBand + RoleChip)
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

import { LiftedCard, STACK_PEEK } from "./shared/LiftedCard";
import React, { useState } from "react";
import { Platform, StyleSheet, View, useWindowDimensions } from "react-native";
import { Colors, Spacing } from "@/constants/theme";
import { shouldStackForFontScale } from "@/lib/responsive";
import {
  SHIMMER_ON_CARD as ON_CARD,
  ShimmerBlock,
  type ShimmerProgress,
  useShimmer,
} from "@/components/ui/Shimmer";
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
/** JobBriefCard's "your way in" row as it usually measures: 14pt top pad
 * + eyebrow, title and one detail line (the real card measures it; this is
 * the common case, so the card lands within a few points). */
const WAY_IN_HEIGHT = 70;
/** The sponsor card's fact band and joined strip, as they usually measure. */
const FACT_BAND_HEIGHT = 62;
const ROLE_STRIP_HEIGHT = 76;

/** The Home blocks sit on the deck's quiet fill. */
function Block({
  progress,
  style,
  onCard = false,
}: {
  progress: ShimmerProgress;
  style?: React.ComponentProps<typeof ShimmerBlock>["style"];
  onCard?: boolean;
}) {
  return (
    <ShimmerBlock progress={progress} style={style} onCard={onCard} color={onCard ? undefined : BASE} />
  );
}

/** Two rows of two cells, like the real stat grids. */
function GridStub({ progress }: { progress: ShimmerProgress }) {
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
  const p = useShimmer();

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
    (variant === "applicant" ? WAY_IN_HEIGHT : 0) + STACK_PEEK,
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
        {/* Lifted, with the deck behind, like the real card — so nothing
            jumps when it lands. */}
        <LiftedCard behind={2}>
        {variant === "sponsor" ? (
          <View style={[styles.sponsorCard, { height: cardHeight }]}>
            <View style={styles.photo}>
              <Block progress={p} style={StyleSheet.absoluteFill} />
              <Block progress={p} onCard style={styles.chip} />
              <View style={styles.photoBottom}>
                <Block progress={p} onCard style={styles.name} />
                <Block progress={p} onCard style={styles.subline} />
              </View>
            </View>
            <View style={styles.factBand}>
              {[0, 1, 2].map((c) => (
                <View key={c} style={[styles.factCell, c > 0 && styles.factCellDivided]}>
                  <Block progress={p} style={styles.cellLabel} />
                  <Block progress={p} style={styles.cellValue} />
                </View>
              ))}
            </View>
            <View style={styles.roleStrip}>
              <Block progress={p} style={styles.stripLogo} />
              <View style={styles.wayInText}>
                <Block progress={p} style={styles.wayInEyebrow} />
                <Block progress={p} style={styles.wayInLine} />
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
        </LiftedCard>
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
  band: {
    backgroundColor: Colors.surface,
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 18,
  },

  // ── Sponsor: the photo card ──
  sponsorCard: { borderRadius: 24, overflow: "hidden", backgroundColor: Colors.paper },
  photo: { flex: 1, justifyContent: "flex-end" },
  factBand: {
    height: FACT_BAND_HEIGHT,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 6,
    backgroundColor: Colors.surface,
  },
  factCell: { flex: 1, paddingHorizontal: 14, gap: 6 },
  factCellDivided: { borderLeftWidth: StyleSheet.hairlineWidth, borderLeftColor: Colors.border },
  roleStrip: {
    height: ROLE_STRIP_HEIGHT,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 16,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Colors.border,
  },
  stripLogo: { width: 40, height: 40, borderRadius: 10 },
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
