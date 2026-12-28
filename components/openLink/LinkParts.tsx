// LinkParts — the small pieces the sponsor-link sheet and the signed-out
// landing are built from, in the house style: DM Serif headline with a
// muted italic trail-off, black pill CTA (the one filled shape on screen),
// quiet text secondary, 44pt+ targets, uncapped Dynamic Type on copy.

import React from "react";
import { ActivityIndicator, StyleSheet, Text, View, type StyleProp, type ViewStyle } from "react-native";
import { Avatar } from "@/components/ui/Avatar";
import { PressableScale } from "@/components/ui/PressableScale";
import { ShimmerBlock, useShimmer } from "@/components/ui/Shimmer";
import { ChevronRight, ShieldCheck } from "@/components/ui/icons";
import { Eyebrow, ITALIC_ACCENT } from "@/components/home/sponsor/Eyebrow";
import { Colors, Fonts } from "@/constants/theme";
import { FontScale } from "@/lib/responsive";
import type { PublicLinkRole, PublicSponsorLink } from "@/lib/sponsorLinks";
import {
  closedBanner,
  firstNameOf,
  roleLine,
  roleStatusLabel,
  sponsorLine,
  type RoleAskState,
} from "@/lib/sponsorLinkFlow";

/** "Ask Yosef for a referral" + italic "at Lumen." */
export function Headline({
  lead,
  trail,
  center = false,
}: {
  lead: string;
  trail?: string;
  center?: boolean;
}) {
  return (
    <Text style={[styles.headline, center && styles.center]} accessibilityRole="header">
      {lead}
      {trail ? <Text style={styles.headlineTrail}>{` ${trail}`}</Text> : null}
    </Text>
  );
}

export function Body({ children, center = false }: { children: React.ReactNode; center?: boolean }) {
  return <Text style={[styles.body, center && styles.center]}>{children}</Text>;
}

export function PrimaryButton({
  label,
  onPress,
  busy = false,
  disabled = false,
  accessibilityHint,
  style,
}: {
  label: string;
  onPress: () => void;
  busy?: boolean;
  disabled?: boolean;
  accessibilityHint?: string;
  style?: StyleProp<ViewStyle>;
}) {
  const off = busy || disabled;
  return (
    <PressableScale
      pressedScale={0.97}
      onPress={off ? undefined : onPress}
      style={[styles.primary, disabled && styles.primaryDisabled, style]}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: off, busy }}
    >
      {busy ? (
        <ActivityIndicator color={Colors.paper} />
      ) : (
        <Text style={styles.primaryText} maxFontSizeMultiplier={FontScale.label}>
          {label}
        </Text>
      )}
    </PressableScale>
  );
}

export function QuietButton({
  label,
  onPress,
  disabled = false,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
}) {
  return (
    <PressableScale
      pressedScale={0.97}
      onPress={disabled ? undefined : onPress}
      style={styles.quiet}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
    >
      <Text style={styles.quietText} maxFontSizeMultiplier={FontScale.label}>
        {label}
      </Text>
    </PressableScale>
  );
}

/** Who the link belongs to: photo or initials, name, title · company, verified. */
export function SponsorHeader({ link }: { link: PublicSponsorLink }) {
  const s = link.sponsor;
  const line = sponsorLine(link);
  const a11y = [s.public_name, line, s.verified && s.company ? `Verified at ${s.company}` : null]
    .filter(Boolean)
    .join(". ");
  return (
    <View style={styles.sponsor} accessible accessibilityLabel={a11y}>
      <Avatar photoUrl={s.photo_url} name={s.public_name} size={56} borderRadius={28} />
      <View style={styles.sponsorText}>
        <Text style={styles.sponsorName}>{s.public_name}</Text>
        {line ? <Text style={styles.sponsorLine}>{line}</Text> : null}
        {s.verified ? (
          <View style={styles.verified}>
            <ShieldCheck size={14} color={Colors.go} strokeWidth={2.2} />
            <Text style={styles.verifiedText}>
              {s.company ? `Verified at ${s.company}` : "Verified employee"}
            </Text>
          </View>
        ) : null}
      </View>
    </View>
  );
}

