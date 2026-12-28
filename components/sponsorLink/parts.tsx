// Small shared pieces for the sponsor-link surfaces: the black pill, the
// outlined pill, the round icon button, the status chip, and the chrome for
// the two pushed screens (settings, web requests). House style: ink on
// paper, DM Sans controls, 44pt targets, labels capped for Dynamic Type.

import { router } from "expo-router";
import React from "react";
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { ChevronLeft } from "@/components/ui/icons";
import { PressableScale } from "@/components/ui/PressableScale";
import { Colors, Fonts, Glass } from "@/constants/theme";
import { FontScale, hitSlopTo44 } from "@/lib/responsive";

export function InkButton({
  label,
  onPress,
  icon,
  busy = false,
  disabled = false,
  style,
  accessibilityLabel,
  accessibilityHint,
}: {
  label: string;
  onPress: () => void;
  icon?: React.ReactNode;
  busy?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
  accessibilityHint?: string;
}) {
  const off = disabled || busy;
  return (
    <PressableScale
      pressedScale={0.97}
      style={[styles.ink, off && styles.dim, style]}
      onPress={onPress}
      disabled={off}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: off, busy }}
    >
      {busy ? (
        <ActivityIndicator color={Colors.paper} />
      ) : (
        <>
          {icon}
          <Text style={styles.inkText} maxFontSizeMultiplier={FontScale.label}>
            {label}
          </Text>
        </>
      )}
    </PressableScale>
  );
}

export function OutlineButton({
  label,
  onPress,
  icon,
  busy = false,
  disabled = false,
  style,
  accessibilityLabel,
}: {
  label: string;
  onPress: () => void;
  icon?: React.ReactNode;
  busy?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
}) {
  const off = disabled || busy;
  return (
    <PressableScale
      pressedScale={0.97}
      style={[styles.outline, off && styles.dim, style]}
      onPress={onPress}
      disabled={off}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: off, busy }}
    >
      {busy ? (
        <ActivityIndicator color={Colors.ink} />
      ) : (
        <>
          {icon}
          <Text style={styles.outlineText} maxFontSizeMultiplier={FontScale.label}>
            {label}
          </Text>
        </>
      )}
    </PressableScale>
  );
}

/** A 44pt round glass button holding one icon (Copy, QR). */
export function RoundIconButton({
  icon,
  onPress,
  accessibilityLabel,
  accessibilityHint,
}: {
  icon: React.ReactNode;
  onPress: () => void;
  accessibilityLabel: string;
  accessibilityHint?: string;
}) {
  return (
    <PressableScale
      pressedScale={0.94}
      style={styles.round}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
    >
      {icon}
    </PressableScale>
  );
}

/** "● Accepting" / "● Paused" / "● Full" / "● Off" — flat, never a button. */
export function LinkStatusChip({ mode }: { mode: "active" | "paused" | "full" | "off" }) {
  const copy = {
    active: { text: "Accepting", dot: Colors.go },
    full: { text: "Full", dot: Colors.pending },
    paused: { text: "Paused", dot: Colors.pending },
    off: { text: "Off", dot: Colors.faint },
  }[mode];
  return (
    <View style={styles.chip} accessible accessibilityLabel={`Status: ${copy.text}`}>
      <View style={[styles.chipDot, { backgroundColor: copy.dot }]} />
      <Text style={styles.chipText} maxFontSizeMultiplier={FontScale.control}>
        {copy.text}
      </Text>
    </View>
  );
}

/**
 * The pushed screens' chrome: a back chevron, a centered title, an
 * optional right slot (the autosave pill) — the same header the Account
 * editors (EditorScreen) wear, so these feel like part of Account.
 */
export function LinkScreenShell({
  title,
  right,
  children,
}: {
  title: string;
  right?: React.ReactNode;
  children: React.ReactNode;
}) {
  const back = () => {
    if (router.canGoBack()) router.back();
    else router.replace("/(tabs)/profile");
  };
  return (
    <SafeAreaView style={styles.safe} edges={["top", "left", "right"]}>
      <View style={styles.header}>
        <PressableScale
          onPress={back}
          style={styles.headerBtn}
          hitSlop={hitSlopTo44(40, 40)}
          accessibilityRole="button"
          accessibilityLabel="Back"
        >
          <ChevronLeft color={Colors.ink} size={24} strokeWidth={2.2} />
        </PressableScale>
        <Text
          style={styles.headerTitle}
          numberOfLines={1}
          accessibilityRole="header"
          maxFontSizeMultiplier={FontScale.label}
        >
          {title}
        </Text>
        <View style={styles.headerRight}>{right}</View>
      </View>
      {children}
    </SafeAreaView>
  );
}

export const linkText = StyleSheet.create({
  eyebrow: {
    fontFamily: Fonts.sansSemiBold,
    fontSize: 12,
    lineHeight: 16,
    letterSpacing: 1.5,
    textTransform: "uppercase",
    color: Colors.muted,
  },
  headline: {
    fontFamily: Fonts.serif,
    fontSize: 24,
    lineHeight: 29,
    letterSpacing: -0.3,
    color: Colors.ink,
  },
  em: { fontFamily: Fonts.serifItalic, color: Colors.muted },
  body: { fontFamily: Fonts.sans, fontSize: 14, lineHeight: 20, color: Colors.body },
  note: { fontFamily: Fonts.sans, fontSize: 13, lineHeight: 18, color: Colors.muted },
});

const styles = StyleSheet.create({
  ink: {
    minHeight: 50,
    borderRadius: 25,
    paddingHorizontal: 22,
    paddingVertical: 12,
    backgroundColor: Colors.ink,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  inkText: { color: Colors.paper, fontSize: 15.5, fontFamily: Fonts.sansSemiBold },
  outline: {
    minHeight: 50,
    borderRadius: 25,
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderWidth: 1.5,
    borderColor: Colors.ink,
    backgroundColor: Colors.paper,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  outlineText: { color: Colors.ink, fontSize: 15.5, fontFamily: Fonts.sansSemiBold },
  dim: { opacity: 0.4 },
  round: {
    width: 50,
    height: 50,
    borderRadius: 25,
    backgroundColor: Colors.paper,
    borderWidth: 1,
    borderColor: Colors.border,
    alignItems: "center",
    justifyContent: "center",
  },
  chip: { flexDirection: "row", alignItems: "center", gap: 6 },
  chipDot: { width: 7, height: 7, borderRadius: 4 },
  chipText: { fontFamily: Fonts.sansSemiBold, fontSize: 13, color: Colors.ink },
  safe: { flex: 1, backgroundColor: Colors.paper },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingVertical: 8,
    minHeight: 56,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Colors.border,
    backgroundColor: Colors.paper,
  },
  headerBtn: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  headerTitle: {
    flex: 1,
    textAlign: "center",
    fontSize: 17,
    fontFamily: Fonts.sansBold,
    color: Colors.ink,
    letterSpacing: -0.3,
  },
  headerRight: { minWidth: 44, alignItems: "flex-end", justifyContent: "center" },
});

export const groupStyle = {
  backgroundColor: Glass.group,
  borderRadius: 20,
} as const;
