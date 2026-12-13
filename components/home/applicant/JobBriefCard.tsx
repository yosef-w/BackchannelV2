// JobBriefCard — the applicant's Home card: a role, presented the way the
// sponsor's card presents a person (2026-12, "one card, two sides";
// docs/HOME_DECK.md). Same layers, same materials (components/home/shared):
//   a light full-bleed hero — the company's logo on warm, grained paper lit
//   from above, where the sponsor's card has a photo — with where you stand as a glass
//   tag, the title in serif and four frosted facts; then, joined under it,
//   your way in: the sponsor who can refer you. That strip is the point of
//   the app for an applicant, so it sits on the card, not below it.
//
// One gesture: scroll. The read below is a digest — the sponsor's own
// words first, then the role, where you stand skill by skill, what they
// need — and the long job description waits behind a disclosure.
//
// Purely presentational: JobFacts in (jobFacts.ts), a plain View out —
// HomeView owns the ScrollView, the gestures and the decision pills.

import { Image } from "expo-image";
import Svg, { Defs, RadialGradient, Rect, Stop } from "react-native-svg";
import React, { useState } from "react";
import type { SharedValue } from "react-native-reanimated";
import { Image as RNImage, Platform, Pressable, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { CompanyLogo } from "@/components/ui/CompanyLogo";
import { ExpandableText } from "@/components/ui/ExpandableText";
import { PressableScale } from "@/components/ui/PressableScale";
import { Check, ChevronDown, ChevronUp, ExternalLink, Flag, Plus } from "@/components/ui/icons";
import { Colors, Fonts, Glass } from "@/constants/theme";
import { FontScale, hitSlopTo44, shouldStackForFontScale } from "@/lib/responsive";
import { openExternalUrl } from "@/lib/openExternalUrl";
import { extractDisplayDomain } from "../../jobs/jobTransforms";
import { RevealOnScroll, REVEAL_END } from "../RevealOnScroll";
import { Eyebrow } from "../sponsor/Eyebrow";
import { SPONSOR_CARD_TAIL } from "../sponsor/SponsorApplicantCard";
import {
  floatingActionsBottom,
  heroOpeningMinHeight,
  heroPhotoHeight,
  pillsReserve,
  revealTail,
} from "../sponsor/stageLayout";
import { CARD_RADIUS, ConnectionStrip, FrostedLedger, GlassTag } from "../shared/CardParts";
import { LiftedCard, STACK_PEEK } from "../shared/LiftedCard";
import type { JobFacts, JobPassage } from "./jobFacts";

export interface JobBriefCardProps {
  facts: JobFacts;
  /** Cards still to come after this one; up to two peek out underneath. */
  behind?: number;
  /** Where this role stands for you ("Applied", "Waitlisted"…), sentence
   * case. Shown as a glass chip on the hero. */
  statusLabel?: string | null;
  /** Measured height of HomeView's card stage; the hero sizes to the space
   * above the decision pills. */
  stageHeight?: number | null;
  onReport?: () => void;
  /** Opens the sponsor's full card from the way-in strip. */
  onOpenSponsor?: () => void;
  /** The deck scroll's offset — the read fades in on scroll when given. */
  scrollY?: SharedValue<number>;
  /** Rendered between the opening and the read (the profile preview puts a
   * still copy of the decision controls here). */
  afterOpening?: React.ReactNode;
}

/** A tap-to-open row for the long read. */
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
  onOpenSponsor,
  scrollY,
  afterOpening,
  behind = 0,
}: JobBriefCardProps) {
  const { height: windowHeight, fontScale } = useWindowDimensions();
  const reserve = pillsReserve(
    floatingActionsBottom(Platform.OS),
    shouldStackForFontScale(fontScale),
  );
  const openingMin = heroOpeningMinHeight(stageHeight, windowHeight, reserve);
  // The strip under the hero is measured so hero + strip fill the stage.
  const [stripH, setStripH] = useState(STRIP_ESTIMATE);
  // The cards peeking out underneath take their room from the photo.
  const cardHeight = heroPhotoHeight(openingMin, stripH + STACK_PEEK, 0);
  const [panel, setPanel] = useState<{ w: number; h: number } | null>(null);
  // Clear the status pill only when there is one; the report flag sits in
  // the corner, outside the centred logo's reach.
  const panelTop = statusLabel ? PANEL_TOP_STATUS : PANEL_TOP;
  const logoSize = panel
    ? Math.max(
        LOGO_MIN,
        Math.min(LOGO_MAX, Math.min(panel.w, panel.h - panelTop) - LOGO_MARGIN * 2),
      )
    : Math.max(LOGO_MIN, Math.min(LOGO_MAX, Math.round(cardHeight * 0.24)));

  const s = facts.sponsor;
  const a11y = [facts.title, facts.subline, facts.fitLine, statusLabel]
    .filter(Boolean)
    .join(". ");

  const sourceDomain = facts.sourceUrl ? extractDisplayDomain(facts.sourceUrl) : "";
  const moreFromSponsor = facts.moreQuotes.length > 0 || facts.insights.length > 0;

  return (
    <View>
      <View style={styles.heroWrap}>
        <LiftedCard behind={behind} scrollY={scrollY}>
        {/* ── The hero: the company, lit ── */}
        <View
          style={[styles.card, { minHeight: cardHeight }]}
          accessible
          accessibilityRole="summary"
          accessibilityLabel={a11y}
        >
          <Svg style={StyleSheet.absoluteFill} pointerEvents="none" preserveAspectRatio="none">
            <Defs>
              {/* Warm paper, lit from above: white at the top edge fading
                  to a soft warm grey under the title. No company color. */}
              <RadialGradient id="plateLight" cx="50%" cy="0%" rx="120%" ry="72%">
                <Stop offset="0" stopColor={PAPER_TOP} stopOpacity={1} />
                <Stop offset="0.6" stopColor={PAPER_MID} stopOpacity={1} />
                <Stop offset="1" stopColor={PAPER_LOW} stopOpacity={1} />
              </RadialGradient>
            </Defs>
            <Rect x="0" y="0" width="100%" height="100%" fill="url(#plateLight)" />
          </Svg>
          {/* Fine grain over the light, like printed card stock. Under the
              logo, tag and text, so it never touches what you read. */}
          <View style={styles.grain} pointerEvents="none">
            <RNImage
              source={GRAIN}
              resizeMode="repeat"
              style={styles.grainTile}
              accessibilityIgnoresInvertColors
            />
          </View>

          {statusLabel ? (
            <View style={styles.status}>
              <Check size={12} color={Colors.ink} strokeWidth={3} />
              <Text style={styles.statusText} maxFontSizeMultiplier={FontScale.control}>
                {statusLabel}
              </Text>
            </View>
          ) : null}
          {onReport && s ? (
            <Pressable
              onPress={onReport}
              style={({ pressed }) => [styles.flag, pressed && styles.pressed]}
              hitSlop={hitSlopTo44(30, 30)}
              accessibilityRole="button"
              accessibilityLabel={`Report ${s.name}`}
            >
              <Flag size={14} color={Colors.ink} strokeWidth={2.25} />
            </Pressable>
          ) : null}

          <View
            style={[styles.logoPanel, { paddingTop: panelTop }]}
            onLayout={(e) => {
              const w = Math.round(e.nativeEvent.layout.width);
              const h = Math.round(e.nativeEvent.layout.height);
              setPanel((prev) => (prev && prev.w === w && prev.h === h ? prev : { w, h }));
            }}
          >
            <View
              style={[
                styles.logoLift,
                { width: logoSize, height: logoSize, borderRadius: Math.round(logoSize * 0.24) },
              ]}
            >
              <CompanyLogo
                logoUrl={facts.logoUrl}
                name={facts.company}
                size={logoSize}
                borderRadius={Math.round(logoSize * 0.24)}
                backgroundColor={Colors.paper}
                textColor={Colors.ink}
                initialFontSize={Math.round(logoSize * 0.5)}
              />
            </View>
          </View>

          <View style={styles.bottom}>
            {facts.fitLine ? (
              <GlassTag text={facts.fitLine} tone={facts.fitStrong ? "go" : "amber"} surface="paper" />
            ) : null}
            <Text style={styles.title} numberOfLines={fontScale > 1.3 ? 3 : 2}>
              {facts.title}
            </Text>
            {facts.subline ? <Text style={styles.subline}>{facts.subline}</Text> : null}
            <FrostedLedger cells={facts.ledger} surface="paper" />
          </View>
        </View>

        {/* ── Your way in, joined to the card ── */}
        <View
          onLayout={(e) => {
            const h = Math.round(e.nativeEvent.layout.height);
            setStripH((prev) => (prev === h ? prev : h));
          }}
        >
          {s ? (
            <ConnectionStrip
              lead={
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
              }
              eyebrow="Your way in"
              title={s.canRefer ? `${s.firstName} can refer you` : `${s.firstName} put their name on this role`}
              detail={s.detail || null}
              onPress={onOpenSponsor}
            />
          ) : (
            <ConnectionStrip
              lead={
                <View style={[styles.avatar, styles.avatarOpen]}>
                  <Plus size={18} color={Colors.muted} strokeWidth={2.2} />
                </View>
              }
              eyebrow="No sponsor yet"
              title="Ask, and we'll find you one"
              detail={`We'll tell you when someone at ${facts.company || "this company"} signs on.`}
            />
          )}
        </View>
        </LiftedCard>
      </View>

      {afterOpening}

      {(() => {
        const read = (
          <>
      {/* ── The short read ── */}
      {/* The sponsor's own words lead: a person, not a posting. */}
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
      {facts.brief ? (
        <View style={styles.section}>
          <Eyebrow>About the role</Eyebrow>
          <Text style={styles.briefText}>{facts.brief}</Text>
        </View>
      ) : null}

      {facts.skillsMatched.length + facts.skillsOther.length > 0 ? (
        <View style={styles.section}>
          {/* The count lives once, on the hero's tag; the chips show which. */}
          <Eyebrow>Skills they want</Eyebrow>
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
// The logo is what gives way on a short stage, so the card's content fits
// the height it's given (stageLayout.heroPhotoHeight) like the applicant
// card's does, instead of growing past it toward the pills.
const LOGO_MIN = 56;
const PANEL_TOP = 14;
const PANEL_TOP_STATUS = 48;
const LOGO_MAX = 220;
const LOGO_MARGIN = 18;
// The card's paper (2026-12-13, "paper with grain"): warm white lit from
// above, a fine grain tile on top. Neutral on purpose: the app is ink and
// paper, and company colors read as foreign to it.
const PAPER_TOP = "#FFFFFF";
const PAPER_MID = "#F5F4EF";
const PAPER_LOW = "#ECEBE5";
const GRAIN = require("@/assets/textures/grain.png");

/** First-render guess for the measured way-in row. */
const STRIP_ESTIMATE = 76;

const styles = StyleSheet.create({
  // Same gutters and top padding as the sponsor card's heroWrap.
  heroWrap: { paddingHorizontal: 16, paddingTop: 8 },
  pressed: { opacity: 0.6 },

  // ── The card: a logo panel over a title band, both in the calm greys ──
  card: {
    width: "100%",
    borderTopLeftRadius: CARD_RADIUS,
    borderTopRightRadius: CARD_RADIUS,
    overflow: "hidden",
    justifyContent: "flex-end",
    backgroundColor: PAPER_LOW,
    // Separates the near-white bottom from the way-in strip below.
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Colors.border,
  },
  grain: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  grainTile: { width: "100%", height: "100%" },
  logoPanel: {
    flexGrow: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  // The tile floats off the paper on a soft shadow (lighter than on the old
  // dark plate, where it needed the weight).
  logoLift: {
    backgroundColor: Colors.paper,
    shadowColor: Colors.ink,
    shadowOpacity: 0.16,
    shadowRadius: 22,
    shadowOffset: { width: 0, height: 12 },
    elevation: 6,
  },
  status: {
    position: "absolute",
    top: 14,
    left: 14,
    zIndex: 1,
    minHeight: 30,
    borderRadius: 15,
    paddingHorizontal: 11,
    overflow: "hidden",
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    borderWidth: 1,
    borderColor: Glass.hairline,
    backgroundColor: "rgba(255,255,255,0.86)",
  },
  statusText: { fontFamily: Fonts.sansSemiBold, fontSize: 12.5, color: Colors.ink },
  flag: {
    position: "absolute",
    top: 14,
    right: 14,
    zIndex: 1,
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: "rgba(255,255,255,0.86)",
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Glass.hairline,
    alignItems: "center",
    justifyContent: "center",
  },
  bottom: { paddingHorizontal: 20, paddingBottom: 20 },
  title: {
    fontFamily: Fonts.serif,
    fontSize: 31,
    lineHeight: 36,
    color: Colors.ink,
  },
  subline: {
    fontFamily: Fonts.sansMedium,
    fontSize: 15,
    lineHeight: 20,
    color: Colors.body,
    marginTop: 4,
  },
  avatar: { width: 44, height: 44, borderRadius: 22 },
  avatarFallback: {
    backgroundColor: Colors.ink,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarOpen: {
    borderWidth: 1.5,
    borderStyle: "dashed",
    borderColor: Colors.faint,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarInitial: { fontFamily: Fonts.serif, fontSize: 20, color: Colors.paper },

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
