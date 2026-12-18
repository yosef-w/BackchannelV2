// SponsorApplicantCard — sponsor deck v2's card, composed from Tori's
// "Home & Matches" Figma. One of three openings leads (SPONSOR_CARD_LAYOUT):
//   hero      — role row joined onto a full-bleed photo card
//   connector — applicant → your company, "Amy wants *your role.*", stats
//   fit       — identity row, "Wants your *Role.*", the fit table
// and the same record follows in every layout (about, experience,
// education, achievements, skills, prompts).
//
// Purely presentational: it takes the normalized ApplicantFacts /
// RoleContext / FitSummary (derived in facts.ts) and renders a plain View
// — HomeView owns the ScrollView, gestures and the floating DecisionPills.
// The 140pt tail spacer keeps those pills off the last section.

import React, { useState } from "react";
import type { SharedValue } from "react-native-reanimated";
import { Platform, Pressable, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { Flag } from "@/components/ui/icons";
import { Colors, Fonts } from "@/constants/theme";
import { hitSlopTo44, shouldStackForFontScale } from "@/lib/responsive";
import type { SponsorCardLayout } from "@/constants/config";
import { RevealOnScroll, REVEAL_END } from "../RevealOnScroll";
import { ApplicantHeroCard } from "./ApplicantHeroCard";
import { ConnectorHeader } from "./ConnectorHeader";
import { FitHeader } from "./FitHeader";
import { FitTable } from "./FitTable";
import { factBandLayout } from "./factBandLayout";
import { heroStats, relativeAgo, sponsorStanding } from "./facts";
import { LogoTile } from "./LogoTile";
import { ConnectionStrip } from "../shared/CardParts";
import { LiftedCard, STACK_PEEK } from "../shared/LiftedCard";
import {
  AboutSection,
  AchievementsSection,
  DetailsSection,
  EducationSection,
  ExperienceSection,
  LinkNoteSection,
  MoreAboutSection,
  SkillsSection,
} from "./ProfileSections";
import {
  floatingActionsBottom,
  heroOpeningMinHeight,
  heroPhotoHeight,
  pillsReserve,
  revealTail,
} from "./stageLayout";
import type { ApplicantFacts, FitSummary, RoleContext } from "./model";

export interface SponsorApplicantCardProps {
  facts: ApplicantFacts;
  /** Cards still to come after this one; up to two peek out underneath. */
  behind?: number;
  role: RoleContext | null;
  fit: FitSummary;
  layout: SponsorCardLayout;
  /** Measured height of HomeView's card stage (the box holding the scroll
   * AND the floating pills). The hero opening sizes itself to the space
   * above the pills; null until the first layout. */
  stageHeight?: number | null;
  /** Fixes the hero photo's height instead of computing it from the stage —
   * for the profile PREVIEW, which has no floating pills or role row to
   * measure against and wants a typical sponsor-side size. */
  photoHeight?: number;
  /** Space under the last section (default: room for the floating pills). */
  tail?: number;
  /** The deck scroll's offset. When given, the record under the opening is
   * hidden at the top and fades in on scroll (RevealOnScroll) — it starts
   * behind the floating pills, so it must not show there. Omitted (the
   * profile preview, which has no pills): the record simply follows. */
  scrollY?: SharedValue<number>;
  onOpenRoleSwitcher?: () => void;
  onViewProfile?: () => void;
  /** Opens the report sheet. Rendered as a quiet "Report <name>" link at
   * the end of every layout — the one report affordance that never
   * collides with the opening (HomeView's floating flag skips "fit"). */
  onReport?: () => void;
  /** Rendered between the opening and the record — the profile PREVIEW
   * puts a still copy of the decision controls here, where they sit on the
   * real screen (just under the card, above the tab bar). */
  afterOpening?: React.ReactNode;
}

/** Space reserved under the last section for the floating decision pills. */
export const SPONSOR_CARD_TAIL = 140;

/** heroWrap's side padding. */
const HERO_GUTTER = 16;

/**
 * Whether a link note certainly fits the strip's three quoted lines: short,
 * at most one line break, at a normal text size. When unsure, the record
 * gives it in full too — a repeat is better than a lost ending. The strip
 * also reports a measured clip (onTextLayout), which covers the rest.
 */
export function noteFitsStrip(note: string, fontScale: number): boolean {
  const breaks = (note.match(/\n/g) || []).length;
  return note.length <= 120 && breaks <= 1 && fontScale <= 1.2;
}

/** First-frame guess at the strip's height, before it measures itself. */
const STRIP_ESTIMATE = 76;

function SponsorApplicantCardImpl({
  facts,
  role,
  fit,
  layout,
  stageHeight = null,
  photoHeight: photoHeightOverride,
  tail,
  scrollY,
  onOpenRoleSwitcher,
  onViewProfile,
  onReport,
  afterOpening,
  behind = 0,
}: SponsorApplicantCardProps) {
  const { height: windowHeight, width: windowWidth, fontScale } = useWindowDimensions();
  // connector/fit are framed around the sponsor's role — without one, fall
  // back to the hero, which stands on the applicant alone.
  const effective: SponsorCardLayout = role ? layout : "hero";
  const stacked = shouldStackForFontScale(fontScale);
  // The hero opening claims exactly the stage above the floating pills:
  // the photo card gets what's left after the (measured) role row, so the
  // card — stat grid included — always ends a clear gap above the pills — on
  // a phone of any size, an iPad, or at large text, where the pills stack
  // and the reserve grows. A plain number, not flex. See stageLayout.ts.
  const reserve = pillsReserve(
    floatingActionsBottom(Platform.OS),
    stacked,
  );
  const heroMinHeight = heroOpeningMinHeight(stageHeight, windowHeight, reserve);
  // The "For your role" strip joined under the photo (2026-12, "one card,
  // two sides" — the applicant's job card has the same strip showing the
  // sponsor). Measured, so photo + strip together end above the pills.
  const [stripH, setStripH] = useState(STRIP_ESTIMATE);
  const [showFit, setShowFit] = useState(false);
  // The strip's quote measured itself and didn't fit its three lines.
  const [quoteClipped, setQuoteClipped] = useState(false);
  const standing = sponsorStanding(fit, facts);
  const hasStrip = !!role;
  // The card's width, for the fact band's columns (measured; until then the
  // window minus heroWrap's gutters, which is what it is on a phone).
  const [cardW, setCardW] = useState<number | null>(null);
  // Location is already in the subline on the photo — never twice.
  const quickFacts = heroStats(facts).filter(
    (c) => !(c.label === "Location" && facts.location && c.value === facts.location),
  );
  const band = factBandLayout(quickFacts, cardW ?? windowWidth - 32, fontScale, stacked);
  // The band's facts are on the card; the rest are listed in the record —
  // only for the hero, the other openings show their own numbers.
  const extraFacts = effective === "hero" ? band.overflow : [];
  const photoHeight =
    photoHeightOverride ??
    // The cards peeking out underneath take their room from the photo.
    heroPhotoHeight(heroMinHeight, (hasStrip ? stripH : 0) + STACK_PEEK, 0);

  let opening: React.ReactNode;
  if (effective === "connector" && role) {
    opening = (
      <ConnectorHeader
        facts={facts}
        role={role}
        likedAgo={facts.likedAt ? relativeAgo(facts.likedAt) : null}
      />
    );
  } else if (effective === "fit" && role) {
    opening = (
      <>
        <FitHeader facts={facts} role={role} fit={fit} onViewProfile={onViewProfile} />
        <FitTable fit={fit} firstName={facts.firstName || facts.name} />
      </>
    );
  } else {
    opening = (
      <View
        style={styles.heroWrap}
        onLayout={(e) => {
          const w = Math.round(e.nativeEvent.layout.width) - HERO_GUTTER * 2;
          setCardW((prev) => (prev === w ? prev : w));
        }}
      >
        <LiftedCard behind={behind} scrollY={scrollY}>
        <ApplicantHeroCard
          facts={facts}
          height={photoHeight}
          strength={fit.strength}
          // With a strip under the card, "Strong match" is said there,
          // beside the fit count; only a stripless card keeps it on the photo.
          // A request through the sponsor's own link says so on the photo.
          tagText={facts.viaLink ? "Via your link" : hasStrip ? null : standing.tag}
          tagTone={facts.viaLink ? "neutral" : standing.tagTone}
          band={band}
          onReport={onReport}
          role={role}
          roleLabel={facts.likedRole || facts.viaLink ? "Asked for" : "Suggested for"}
          onOpenRoleSwitcher={onOpenRoleSwitcher}
          joined={hasStrip}
        />
        {role ? (
          <View
            onLayout={(e) => {
              const h = Math.round(e.nativeEvent.layout.height);
              setStripH((prev) => (Math.abs(prev - h) < 2 ? prev : h));
            }}
          >
            <ConnectionStrip
              lead={
                <LogoTile logoUrl={role.logoUrl} name={role.company} size={40} borderRadius={10} />
              }
              eyebrow="For your role"
              mark={standing.tag ? { text: standing.tag, tone: standing.tagTone } : null}
              title={standing.fitLine ?? role.title}
              detail={standing.askedLine}
              quote={facts.viaLink ? facts.linkNote : null}
              onQuoteClipped={(c) => setQuoteClipped((prev) => (prev === c ? prev : c))}
              onPress={fit.rows.length > 0 ? () => setShowFit((v) => !v) : undefined}
              accessibilityLabel={[
                `For your role, ${role.title}`,
                standing.tag,
                standing.fitLine,
                standing.askedLine,
                facts.viaLink && facts.linkNote ? `Note: ${facts.linkNote}` : null,
              ]
                .filter(Boolean)
                .join(". ")}
            />
          </View>
        ) : null}
        </LiftedCard>
        {showFit && role ? (
          <View style={styles.fitWrap}>
            <FitTable fit={fit} firstName={facts.firstName || facts.name} />
          </View>
        ) : null}
      </View>
    );
  }

  // Every layout, hero included: the bio summary used to ride on the hero's
  // photo card in place of ABOUT; with the card trimmed to the person, the
  // ABOUT section carries the bio again.
  const first = facts.firstName || facts.name;
  // The strip quotes a link note's first lines; the record carries it in
  // full when the strip isn't there or may have clipped it.
  const note = facts.viaLink ? facts.linkNote ?? null : null;
  const noteInRecord =
    !!note &&
    (effective !== "hero" || !hasStrip || quoteClipped || !noteFitsStrip(note, fontScale));
  const record = (
    <>
      {noteInRecord ? <LinkNoteSection firstName={first} note={note} /> : null}
      <AboutSection firstName={first} bio={facts.bio} />
      <DetailsSection cells={extraFacts} />
      <ExperienceSection groups={facts.experienceGroups} />
      <EducationSection items={facts.education} />
      <AchievementsSection items={facts.achievements} />
      <SkillsSection skills={facts.skills} />
      <MoreAboutSection firstName={first} prompts={facts.prompts} />
      {onReport ? (
        <Pressable
          onPress={onReport}
          style={({ pressed }) => [styles.report, pressed && styles.reportPressed]}
          hitSlop={hitSlopTo44(110, 40)}
          accessibilityRole="button"
          accessibilityLabel={`Report ${facts.name || "this applicant"}`}
        >
          <Flag size={13} color={Colors.muted} strokeWidth={2} />
          <Text style={styles.reportText}>Report {first}</Text>
        </Pressable>
      ) : null}
    </>
  );
  // Only the hero opening is sized to end above the pills; the connector
  // and fit openings flow straight into the record as they always have.
  const reveal = !!scrollY && effective === "hero";
  return (
    <View>
      {opening}
      {afterOpening}
      {reveal && scrollY ? (
        <RevealOnScroll scrollY={scrollY}>{record}</RevealOnScroll>
      ) : (
        record
      )}
      <View
        style={[
          styles.tail,
          reveal && { height: revealTail(reserve, REVEAL_END) },
          tail !== undefined && { height: tail },
        ]}
      />
    </View>
  );
}

export const SponsorApplicantCard = React.memo(SponsorApplicantCardImpl);

const styles = StyleSheet.create({
  heroWrap: { paddingHorizontal: HERO_GUTTER, paddingTop: 8 },
  // The stack's reserved peek already spaces it from the card.
  fitWrap: { marginTop: 0 },
  tail: { height: SPONSOR_CARD_TAIL },
  report: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    marginTop: 32,
    paddingVertical: 12,
    alignSelf: "center",
  },
  reportPressed: { opacity: 0.6 },
  reportText: {
    fontFamily: Fonts.sans,
    fontSize: 13,
    color: Colors.muted,
    textDecorationLine: "underline",
  },
});
