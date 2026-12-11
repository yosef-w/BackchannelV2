// RoleChip — "which of my roles is this person for?", as a frosted chip on
// the hero photo (2026-12). It replaced the grey RoleContextRow that sat on
// top of the photo card in the hero layout: the strip took ~90pt off the
// portrait and split one card into two pieces. The chip keeps the answer
// (logo, the role, interested vs suggested) and stays the role switcher,
// but the person gets the whole card.
//
// Same glass as the stat grid on the photo. One line; a long title
// ellipsizes. Rendered by ApplicantHeroCard OUTSIDE the card's grouped
// accessibility element, so VoiceOver can still reach it as a button.

import { BlurView } from "expo-blur";
import * as Haptics from "expo-haptics";
import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { PressableScale } from "@/components/ui/PressableScale";
import { ChevronDown } from "@/components/ui/icons";
import { Colors, Fonts } from "@/constants/theme";
import { FontScale } from "@/lib/responsive";
import { roleSubline } from "./facts";
import { LogoTile } from "./LogoTile";
import type { RoleContext } from "./model";

interface RoleChipProps {
  role: RoleContext;
  /** "Asked for" (they asked for your referral on this role) or
   * "Suggested for" (we matched them). Reads straight into the title. */
  label: string;
  onPress?: () => void;
}

export const ROLE_CHIP_HEIGHT = 38;

export function RoleChip({ role, label, onPress }: RoleChipProps) {
  const subline = roleSubline(role);
  return (
    <PressableScale
      pressedScale={0.96}
      onPress={
        onPress
          ? () => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
              onPress();
            }
          : undefined
      }
      disabled={!onPress}
      style={styles.chip}
      hitSlop={6}
      accessibilityRole={onPress ? "button" : undefined}
      accessibilityLabel={[
        label === "Asked for" ? "Asked for your referral on" : "Suggested for your role",
        role.title,
        subline,
      ]
        .filter(Boolean)
        .join(", ")}
      accessibilityHint={onPress ? "Switch which of your roles you're reviewing for" : undefined}
    >
      <BlurView tint="dark" intensity={25} style={StyleSheet.absoluteFill} />
      <View style={[StyleSheet.absoluteFill, styles.tint]} />
      <LogoTile logoUrl={role.logoUrl} name={role.company} size={26} borderRadius={13} />
      <Text style={styles.text} numberOfLines={1} maxFontSizeMultiplier={FontScale.control}>
        <Text style={styles.label}>{label} </Text>
        {role.title}
      </Text>
      {onPress ? <ChevronDown size={14} color={Colors.paper} strokeWidth={2.4} /> : null}
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  chip: {
    alignSelf: "flex-start",
    maxWidth: "100%",
    minHeight: ROLE_CHIP_HEIGHT,
    borderRadius: ROLE_CHIP_HEIGHT / 2,
    overflow: "hidden",
    paddingLeft: 6,
    paddingRight: 12,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.26)",
  },
  tint: { backgroundColor: "rgba(255,255,255,0.12)" },
  text: {
    flexShrink: 1,
    fontFamily: Fonts.sansSemiBold,
    fontSize: 13,
    color: Colors.paper,
  },
  label: { fontFamily: Fonts.sansMedium, color: "rgba(255,255,255,0.75)" },
});
