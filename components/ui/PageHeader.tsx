// PageHeader — the one head every tab page wears (2026-12-13).
// "Your referrals." / "Your roles." / "Your inbox." / "Your profile." had
// drifted apart: 28 vs 30pt titles, 14 vs 16pt sublines, 14/18/28pt gaps
// and three pill heights. One component so they can't drift again:
//   serif title with the last word in muted italic, an optional glass pill
//   on the right, a light 16pt line under it, 28pt before the content.

import React from "react";
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from "react-native";
import { PressableScale } from "@/components/ui/PressableScale";
import { Colors, Fonts, Glass, Spacing, Type } from "@/constants/theme";
import { FontScale, hitSlopTo44 } from "@/lib/responsive";

export const HEADER_PILL_HEIGHT = 36;

export function PageHeader({
  lead,
  em,
  subtitle,
  action,
  style,
}: {
  /** Plain part of the title, e.g. "Your". */
  lead: string;
  /** The muted italic word, e.g. "referrals." */
  em: string;
  subtitle?: string | null;
  /** Usually a HeaderPill. */
  action?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View style={[styles.header, style]}>
      <View style={styles.row}>
        <Text style={styles.title} accessibilityRole="header">
          {lead} <Text style={styles.em}>{em}</Text>
        </Text>
        {action}
      </View>
      {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
    </View>
  );
}

/** The quiet glass pill beside a page title: icon + short label. */
export function HeaderPill({
  icon,
  label,
  onPress,
  accessibilityLabel,
}: {
  icon?: React.ReactNode;
  label: string;
  onPress: () => void;
  accessibilityLabel?: string;
}) {
  return (
    <PressableScale
      style={styles.pill}
      pressedScale={0.96}
      onPress={onPress}
      hitSlop={hitSlopTo44(110, HEADER_PILL_HEIGHT)}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
    >
      {icon}
      <Text style={styles.pillText} maxFontSizeMultiplier={FontScale.control}>
        {label}
      </Text>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  header: { marginBottom: Spacing.xxl },
  row: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  title: { ...Type.title, color: Colors.ink, flexShrink: 1 },
  em: { fontFamily: Fonts.serifItalic, color: Colors.muted },
  subtitle: {
    fontFamily: Fonts.sansLight,
    fontSize: 16,
    lineHeight: 22,
    color: Colors.body,
    marginTop: 4,
  },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    minHeight: HEADER_PILL_HEIGHT,
    paddingHorizontal: 14,
    borderRadius: HEADER_PILL_HEIGHT / 2,
    backgroundColor: Glass.onPaper,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Glass.hairline,
  },
  pillText: { fontFamily: Fonts.sansSemiBold, fontSize: 13, color: Colors.ink },
});
