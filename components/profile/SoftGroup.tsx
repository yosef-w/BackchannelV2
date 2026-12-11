// SoftGroup / SoftRow — the Profile tab's grouped rows (2026-12): a soft
// grey card with hairlines only BETWEEN rows, never on its outer edges, so
// no rule ever sits on top of another (the Referrals tab's language). Each
// row has a label and one plain line of what's there now; a gap ends in an
// outlined "Add" instead of a chevron.

import { ChevronRight } from "@/components/ui/icons";
import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { Colors, Fonts, Glass } from "@/constants/theme";
import { PressableScale } from "../ui/PressableScale";

export function SoftGroup({
  title,
  note,
  flush = false,
  children,
}: {
  title?: string;
  /** Drop the section's top margin — for a group placed straight under a
   * heading the caller renders itself (Profile's Account). */
  flush?: boolean;
  note?: string;
  children: React.ReactNode;
}) {
  const rows = React.Children.toArray(children).filter(Boolean);
  if (!rows.length) return null;
  return (
    <View style={flush ? undefined : styles.section}>
      {!!title && (
        <Text style={styles.title} accessibilityRole="header">
          {title}
        </Text>
      )}
      {!!note && <Text style={styles.note}>{note}</Text>}
      <View style={styles.group}>
        {rows.map((row, i) => (
          <React.Fragment key={i}>
            {i > 0 && <View style={styles.rule} />}
            {row}
          </React.Fragment>
        ))}
      </View>
    </View>
  );
}

export function SoftRow({
  icon,
  label,
  value,
  missing,
  onPress,
  disabled,
  tile = true,
}: {
  icon: React.ReactNode;
  label: string;
  /** One plain line of what's there now. */
  value?: string;
  /** A gap: the value reads in ink and the row ends in "Add". */
  missing?: boolean;
  onPress: () => void;
  disabled?: boolean;
  /** Icon in a white tile (content rows) or bare (settings rows). */
  tile?: boolean;
}) {
  return (
    <PressableScale
      pressedScale={0.985}
      style={[styles.row, disabled && styles.rowDisabled]}
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled }}
      accessibilityLabel={[label, value, missing ? "Add" : null]
        .filter(Boolean)
        .join(", ")}
    >
      <View style={tile ? styles.iconTile : styles.iconBare}>{icon}</View>
      <View style={styles.main}>
        <Text style={styles.label} numberOfLines={1}>
          {label}
        </Text>
        {!!value && (
          <Text
            style={[styles.value, missing && styles.valueMissing]}
            numberOfLines={1}
          >
            {value}
          </Text>
        )}
      </View>
      {missing ? (
        <View style={styles.add}>
          <Text style={styles.addText}>Add</Text>
        </View>
      ) : (
        <ChevronRight size={16} color={Colors.faint} />
      )}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  section: { marginTop: 26 },
  title: {
    fontSize: 12,
    lineHeight: 16,
    fontFamily: Fonts.sansMedium,
    color: Colors.muted,
    letterSpacing: 2,
    textTransform: "uppercase",
  },
  note: {
    fontFamily: Fonts.sans,
    fontSize: 13,
    lineHeight: 18,
    color: Colors.muted,
    marginTop: 3,
  },
  group: {
    marginTop: 10,
    backgroundColor: Glass.group,
    borderRadius: 20,
    paddingHorizontal: 14,
  },
  rule: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: Colors.borderStrong,
    marginLeft: 50,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 12,
    minHeight: 60,
  },
  rowDisabled: { opacity: 0.5 },
  iconTile: {
    width: 38,
    height: 38,
    borderRadius: 12,
    backgroundColor: Colors.paper,
    borderWidth: 1,
    borderColor: Colors.border,
    alignItems: "center",
    justifyContent: "center",
  },
  iconBare: {
    width: 38,
    height: 38,
    alignItems: "center",
    justifyContent: "center",
  },
  main: { flex: 1, minWidth: 0 },
  label: { fontFamily: Fonts.sansSemiBold, fontSize: 15, color: Colors.ink },
  value: {
    fontFamily: Fonts.sans,
    fontSize: 13,
    lineHeight: 18,
    color: Colors.muted,
    marginTop: 2,
  },
  valueMissing: { fontFamily: Fonts.sansSemiBold, color: Colors.ink },
  add: {
    borderWidth: 1.5,
    borderColor: Colors.ink,
    backgroundColor: Colors.paper,
    borderRadius: 999,
    paddingHorizontal: 13,
    paddingVertical: 6,
  },
  addText: { fontFamily: Fonts.sansSemiBold, fontSize: 13, color: Colors.ink },
});
