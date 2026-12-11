// GateLine — the one slim line over the card that says what's left before
// an accept can go out (2026-12, "gates that remember"; docs/HOME_DECK.md).
// It replaced finding out by tapping: before, Interested/Connect opened a
// blocking sheet with no warning. Tapping the line opens the same sheet.

import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { PressableScale } from "@/components/ui/PressableScale";
import { ChevronRight } from "@/components/ui/icons";
import { Colors, Fonts, Glass } from "@/constants/theme";
import { FontScale } from "@/lib/responsive";

export function GateLine({ text, onPress }: { text: string; onPress: () => void }) {
  return (
    <PressableScale
      pressedScale={0.985}
      onPress={onPress}
      style={styles.line}
      accessibilityRole="button"
      accessibilityLabel={text}
    >
      <View style={styles.dot} />
      <Text style={styles.text} numberOfLines={2} maxFontSizeMultiplier={FontScale.control}>
        {text}
      </Text>
      <ChevronRight size={15} color={Colors.muted} strokeWidth={2.2} />
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  line: {
    flexDirection: "row",
    alignItems: "center",
    gap: 9,
    minHeight: 36,
    paddingHorizontal: 14,
    paddingVertical: 8,
    marginBottom: 8,
    borderRadius: 18,
    backgroundColor: Glass.group,
  },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: Colors.pending },
  text: { flex: 1, fontFamily: Fonts.sansMedium, fontSize: 13.5, lineHeight: 18, color: Colors.ink },
});
