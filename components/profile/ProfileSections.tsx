// ProfileSections — what's on your card beyond the top, shown as content
// (2026-12-13, "paper cover and a bigger photo"). The Profile tab used to
// list these as grey to-do rows ("Prompts · 2 of 3 · one more fills you
// in"), which read like Referrals and like settings. Now each part is a
// titled section showing what's actually there (your roles, your
// experience, your prompt answers) with one Edit on the title. A gap is a
// dashed line that says what to add, like the card above it.

import React from "react";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { Colors, Fonts, Glass } from "@/constants/theme";
import { FontScale, hitSlopTo44 } from "@/lib/responsive";
import { PressableScale } from "../ui/PressableScale";

export function ProfileSection({
  title,
  meta,
  metaMissing = false,
  onEdit,
  editLabel = "Edit",
  children,
}: {
  title: string;
  /** Short status on the right, e.g. "2 of 3". Shown before Edit. */
  meta?: string | null;
  /** Meta in the "something's left" color. */
  metaMissing?: boolean;
  onEdit: () => void;
  editLabel?: string;
  children: React.ReactNode;
}) {
  return (
    <View style={styles.section}>
      <View style={styles.head}>
        <Text style={styles.title} accessibilityRole="header">
          {title}
        </Text>
        <View style={styles.headRight}>
          {meta ? (
            <Text style={[styles.meta, metaMissing && styles.metaMissing]}>{meta}</Text>
          ) : null}
          <PressableScale
            onPress={onEdit}
            pressedScale={0.96}
            hitSlop={hitSlopTo44(40, 20)}
            accessibilityRole="button"
            accessibilityLabel={`${editLabel} ${title.toLowerCase()}`}
          >
            <Text style={styles.edit} maxFontSizeMultiplier={FontScale.label}>
              {editLabel}
            </Text>
          </PressableScale>
        </View>
      </View>
      {children}
    </View>
  );
}

/** One line in a section: a small tile (a company's initial), a title and
 * a detail line. Tapping opens the section's editor. */
export function SectionItem({
  tile,
  title,
  detail,
  onPress,
}: {
  tile?: string | null;
  title: string;
  detail?: string | null;
  onPress: () => void;
}) {
  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.7}
      style={styles.item}
      accessibilityRole="button"
      accessibilityLabel={[title, detail].filter(Boolean).join(". ")}
    >
      {tile !== undefined ? (
        <View style={styles.tile}>
          <Text style={styles.tileText} maxFontSizeMultiplier={1.2}>
            {(tile || "?").trim().charAt(0).toUpperCase()}
          </Text>
        </View>
      ) : null}
      <View style={styles.itemText}>
        <Text style={styles.itemTitle} numberOfLines={2}>
          {title}
        </Text>
        {detail ? (
          <Text style={styles.itemDetail} numberOfLines={1}>
            {detail}
          </Text>
        ) : null}
      </View>
    </TouchableOpacity>
  );
}

/** A prompt answer, in the same quote box as the bio on the card. */
export function PromptItem({
  question,
  answer,
  onPress,
}: {
  question: string;
  answer: string;
  onPress: () => void;
}) {
  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.7}
      style={styles.prompt}
      accessibilityRole="button"
      accessibilityLabel={`${question}. ${answer}. Edit prompts`}
    >
      <Text style={styles.promptQ} numberOfLines={2}>
        {question}
      </Text>
      <Text style={styles.promptA} numberOfLines={4}>
        {`“${answer}”`}
      </Text>
    </TouchableOpacity>
  );
}

/** A gap: a dashed line saying what to add. */
export function SectionGap({ text, onPress }: { text: string; onPress: () => void }) {
  return (
    <TouchableOpacity onPress={onPress} activeOpacity={0.7} style={styles.gap} accessibilityRole="button">
      <Text style={styles.gapText}>{text}</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  section: { marginTop: 28 },
  head: {
    flexDirection: "row",
    alignItems: "baseline",
    justifyContent: "space-between",
    gap: 12,
    marginBottom: 8,
  },
  title: { fontFamily: Fonts.serif, fontSize: 21, lineHeight: 26, color: Colors.ink, flexShrink: 1 },
  headRight: { flexDirection: "row", alignItems: "baseline", gap: 12 },
  meta: { fontFamily: Fonts.sansMedium, fontSize: 13, color: Colors.muted },
  metaMissing: { color: Colors.warning },
  edit: { fontFamily: Fonts.sansSemiBold, fontSize: 14, color: Colors.ink },
  item: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 8 },
  tile: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: Glass.onPaper,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Glass.hairline,
    alignItems: "center",
    justifyContent: "center",
  },
  tileText: { fontFamily: Fonts.serif, fontSize: 17, color: Colors.ink },
  itemText: { flex: 1, minWidth: 0 },
  itemTitle: { fontFamily: Fonts.sansSemiBold, fontSize: 15, lineHeight: 20, color: Colors.ink },
  itemDetail: { fontFamily: Fonts.sans, fontSize: 13, lineHeight: 18, color: Colors.muted, marginTop: 1 },
  prompt: {
    backgroundColor: Glass.onPaper,
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 12,
    marginTop: 8,
  },
  promptQ: { fontFamily: Fonts.sansMedium, fontSize: 13, lineHeight: 18, color: Colors.muted },
  promptA: {
    fontFamily: Fonts.serifItalic,
    fontSize: 15.5,
    lineHeight: 22,
    color: Colors.ink,
    marginTop: 4,
  },
  gap: {
    marginTop: 8,
    borderWidth: 1.5,
    borderStyle: "dashed",
    borderColor: Colors.borderStrong,
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  gapText: { fontFamily: Fonts.sansSemiBold, fontSize: 13.5, color: Colors.muted },
});