/** The sponsor's intro line, in their voice. */
export function IntroQuote({ link }: { link: PublicSponsorLink }) {
  const intro = (link.intro || "").trim();
  if (!intro) return null;
  return (
    <Text style={styles.quote} accessibilityLabel={`${firstNameOf(link)} says: ${intro}`}>
      {`“${intro}”`}
    </Text>
  );
}

/** A quiet panel for a state the person should know about. */
export function Notice({ children, tone = "neutral" }: { children: React.ReactNode; tone?: "neutral" | "error" }) {
  return (
    <View
      style={[styles.notice, tone === "error" && styles.noticeError]}
      accessibilityLiveRegion="polite"
    >
      <Text style={[styles.noticeText, tone === "error" && styles.noticeTextError]}>{children}</Text>
    </View>
  );
}

export function PausedBanner({ link }: { link: PublicSponsorLink }) {
  const text = closedBanner(link);
  return text ? <Notice>{text}</Notice> : null;
}

export function RoleRow({
  role,
  state,
  onPress,
}: {
  role: PublicLinkRole;
  state: RoleAskState;
  /** Absent: a read-only row (previews, and viewers who can't ask). */
  onPress?: () => void;
}) {
  const line = roleLine(role);
  const status = roleStatusLabel(state);
  if (!onPress) {
    return (
      <View
        style={styles.roleRow}
        accessible
        accessibilityLabel={[role.title, line, status].filter(Boolean).join(", ")}
      >
        <View style={styles.roleText}>
          <Text style={styles.roleTitle}>{role.title}</Text>
          {line ? <Text style={styles.roleLine}>{line}</Text> : null}
          {status ? <Text style={styles.roleStatus}>{status}</Text> : null}
        </View>
      </View>
    );
  }
  return (
    <PressableScale
      pressedScale={0.985}
      onPress={onPress}
      style={styles.roleRow}
      accessibilityRole="button"
      accessibilityLabel={[role.title, line, status].filter(Boolean).join(", ")}
      accessibilityHint="Opens the role"
    >
      <View style={styles.roleText}>
        <Text style={styles.roleTitle}>{role.title}</Text>
        {line ? <Text style={styles.roleLine}>{line}</Text> : null}
        {status ? <Text style={styles.roleStatus}>{status}</Text> : null}
      </View>
      <ChevronRight size={18} color={Colors.faint} />
    </PressableScale>
  );
}

export function RolesList({
  link,
  title,
  states,
  onOpen,
  emptyText,
}: {
  link: PublicSponsorLink;
  title: string;
  states: (role: PublicLinkRole) => RoleAskState;
  onOpen?: (role: PublicLinkRole) => void;
  /** What to say when there are no roles (the sponsor's own preview speaks to them). */
  emptyText?: string;
}) {
  if (link.roles.length === 0) {
    return (
      <Notice>
        {emptyText ?? `No open roles on ${firstNameOf(link)}'s link right now. Check back soon.`}
      </Notice>
    );
  }
  return (
    <View style={styles.roles}>
      <Eyebrow>{title}</Eyebrow>
      <View style={styles.roleList}>
        {link.roles.map((role) => (
          <RoleRow
            key={role.job_id}
            role={role}
            state={states(role)}
            onPress={onOpen ? () => onOpen(role) : undefined}
          />
        ))}
      </View>
    </View>
  );
}

