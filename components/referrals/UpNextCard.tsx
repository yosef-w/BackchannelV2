// UpNextCard — the front of the Referrals tab's queue.
//
// One person at a time: who they are, what's going on in plain words, and
// the action that finishes it. Everything else on the tab is quiet by
// comparison; this card holds the screen's one ink shape. Content comes
// from upNext.ts (pure, tested); this file only lays it out.

import { Check } from "@/components/ui/icons";
import React, { useState } from "react";
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import Animated, { FadeIn, FadeInDown } from "react-native-reanimated";
import { Colors, Fonts, Glass } from "@/constants/theme";
import { hitSlopTo44 } from "@/lib/responsive";
import { Avatar } from "../ui/Avatar";
import { CompanyLogo } from "../ui/CompanyLogo";
import { PressableScale } from "../ui/PressableScale";
import type { ReferralRole, ReferralRow } from "./referralRows";
import {
  upNextContent,
  type CheckInChip,
  type UpNextAction,
  type UpNextExtras,
} from "./upNext";

const MAX_DOTS = 6;

export interface UpNextCardProps {
  row: ReferralRow;
  role: ReferralRole;
  /** 0-based place in the queue, and the queue's length. */
  index: number;
  total: number;
  extras?: UpNextExtras;
  /** Something is in flight for this row (e.g. Connect). */
  busy?: boolean;
  onAction: (row: ReferralRow, action: UpNextAction) => void;
  onCheckIn: (row: ReferralRow, chip: CheckInChip) => Promise<void>;
  /** Move this one to the back of the queue for now. */
  onNotNow?: (row: ReferralRow) => void;
  /** It's here because they tapped it in "Also your move": it slides up
   * into place, so the swap is seen rather than inferred. */
  arrived?: boolean;
}

