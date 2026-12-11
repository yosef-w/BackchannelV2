// JobBriefCard — applicant deck v2's card: the "role brief".
//
// The mirror of the sponsor deck's SponsorApplicantCard, so both sides of
// the app read as one: an opening card sized to the stage above the floating
// decision capsule, the decisive facts in a four-cell grid ON the card, then a
// short read in the same Eyebrow voice. Where the sponsor's opening is a
// portrait (the person leads), this one leads with the ROLE: the company's
// logo as the picture, the title on a band beneath it — both in the calm
// greys, no ink slab — and the sponsor as "your way in" on paper under the
// card. A role nobody has sponsored yet keeps the same layout and says so.
//
// One gesture: scroll. The plates' slide row, tap zones and hint lines are
// gone. The scroll is a digest (your fit, what they need, the sponsor's
// words, perks); the long job description waits behind a disclosure, so
// nobody has to wade through a résumé-length page to decide.
//
// Purely presentational, like its sponsor twin: it takes JobFacts (derived
// in jobFacts.ts) and renders a plain View — HomeView owns the ScrollView,
// the gestures and the floating DecisionPills.

import { Image } from "expo-image";
import Svg, { Defs, RadialGradient, Rect, Stop } from "react-native-svg";
import React, { useState } from "react";
import type { SharedValue } from "react-native-reanimated";
import { Platform, Pressable, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { CompanyLogo } from "@/components/ui/CompanyLogo";
import { ExpandableText } from "@/components/ui/ExpandableText";
import { PressableScale } from "@/components/ui/PressableScale";
import { Check, ChevronDown, ChevronUp, ExternalLink, Flag } from "@/components/ui/icons";
import { Colors, Fonts } from "@/constants/theme";
import { FontScale, hitSlopTo44, shouldStackForFontScale } from "@/lib/responsive";
import { openExternalUrl } from "@/lib/openExternalUrl";
import { extractDisplayDomain } from "../../jobs/jobTransforms";
import { RevealOnScroll, REVEAL_END } from "../RevealOnScroll";
import { Eyebrow, QUIET_FILL } from "../sponsor/Eyebrow";
import { SPONSOR_CARD_TAIL } from "../sponsor/SponsorApplicantCard";
import {
  floatingActionsBottom,
  heroOpeningMinHeight,
  heroPhotoHeight,
  pillsReserve,
  revealTail,
} from "../sponsor/stageLayout";
import type { JobFacts, JobPassage } from "./jobFacts";

export interface JobBriefCardProps {
  facts: JobFacts;
  /** WAITLISTED / SPONSOR REQUESTED / APPLIED — what the applicant has
   * already done with this role, or null. */
  statusLabel?: string | null;
  /** Measured height of HomeView's card stage; null until first layout. */
  stageHeight?: number | null;
  /** Opens the report sheet for the role's sponsor. */
  onReport?: () => void;
  /** The deck scroll's offset. When given, the short read under the
   * opening is hidden at the top and fades in on scroll (RevealOnScroll),
   * as on the sponsor's card. */
  scrollY?: SharedValue<number>;
  /** Rendered between the opening and the short read — the profile
   * PREVIEW's still copy of the decision controls. */
  afterOpening?: React.ReactNode;
}

// ── Disclosure row ────────────────────────────────────────────────────────

function Disclosure({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: string;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const Chevron = open ? ChevronUp : ChevronDown;
  return (
    <View style={styles.disclosure}>
      <PressableScale
        pressedScale={0.985}
        onPress={() => setOpen((v) => !v)}
        style={styles.disclosureRow}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={title}
      >
        <View style={styles.disclosureText}>
          <Text style={styles.disclosureTitle}>{title}</Text>
          {hint && !open ? <Text style={styles.disclosureHint}>{hint}</Text> : null}
        </View>
        <Chevron size={20} color={Colors.ink} strokeWidth={2} />
      </PressableScale>
      {open ? <View style={styles.disclosureBody}>{children}</View> : null}
    </View>
  );
}

function Passages({ items }: { items: JobPassage[] }) {
  return (
    <>
      {items.map((p) => (
        <View key={p.label} style={styles.passage}>
          <Eyebrow>{p.label}</Eyebrow>
          <Text style={styles.body}>{p.text}</Text>
        </View>
      ))}
    </>
  );
}

// ── Card ──────────────────────────────────────────────────────────────────

function JobBriefCardImpl({
  facts,
  statusLabel = null,
  stageHeight = null,
  onReport,
  scrollY,
  afterOpening,
}: JobBriefCardProps) {
  const { height: windowHeight, fontScale } = useWindowDimensions();
  // Same stage math as the sponsor hero: the ink card gets what's left
  // above the floating capsule once the ledger is measured, so the ledger's
  // last row always ends a clear gap above the pills.
  const reserve = pillsReserve(
    floatingActionsBottom(Platform.OS),
    shouldStackForFontScale(fontScale),
  );
  const openingMin = heroOpeningMinHeight(stageHeight, windowHeight, reserve);
  const [wayInH, setWayInH] = useState(WAY_IN_ESTIMATE);
  // The card takes all the room above the way-in row: the facts ride on it
  // (as the stats ride on the sponsor's photo card), nothing follows them.
  const cardHeight = heroPhotoHeight(openingMin, wayInH, 0);
  const cells = facts.ledger.slice(0, 4);
  const cellRows: (typeof cells)[] = [];
  for (let i = 0; i < cells.length; i += 2) cellRows.push(cells.slice(i, i + 2));
  // The logo is the card's picture, so it fills the panel: as large as the
  // panel's shorter side allows inside an 18pt margin (measured — the panel
  // is whatever height the title and stats leave). Until the first layout
  // it uses a guess from the card height.
  const [panel, setPanel] = useState<{ w: number; h: number } | null>(null);
  const logoSize = panel
    ? Math.max(LOGO_MIN, Math.min(LOGO_MAX, Math.min(panel.w, panel.h) - LOGO_MARGIN * 2))
    : Math.max(LOGO_MIN, Math.min(LOGO_MAX, Math.round(cardHeight * 0.36)));

  const s = facts.sponsor;
  const wayIn = s
    ? s.canRefer
      ? `${s.firstName} can refer you`
      : `${s.firstName} put their name on this role`
    : "No sponsor yet";
  const wayInDetail = s
    ? s.detail
    : `You'll hear the moment someone at ${facts.company || "this company"} signs on.`;

  const a11y = [
    facts.title,
    facts.subline,
    statusLabel,
  ]
    .filter(Boolean)
    .join(". ");

  const sourceDomain = facts.sourceUrl ? extractDisplayDomain(facts.sourceUrl) : "";
  const moreFromSponsor = facts.moreQuotes.length > 0 || facts.insights.length > 0;

  return (
    <View>
      <View style={styles.heroWrap}>
        {/* ── The card: the company on top, the role beneath ── */}
        <View
          style={[styles.card, { minHeight: cardHeight }]}
          accessible
          accessibilityRole="summary"
          accessibilityLabel={a11y}
        >
          <View
            style={styles.logoPanel}
            onLayout={(e) => {
              const w = Math.round(e.nativeEvent.layout.width);
              const h = Math.round(e.nativeEvent.layout.height);
              setPanel((prev) => (prev && prev.w === w && prev.h === h ? prev : { w, h }));
            }}
          >
            {/* A soft paper spotlight behind the logo (2026-12) — the panel
                used to be flat grey, which read as an empty slot rather than
                a picture. Drawn, not an asset, so it scales with the panel. */}
            <Svg style={StyleSheet.absoluteFill} pointerEvents="none">
              <Defs>
                <RadialGradient id="logoSpot" cx="50%" cy="48%" rx="62%" ry="62%">
                  <Stop offset="0" stopColor={Colors.paper} stopOpacity={1} />
                  <Stop offset="0.4" stopColor={Colors.paper} stopOpacity={0.55} />
                  <Stop offset="1" stopColor={Colors.paper} stopOpacity={0} />
                </RadialGradient>
              </Defs>
              <Rect x="0" y="0" width="100%" height="100%" fill="url(#logoSpot)" />
            </Svg>
            {/* The tile lifts off the panel: an opaque wrapper carries a long
                soft shadow (cheap on iOS — drawn from its path). */}
            <View
              style={[
                styles.logoLift,
                {
                  width: logoSize,
                  height: logoSize,
                  borderRadius: Math.round(logoSize * 0.23),
                },
              ]}
            >
              <CompanyLogo
                logoUrl={facts.logoUrl}
                name={facts.company}
                size={logoSize}
                borderRadius={Math.round(logoSize * 0.23)}
                backgroundColor={Colors.paper}
                textColor={Colors.ink}
                initialFontSize={Math.round(logoSize * 0.5)}
              />
            </View>
          </View>
          <View style={styles.band}>
            {statusLabel ? (
              <View style={styles.status}>
                <Check size={12} color={Colors.ink} strokeWidth={3} />
                <Text style={styles.statusText} maxFontSizeMultiplier={FontScale.control}>
                  {statusLabel}
                </Text>
              </View>
            ) : null}
            <Text style={styles.title} numberOfLines={fontScale > 1.3 ? 4 : 3}>
              {facts.title}
            </Text>
            {facts.subline ? <Text style={styles.subline}>{facts.subline}</Text> : null}

            {/* The decisive facts, on the card — the light twin of the
                frosted stat grid on the sponsor's photo card. */}
            {cellRows.length > 0 ? (
              <View style={styles.grid}>
                {cellRows.map((row, i) => (
                  <View key={i} style={[styles.gridRow, i > 0 && styles.gridRowGap]}>
                    {row.map((cell) => (
                      <View key={cell.label} style={styles.cell}>
                        <Text style={styles.cellLabel} numberOfLines={1}>
                          {cell.label.toUpperCase()}
                        </Text>
                        <Text style={styles.cellValue} numberOfLines={2}>
                          {cell.value}
                        </Text>
                      </View>
                    ))}
                    {row.length === 1 ? <View style={styles.cell} /> : null}
                  </View>
                ))}
              </View>
            ) : null}
          </View>
        </View>

        {/* ── Your way in, on paper under the card ── */}
        <View
          style={styles.wayIn}
          onLayout={(e) => {
            const h = Math.round(e.nativeEvent.layout.height);
            setWayInH((prev) => (prev === h ? prev : h));
          }}
        >
          {s ? (
            s.image ? (
              <Image
                source={{ uri: s.image }}
                style={styles.avatar}
                contentFit="cover"
                cachePolicy="memory-disk"
                transition={150}
                accessibilityIgnoresInvertColors
              />
            ) : (
              <View style={[styles.avatar, styles.avatarFallback]}>
                <Text style={styles.avatarInitial} maxFontSizeMultiplier={1}>
                  {s.name.charAt(0).toUpperCase()}
                </Text>
              </View>
            )
          ) : null}
          <View style={styles.wayInText}>
            <Text style={styles.wayInEyebrow} maxFontSizeMultiplier={FontScale.label}>
              {s ? "YOUR WAY IN" : "OPEN ROLE"}
            </Text>
            <Text style={styles.wayInTitle}>{wayIn}</Text>
            {wayInDetail ? <Text style={styles.wayInDetail}>{wayInDetail}</Text> : null}
          </View>
        </View>

      </View>

      {afterOpening}

      {(() => {
        const read = (
          <>
      {/* ── The short read ── */}
      {facts.brief ? (
        <View style={styles.section}>
          <Eyebrow>About the role</Eyebrow>
          <Text style={styles.briefText}>{facts.brief}</Text>
        </View>
      ) : null}

      {facts.skillsMatched.length + facts.skillsOther.length > 0 ? (
        <View style={styles.section}>
          <Eyebrow>
            {facts.skillsMatched.length > 0
              ? `Your fit · ${facts.skillsMatched.length} of ${
                  facts.skillsMatched.length + facts.skillsOther.length
                } skills`
              : "Skills they want"}
          </Eyebrow>
          <View style={styles.chips}>
            {facts.skillsMatched.map((skill) => (
              <View
                key={`m-${skill}`}
                style={[styles.chip, styles.chipMatched]}
                accessible
                accessibilityLabel={`${skill}, on your profile`}
              >
                <Check size={13} color={Colors.ink} strokeWidth={3} />
                <Text style={[styles.chipText, styles.chipTextMatched]}>{skill}</Text>
              </View>
            ))}
            {facts.skillsOther.map((skill) => (
              <View key={`o-${skill}`} style={styles.chip}>
                <Text style={styles.chipText}>{skill}</Text>
              </View>
            ))}
          </View>
        </View>
      ) : null}

      {facts.needs.length > 0 ? (
        <View style={styles.section}>
          <Eyebrow>What they need</Eyebrow>
          <View style={styles.needs}>
            {facts.needs.map((line, i) => (
              <View key={line} style={styles.needRow}>
                <Text style={styles.needNumber} maxFontSizeMultiplier={FontScale.control}>
                  {i + 1}
                </Text>
                <Text style={styles.needText}>{line}</Text>
              </View>
            ))}
          </View>
        </View>
      ) : null}

      {s && facts.quote ? (
        <View style={styles.section}>
          <Eyebrow>{`From ${s.firstName}`}</Eyebrow>
          <ExpandableText style={styles.quote} numberOfLines={5}>
            {`“${facts.quote.answer}”`}
          </ExpandableText>
          <Text style={styles.quoteAttr}>
            {[facts.quote.question, s.verified ? "Verified" : ""].filter(Boolean).join(" · ")}
          </Text>
        </View>
      ) : null}

      {facts.perks.length > 0 ? (
        <View style={styles.section}>
          <Eyebrow>Benefits</Eyebrow>
          <Text style={[styles.body, styles.sectionBody]}>{facts.perks.join(" · ")}</Text>
        </View>
      ) : null}

      {/* ── The long read, on request ── */}
      <View style={styles.disclosures}>
        {facts.fullRead.length > 0 ? (
          <Disclosure title="Full job description">
            <Passages items={facts.fullRead} />
          </Disclosure>
        ) : null}
        {s && moreFromSponsor ? (
          <Disclosure title={`More from ${s.firstName}`} hint="More about the role">
            {facts.moreQuotes.map((q) => (
              <View key={q.question} style={styles.passage}>
                <Eyebrow>{q.question}</Eyebrow>
                <Text style={styles.body}>{q.answer}</Text>
              </View>
            ))}
            <Passages items={facts.insights} />
          </Disclosure>
        ) : null}
        {facts.companyDescription ? (
          <Disclosure title={`About ${facts.company || "the company"}`}>
            <Text style={styles.body}>{facts.companyDescription}</Text>
          </Disclosure>
        ) : null}
        {sourceDomain ? (
          <View style={styles.disclosure}>
            <PressableScale
              pressedScale={0.985}
              onPress={() => openExternalUrl(facts.sourceUrl)}
              style={styles.disclosureRow}
              accessibilityRole="link"
              accessibilityLabel={`Original posting on ${sourceDomain}`}
            >
              <View style={styles.disclosureText}>
                <Text style={styles.disclosureTitle}>Original posting</Text>
                <Text style={styles.disclosureHint}>{sourceDomain}</Text>
              </View>
              <ExternalLink size={18} color={Colors.ink} strokeWidth={2} />
            </PressableScale>
          </View>
        ) : null}
      </View>

      {onReport && s ? (
        <Pressable
          onPress={onReport}
          style={({ pressed }) => [styles.report, pressed && styles.pressed]}
          hitSlop={hitSlopTo44(110, 40)}
          accessibilityRole="button"
          accessibilityLabel={`Report ${s.name}`}
        >
          <Flag size={13} color={Colors.muted} strokeWidth={2} />
          <Text style={styles.reportText}>Report {s.firstName}</Text>
        </Pressable>
      ) : null}
          </>
        );
        // The read starts behind the floating capsule: hidden at the top,
        // it fades in as the scroll begins.
        return scrollY ? <RevealOnScroll scrollY={scrollY}>{read}</RevealOnScroll> : read;
      })()}
      <View
        style={[styles.tail, scrollY ? { height: revealTail(reserve, REVEAL_END) } : null]}
      />
    </View>
  );
}

export const JobBriefCard = React.memo(JobBriefCardImpl);

/** The logo tile's limits and its margin inside the panel. */
const LOGO_MIN = 72;
const LOGO_MAX = 220;
const LOGO_MARGIN = 18;
/** First-render guess for the measured way-in row. */
const WAY_IN_ESTIMATE = 64;

const styles = StyleSheet.create({
  // Same gutters and top padding as the sponsor card's heroWrap.
  heroWrap: { paddingHorizontal: 16, paddingTop: 8 },
  pressed: { opacity: 0.6 },

  // ── The card: a logo panel over a title band, both in the calm greys ──
  card: {
    width: "100%",
    borderRadius: 24,
    overflow: "hidden",
    backgroundColor: QUIET_FILL,
  },
  logoPanel: {
    flexGrow: 1,
    minHeight: 120,
    alignItems: "center",
    justifyContent: "center",
  },
  logoLift: {
    backgroundColor: Colors.paper,
    shadowColor: Colors.ink,
    shadowOpacity: 0.13,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 10 },
    elevation: 6,
  },
  // In the band above the title — the logo now fills the panel, so a
  // badge up there would sit on top of it.
  status: {
    alignSelf: "flex-start",
    marginBottom: 10,
    minHeight: 28,
    borderRadius: 14,
    paddingHorizontal: 11,
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    borderWidth: 1.5,
    borderColor: Colors.ink,
  },
  statusText: {
    fontFamily: Fonts.sansSemiBold,
    fontSize: 11,
    letterSpacing: 1.2,
    color: Colors.ink,
  },
  band: {
    backgroundColor: Colors.surface,
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 18,
  },
  title: {
    fontFamily: Fonts.serif,
    fontSize: 32,
    lineHeight: 37,
    color: Colors.ink,
  },
  subline: {
    fontFamily: Fonts.sansMedium,
    fontSize: 15,
    lineHeight: 20,
    color: Colors.body,
    marginTop: 4,
  },
  // Same box, spacing and type as the sponsor card's frosted grid — on
  // paper with a hairline instead of frost on a photo.
  grid: {
    marginTop: 16,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.paper,
    padding: 17,
  },
  gridRow: { flexDirection: "row", gap: 14 },
  gridRowGap: { marginTop: 14 },
  cell: { flex: 1, minWidth: 0 },
  cellLabel: {
    fontFamily: Fonts.sansMedium,
    fontSize: 11,
    lineHeight: 14,
    letterSpacing: 1.5,
    color: Colors.muted,
  },
  // Serif values — the twin of the sponsor card's stat grid.
  cellValue: {
    fontFamily: Fonts.serif,
    fontSize: 20,
    lineHeight: 24,
    color: Colors.ink,
    marginTop: 2,
  },

  // ── Your way in ──
  wayIn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 4,
    paddingTop: 14,
  },
  avatar: { width: 46, height: 46, borderRadius: 23 },
  avatarFallback: {
    backgroundColor: Colors.ink,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarInitial: { fontFamily: Fonts.serif, fontSize: 20, color: Colors.paper },
  wayInText: { flex: 1, minWidth: 0 },
  wayInEyebrow: {
    fontFamily: Fonts.sansSemiBold,
    fontSize: 11,
    lineHeight: 14,
    letterSpacing: 1.5,
    color: Colors.muted,
  },
  wayInTitle: {
    fontFamily: Fonts.sansSemiBold,
    fontSize: 15,
    lineHeight: 20,
    color: Colors.ink,
    marginTop: 3,
  },
  wayInDetail: {
    fontFamily: Fonts.sans,
    fontSize: 13,
    lineHeight: 18,
    color: Colors.muted,
    marginTop: 1,
  },

  // ── Short read (the sponsor card's section rhythm) ──
  section: { paddingHorizontal: 16, marginTop: 36 },
  sectionBody: { marginTop: 14 },
  briefText: {
    fontFamily: Fonts.serif,
    fontSize: 21,
    lineHeight: 29,
    color: Colors.ink,
    marginTop: 14,
  },
  body: {
    fontFamily: Fonts.sans,
    fontSize: 15,
    lineHeight: 22,
    color: Colors.body,
  },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 14 },
  // Hairline pills. A matched skill is an ink OUTLINE with a tick, not a
  // solid ink chip: the accept pill is the one filled shape on the screen.
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: Colors.paper,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 16,
    paddingHorizontal: 12,
    paddingVertical: 5,
  },
  chipMatched: { borderColor: Colors.ink, borderWidth: 1.5, paddingHorizontal: 11.5, paddingVertical: 4.5 },
  chipText: {
    fontFamily: Fonts.sansMedium,
    fontSize: 15,
    lineHeight: 20,
    color: Colors.ink,
  },
  chipTextMatched: { color: Colors.ink },
  needs: { marginTop: 14, gap: 12 },
  needRow: { flexDirection: "row", gap: 12 },
  needNumber: {
    width: 16,
    fontFamily: Fonts.serif,
    fontSize: 17,
    lineHeight: 22,
    color: Colors.muted,
  },
  needText: {
    flex: 1,
    minWidth: 0,
    fontFamily: Fonts.sans,
    fontSize: 15,
    lineHeight: 22,
    color: Colors.ink,
  },
  quote: {
    fontFamily: Fonts.serifItalic,
    fontSize: 20,
    lineHeight: 28,
    color: Colors.ink,
    marginTop: 14,
  },
  quoteAttr: {
    fontFamily: Fonts.sans,
    fontSize: 13,
    lineHeight: 18,
    color: Colors.muted,
    marginTop: 10,
  },

  // ── Disclosures ──
  disclosures: {
    marginTop: 36,
    marginHorizontal: 16,
    borderTopWidth: 1,
    borderTopColor: Colors.ink,
  },
  disclosure: { borderBottomWidth: 1, borderBottomColor: Colors.border },
  disclosureRow: {
    minHeight: 60,
    paddingVertical: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  disclosureText: { flex: 1, minWidth: 0 },
  disclosureTitle: {
    fontFamily: Fonts.sansSemiBold,
    fontSize: 15,
    lineHeight: 20,
    color: Colors.ink,
  },
  disclosureHint: {
    fontFamily: Fonts.sans,
    fontSize: 13,
    lineHeight: 18,
    color: Colors.muted,
    marginTop: 2,
  },
  disclosureBody: { paddingBottom: 20, gap: 20 },
  passage: { gap: 8 },

  report: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    marginTop: 32,
    paddingVertical: 12,
    alignSelf: "center",
  },
  reportText: {
    fontFamily: Fonts.sans,
    fontSize: 13,
    color: Colors.muted,
    textDecorationLine: "underline",
  },
  tail: { height: SPONSOR_CARD_TAIL },
});
