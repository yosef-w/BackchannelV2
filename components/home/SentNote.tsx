// SentNote — the quiet confirmation after an accept that didn't match:
// "Interest sent to Priya" on a small glass capsule that drops in at the
// top of the card stage and lifts away. It replaced a full-screen frosted
// modal ("Interest Sent!") that held the deck for 1.8s on every like —
// up to ten times a day — so the moment of deciding felt like waiting.
// Now the next card is already arriving while the note is up.
//
// Non-blocking (pointerEvents none) and not the only signal: HomeView
// also announces the text to VoiceOver, so nothing depends on reading it
// before it goes. Same glass as the tab bar and the Pass button.

import { BlurView } from "expo-blur";
import React, { useEffect } from "react";
import { Platform, StyleSheet, Text, View } from "react-native";
import Animated, { FadeInUp, FadeOutUp } from "react-native-reanimated";
import { Check } from "@/components/ui/icons";
import { Colors, Fonts } from "@/constants/theme";
import { FontScale } from "@/lib/responsive";

/** How long the note stays up. */
export const SENT_NOTE_MS = 1700;

interface SentNoteProps {
  note: { id: number; text: string } | null;
  onDone: () => void;
}

export function SentNote({ note, onDone }: SentNoteProps) {
  useEffect(() => {
    if (!note) return;
    const t = setTimeout(onDone, SENT_NOTE_MS);
    return () => clearTimeout(t);
    // Re-armed per note (its id), not per render of the parent.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [note?.id]);

  return (
    <View style={styles.anchor} pointerEvents="none">
      {note ? (
        <Animated.View
          key={note.id}
          entering={FadeInUp.springify().damping(18).stiffness(220)}
          exiting={FadeOutUp.duration(220)}
          style={styles.capsule}
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
        >
          {Platform.OS === "ios" ? (
            <BlurView intensity={40} tint="light" style={[StyleSheet.absoluteFill, styles.blur]} />
          ) : null}
          <View style={styles.wash} />
          <View style={styles.tick}>
            <Check size={12} color={Colors.paper} strokeWidth={3} />
          </View>
          <Text style={styles.text} numberOfLines={1} maxFontSizeMultiplier={FontScale.label}>
            {note.text}
          </Text>
        </Animated.View>
      ) : null}
    </View>
  );
}

const HEIGHT = 40;

const styles = StyleSheet.create({
  anchor: {
    position: "absolute",
    top: 10,
    left: 16,
    right: 16,
    alignItems: "center",
    zIndex: 20,
  },
  capsule: {
    minHeight: HEIGHT,
    maxWidth: "100%",
    borderRadius: HEIGHT / 2,
    overflow: "hidden",
    paddingLeft: 10,
    paddingRight: 16,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(10,10,10,0.14)",
  },
  blur: { borderRadius: HEIGHT / 2, overflow: "hidden" },
  wash: {
    ...StyleSheet.absoluteFill,
    backgroundColor:
      Platform.OS === "android" ? "rgba(240,240,236,0.97)" : "rgba(236,236,231,0.78)",
  },
  tick: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: Colors.ink,
    alignItems: "center",
    justifyContent: "center",
  },
  text: {
    fontFamily: Fonts.sansSemiBold,
    fontSize: 14,
    color: Colors.ink,
    flexShrink: 1,
  },
});