/** Loading: the header and two role rows, about to land. */
export function LinkSkeleton() {
  const p = useShimmer();
  return (
    <View
      style={styles.skeleton}
      accessible
      accessibilityLabel="Loading"
      accessibilityState={{ busy: true }}
    >
      <View style={styles.sponsor}>
        <ShimmerBlock progress={p} style={styles.skAvatar} />
        <View style={[styles.sponsorText, styles.skLines]}>
          <ShimmerBlock progress={p} style={styles.skLineWide} />
          <ShimmerBlock progress={p} style={styles.skLine} />
        </View>
      </View>
      <ShimmerBlock progress={p} style={styles.skQuote} />
      <ShimmerBlock progress={p} style={styles.skRow} />
      <ShimmerBlock progress={p} style={styles.skRow} />
    </View>
  );
}

const styles = StyleSheet.create({
  center: { textAlign: "center" },
  headline: {
    fontFamily: Fonts.serif,
    fontSize: 30,
    lineHeight: 35,
    letterSpacing: -0.4,
    color: Colors.ink,
  },
  headlineTrail: { fontFamily: Fonts.serifItalic, color: ITALIC_ACCENT },
  body: {
    fontFamily: Fonts.sans,
    fontSize: 15,
    lineHeight: 22,
    color: Colors.body,
    marginTop: 10,
  },
  primary: {
    minHeight: 54,
    borderRadius: 27,
    backgroundColor: Colors.ink,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 24,
    paddingVertical: 12,
  },
  primaryDisabled: { backgroundColor: Colors.faint },
  primaryText: {
    fontFamily: Fonts.sansSemiBold,
    fontSize: 16,
    letterSpacing: -0.2,
    color: Colors.paper,
    textAlign: "center",
  },
  quiet: { minHeight: 48, alignItems: "center", justifyContent: "center", paddingHorizontal: 16 },
  quietText: { fontFamily: Fonts.sansSemiBold, fontSize: 16, color: Colors.body, textAlign: "center" },

  sponsor: { flexDirection: "row", alignItems: "center", gap: 14 },
  sponsorText: { flex: 1, minWidth: 0 },
  sponsorName: { fontFamily: Fonts.serif, fontSize: 22, lineHeight: 27, color: Colors.ink },
  sponsorLine: { fontFamily: Fonts.sans, fontSize: 14, lineHeight: 19, color: Colors.body, marginTop: 2 },
  verified: { flexDirection: "row", alignItems: "center", gap: 5, marginTop: 5 },
  verifiedText: { fontFamily: Fonts.sansMedium, fontSize: 13, lineHeight: 17, color: Colors.go },
  quote: {
    fontFamily: Fonts.serifItalic,
    fontSize: 19,
    lineHeight: 27,
    color: Colors.ink,
    marginTop: 20,
  },
  notice: {
    marginTop: 18,
    borderRadius: 14,
    backgroundColor: Colors.surface,
    paddingHorizontal: 16,
    paddingVertical: 13,
  },
  noticeError: { backgroundColor: Colors.dangerLight },
  noticeText: { fontFamily: Fonts.sansMedium, fontSize: 14, lineHeight: 20, color: Colors.body },
  noticeTextError: { color: Colors.danger },

  roles: { marginTop: 28 },
  roleList: { marginTop: 10, borderTopWidth: 1, borderTopColor: Colors.ink },
  roleRow: {
    minHeight: 64,
    paddingVertical: 14,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  roleText: { flex: 1, minWidth: 0 },
  roleTitle: { fontFamily: Fonts.sansSemiBold, fontSize: 16, lineHeight: 21, color: Colors.ink },
  roleLine: { fontFamily: Fonts.sans, fontSize: 14, lineHeight: 19, color: Colors.body, marginTop: 2 },
  roleStatus: { fontFamily: Fonts.sansMedium, fontSize: 13, lineHeight: 18, color: Colors.muted, marginTop: 3 },

  skeleton: { gap: 18 },
  skAvatar: { width: 56, height: 56, borderRadius: 28 },
  skLines: { gap: 8 },
  skLineWide: { height: 18, width: "70%", borderRadius: 6 },
  skLine: { height: 14, width: "50%", borderRadius: 6 },
  skQuote: { height: 52, borderRadius: 10 },
  skRow: { height: 60, borderRadius: 12 },
});
