import { ChevronRight } from "@/components/ui/icons";
import React from "react";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { Colors, Fonts } from "@/constants/theme";
import { hitSlopTo44 } from "@/lib/responsive";

// Tap-target padding for the CTA pill. Its rendered box (padding 13h/7v +
// ~10.5pt caps text) is a hair under 44pt tall even with the existing
// hitSlop of 8 — hitSlopTo44 with the pill's approximate box (width is
// always comfortably >44 given its horizontal padding + text, so only
// height needs padding out) closes that gap.
const CTA_HIT_SLOP = hitSlopTo44(60, 27);

interface OpportunityRowProps {
  onPress: () => void;
  /** Avatar or CompanyLogo — the row doesn't care which, it just sizes/positions it. */
  leading: React.ReactNode;
  title: string;
  /** Dims the title + subtitle — used for withdrawn/inactive rows within In Progress. */
  muted?: boolean;
  subtitle?: string;
  /** Small icon+text line under the subtitle — e.g. "❤ 2d ago". */
  meta?: React.ReactNode;
  /** Full-width content under everything else — e.g. <PipelineStageTimeline />. */
  detail?: React.ReactNode;
  /**
   * Trailing content. Pass a <StatusChip /> for passive/waiting rows, or a
   * string to render the black CTA pill (e.g. "View", "Message") for rows
   * that need action. Omit for a plain chevron (still communicates
   * "tappable" without implying a specific verb).
   */
  right?: React.ReactNode;
  cta?: string;
  /**
   * When provided, the CTA pill becomes its own tap target (e.g. "Message")
   * separate from the row's own onPress (e.g. "view profile") — the same
   * two-action pattern the old match cards used (tap card vs. tap Message
   * button). When omitted, the CTA is decorative and the whole row just
   * calls `onPress`.
   */
  onPressCta?: () => void;
  disabled?: boolean;
  isLast?: boolean;
}

export function OpportunityRow({
  onPress,
  leading,
  title,
  muted,
  subtitle,
  meta,
  detail,
  right,
  cta,
  onPressCta,
  disabled,
  isLast,
}: OpportunityRowProps) {
  return (
    <TouchableOpacity
      accessibilityRole="button"
      style={[styles.row, !isLast && styles.rowDivider]}
      onPress={onPress}
      activeOpacity={0.7}
      disabled={disabled}
    >
      {leading}
      <View style={styles.info}>
        {/* Two lines instead of one: at accessibility Dynamic Type sizes or
            in Slide Over (~320pt) the trailing CTA/chip can leave very
            little width for the title, and a single line crushed it to a
            handful of characters. Two lines gives it room without the row
            needing a different structure — the row's alignItems:"center"
            still reads fine when the title wraps and its neighbors don't. */}
        <Text
          style={[styles.title, muted && styles.titleMuted]}
          numberOfLines={2}
        >
          {title}
        </Text>
        {!!subtitle && (
          <Text
            style={[styles.subtitle, muted && styles.subtitleMuted]}
            numberOfLines={1}
          >
            {subtitle}
          </Text>
        )}
        {!!meta && <View style={styles.metaRow}>{meta}</View>}
        {detail}
      </View>
      <View style={styles.trailing}>
        {cta ? (
          onPressCta ? (
            <TouchableOpacity
              accessibilityRole="button"
              style={styles.ctaPill}
              onPress={onPressCta}
              hitSlop={CTA_HIT_SLOP}
            >
              <Text style={styles.ctaText}>{cta}</Text>
            </TouchableOpacity>
          ) : (
            <View style={styles.ctaPill}>
              <Text style={styles.ctaText}>{cta}</Text>
            </View>
          )
        ) : (
          (right ?? <ChevronRight size={18} color={Colors.faint} />)
        )}
      </View>
    </TouchableOpacity>
  );
}

/** Convenience for the common "icon + small gray text" meta line (e.g. a relative timestamp). */
export function MetaLine({ icon, text }: { icon?: React.ReactNode; text: string }) {
  return (
    <>
      {icon}
      <Text style={styles.metaText}>{text}</Text>
    </>
  );
}

const styles = StyleSheet.create({
  // Docket rebrand — flat rows on the paper; every row keeps its bottom
  // rule so the group reads as a ledger.
  row: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 13,
    gap: 12,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  rowDivider: {},
  info: { flex: 1, gap: 2 },
  title: { fontSize: 14.5, fontFamily: Fonts.sansBold, color: Colors.ink },
  titleMuted: { color: Colors.muted },
  subtitle: { fontSize: 12, color: Colors.muted, fontFamily: Fonts.sansMedium },
  subtitleMuted: { color: Colors.faint },
  metaRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginTop: 2,
  },
  trailing: { alignItems: "flex-end", justifyContent: "center" },
  // The row's one filled accent — caps micro-pill.
  ctaPill: {
    backgroundColor: Colors.ink,
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderRadius: 999,
  },
  ctaText: {
    color: Colors.paper,
    fontSize: 10.5,
    fontFamily: Fonts.sansBold,
    letterSpacing: 0.6,
    textTransform: "uppercase",
  },
  metaText: { fontSize: 11, color: Colors.muted, fontFamily: Fonts.sansSemiBold },
});
