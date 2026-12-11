// Brand moments built on DoorMark (see docs/BRAND_MOMENTS.md).

import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { ConfirmPop } from "@/components/cinema/ConfirmPop";
import { Colors, Fonts } from "@/constants/theme";
import { DoorMark } from "./DoorMark";

/**
 * ConfirmPop for the moments where a door actually opens for someone
 * (you're now sponsoring a role, you're verified and in): the ink circle
 * lands, then the B inside cracks and swings open. Ordinary confirmations
 * ("Saved", "Request sent") keep ConfirmPop's plain check so this stays
 * special.
 */
export function DoorPop({ size = 72 }: { size?: number }) {
  return (
    <ConfirmPop
      size={size}
      icon={
        <DoorMark
          size={Math.round(size * 0.4)}
          color={Colors.paper}
          mode="swing"
          // After the circle has landed (ConfirmPop settles by ~0.5 of 900ms).
          delayMs={430}
        />
      }
    />
  );
}

/**
 * Full-screen / whole-area loading: a small B whose door cracks open and
 * shut. Use only where the wait owns the screen. Buttons and inline rows
 * keep the stock spinner, or the logo turns into wallpaper.
 */
export function DoorLoader({ size = 28, label = "Loading" }: { size?: number; label?: string }) {
  return (
    <View accessible accessibilityRole="progressbar" accessibilityLabel={label}>
      <DoorMark size={size} color={Colors.ink} mode="breathe" />
    </View>
  );
}

/**
 * The empty-state glyph: the sealed B, quiet, in a soft circle. A sealed
 * door means "nothing here yet".
 */
export function EmptyDoor({
  size = 84,
  opening = false,
}: {
  size?: number;
  /** Something just arrived: the door opens before the content replaces it. */
  opening?: boolean;
}) {
  return (
    <View
      style={[styles.emptyCircle, { width: size, height: size, borderRadius: size / 2 }]}
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
    >
      <DoorMark
        size={Math.round(size * 0.38)}
        color={Colors.ink}
        mode={opening ? "swing" : "sealed"}
      />
    </View>
  );
}

/** Sealed B + a serif title + a line of body copy, centred. */
export function EmptyDoorState({
  title,
  body,
  children,
}: {
  title: string;
  body?: string;
  /** Optional action under the copy. */
  children?: React.ReactNode;
}) {
  return (
    <View style={styles.state}>
      <EmptyDoor />
      <Text style={styles.title} accessibilityRole="header">
        {title}
      </Text>
      {body ? <Text style={styles.body}>{body}</Text> : null}
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  emptyCircle: {
    backgroundColor: Colors.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  state: {
    alignItems: "center",
    paddingHorizontal: 32,
  },
  title: {
    marginTop: 22,
    fontFamily: Fonts.serif,
    fontSize: 26,
    lineHeight: 30,
    letterSpacing: -0.4,
    color: Colors.ink,
    textAlign: "center",
  },
  body: {
    marginTop: 10,
    fontFamily: Fonts.sans,
    fontSize: 15.5,
    lineHeight: 23,
    color: Colors.body,
    textAlign: "center",
    maxWidth: 300,
  },
});