export function UpNextCard({
  row,
  role,
  index,
  total,
  extras,
  busy,
  onAction,
  onCheckIn,
  onNotNow,
  arrived = false,
}: UpNextCardProps) {
  const c = upNextContent(row, role, extras);
  const [sendingChip, setSendingChip] = useState<string | null>(null);

  const pressChip = async (chip: CheckInChip) => {
    if (sendingChip) return;
    setSendingChip(chip.label);
    try {
      await onCheckIn(row, chip);
    } catch {
      // The caller toasts; the card stays so they can try again.
    } finally {
      setSendingChip(null);
    }
  };

  const dots = Math.min(total, MAX_DOTS);
  const activeDot = Math.min(index, dots - 1);

  return (
    <Animated.View
      entering={
        arrived
          ? FadeInDown.duration(340)
          : FadeIn.duration(220)
      }
      style={styles.card}
      accessibilityLabel={`Up next, ${index + 1} of ${total}`}
    >
      <View style={styles.topRow}>
        <Text style={styles.eyebrow}>Up next</Text>
        {total > 1 && (
          <View
            style={styles.dots}
            accessible
            accessibilityLabel={`${index + 1} of ${total}`}
          >
            {Array.from({ length: dots }, (_, i) => (
              <View key={i} style={[styles.dot, i === activeDot && styles.dotOn]} />
            ))}
            <Text style={styles.count}>
              {index + 1} of {total}
            </Text>
          </View>
        )}
      </View>

      <TouchableOpacity
        style={styles.person}
        activeOpacity={0.7}
        onPress={() => onAction(row, "profile")}
        accessibilityRole="button"
        accessibilityLabel={[row.title, row.context].filter(Boolean).join(", ")}
      >
        {row.avatar.kind === "person" ? (
          <Avatar
            photoUrl={row.avatar.photoUrl}
            name={row.avatar.name}
            size={52}
            borderRadius={17}
          />
        ) : (
          <CompanyLogo
            logoUrl={row.avatar.logoUrl}
            name={row.avatar.name}
            size={52}
            borderRadius={17}
          />
        )}
        <View style={styles.personText}>
          <Text style={styles.name} numberOfLines={1}>
            {row.title}
          </Text>
          {!!row.context && (
            <Text style={styles.context} numberOfLines={1}>
              {row.context}
            </Text>
          )}
        </View>
      </TouchableOpacity>

      <Text style={styles.headline} accessibilityRole="header">
        {c.headline}
      </Text>
      <Text style={styles.explain}>{c.explain}</Text>

      {!!c.quote && (
        <View style={styles.quoteBox}>
          <Text style={styles.quote} numberOfLines={3}>
            {`“${c.quote}”`}
          </Text>
        </View>
      )}

      {!!c.fit?.length && (
        <View style={styles.fit}>
          <Text style={styles.fitLabel}>Why they fit</Text>
          {c.fit.map((line) => (
            <View key={line} style={styles.fitRow}>
              <View style={styles.fitTick}>
                <Check size={11} color={Colors.go} strokeWidth={3} />
              </View>
              <Text style={styles.fitText}>{line}</Text>
            </View>
          ))}
        </View>
      )}

      {!!c.chips?.length && (
        <View style={styles.chips}>
          {c.chips.map((chip) => {
            const sending = sendingChip === chip.label;
            return (
              <PressableScale
                key={chip.label}
                pressedScale={0.95}
                style={[styles.chip, sending && styles.chipSending]}
                onPress={() => pressChip(chip)}
                disabled={!!sendingChip}
                accessibilityRole="button"
                accessibilityLabel={`Status: ${chip.label}`}
                accessibilityState={{ busy: sending, disabled: !!sendingChip }}
              >
                {sending ? (
                  <ActivityIndicator size="small" color={Colors.paper} />
                ) : (
                  <Text style={styles.chipText}>{chip.label}</Text>
                )}
              </PressableScale>
            );
          })}
        </View>
      )}

      {(c.primary || c.secondary) && (
        <View style={styles.actions}>
          {c.primary && (
            <PressableScale
              pressedScale={0.96}
              style={[styles.primary, busy && styles.primaryBusy]}
              onPress={() => onAction(row, c.primary!.action)}
              disabled={busy}
              accessibilityRole="button"
              accessibilityLabel={`${c.primary.label}, ${row.title}`}
              accessibilityState={{ busy: !!busy }}
            >
              {busy ? (
                <ActivityIndicator size="small" color={Colors.paper} />
              ) : (
                <Text style={styles.primaryText}>{c.primary.label}</Text>
              )}
            </PressableScale>
          )}
          {c.secondary && (
            <TouchableOpacity
              style={[styles.secondary, !c.primary && styles.secondaryAlone]}
              onPress={() => onAction(row, c.secondary!.action)}
              hitSlop={hitSlopTo44(200, 40)}
              accessibilityRole="button"
            >
              <Text style={styles.secondaryText}>{c.secondary.label}</Text>
            </TouchableOpacity>
          )}
        </View>
      )}

      {onNotNow && total > 1 && (
        <TouchableOpacity
          style={styles.notNow}
          onPress={() => onNotNow(row)}
          hitSlop={hitSlopTo44(120, 24)}
          accessibilityRole="button"
          accessibilityLabel={`Not now, show ${row.title} later`}
        >
          <Text style={styles.notNowText}>Not now</Text>
        </TouchableOpacity>
      )}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: Colors.paper,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: Glass.hairline,
    padding: 20,
    paddingBottom: 14,
    marginBottom: 28,
    shadowColor: Colors.ink,
    shadowOpacity: 0.07,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 3,
  },
  topRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 16,
  },
  eyebrow: {
    fontSize: 12,
    lineHeight: 16,
    fontFamily: Fonts.sansMedium,
    color: Colors.ink,
    letterSpacing: 2,
    textTransform: "uppercase",
  },
  dots: { flexDirection: "row", alignItems: "center", gap: 4 },
  dot: { width: 5, height: 5, borderRadius: 2.5, backgroundColor: Colors.border },
  dotOn: { width: 14, backgroundColor: Colors.ink },
  count: {
    marginLeft: 6,
    fontSize: 12,
    fontFamily: Fonts.sansMedium,
    color: Colors.muted,
  },
  person: { flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 16 },
  personText: { flex: 1, minWidth: 0 },
  name: { fontSize: 16, fontFamily: Fonts.sansSemiBold, color: Colors.ink },
  context: {
    fontSize: 13,
    lineHeight: 17,
    fontFamily: Fonts.sansMedium,
    color: Colors.muted,
    marginTop: 2,
  },
  headline: {
    fontFamily: Fonts.serif,
    fontSize: 24,
    lineHeight: 29,
    color: Colors.ink,
    marginBottom: 6,
  },
  explain: {
    fontFamily: Fonts.sans,
    fontSize: 14.5,
    lineHeight: 21,
    color: Colors.body,
  },
  quoteBox: {
    marginTop: 14,
    backgroundColor: Glass.onPaper,
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  quote: {
    fontFamily: Fonts.serifItalic,
    fontSize: 15.5,
    lineHeight: 22,
    color: Colors.ink,
  },
  fit: {
    marginTop: 14,
    backgroundColor: Glass.onPaper,
    borderRadius: 16,
    padding: 14,
    gap: 8,
  },
  fitLabel: {
    fontSize: 12,
    lineHeight: 15,
    fontFamily: Fonts.sansMedium,
    color: Colors.muted,
    letterSpacing: 1.6,
    textTransform: "uppercase",
  },
  fitRow: { flexDirection: "row", alignItems: "flex-start", gap: 8 },
  fitTick: {
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: Colors.goLight,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 1,
  },
  fitText: {
    flex: 1,
    fontFamily: Fonts.sansMedium,
    fontSize: 14,
    lineHeight: 20,
    color: Colors.ink,
  },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 16 },
  chip: {
    minHeight: 40,
    minWidth: 64,
    paddingHorizontal: 16,
    borderRadius: 20,
    borderWidth: 1.5,
    borderColor: Colors.ink,
    alignItems: "center",
    justifyContent: "center",
  },
  chipSending: { backgroundColor: Colors.ink },
  chipText: { fontSize: 14, fontFamily: Fonts.sansSemiBold, color: Colors.ink },
  actions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 16,
    marginTop: 18,
  },
  primary: {
    flex: 1,
    height: 50,
    borderRadius: 25,
    backgroundColor: Colors.ink,
    alignItems: "center",
    justifyContent: "center",
  },
  primaryBusy: { opacity: 0.85 },
  primaryText: { color: Colors.paper, fontSize: 15.5, fontFamily: Fonts.sansSemiBold },
  secondary: { paddingHorizontal: 4, height: 50, justifyContent: "center" },
  secondaryAlone: { paddingHorizontal: 0 },
  secondaryText: {
    fontSize: 14.5,
    fontFamily: Fonts.sansSemiBold,
    color: Colors.ink,
    textDecorationLine: "underline",
  },
  notNow: { alignSelf: "center", marginTop: 10, paddingVertical: 4 },
  notNowText: { fontSize: 13, fontFamily: Fonts.sansMedium, color: Colors.muted },
});
