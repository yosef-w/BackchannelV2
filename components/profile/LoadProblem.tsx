import { PressableScale } from "@/components/ui/PressableScale";
import { Colors, Fonts } from "@/constants/theme";
import React from "react";
import { StyleSheet, Text, View } from "react-native";

/** A profile that didn't load, said plainly, with a way to try again: left
 * blank it reads as a profile with nothing in it. */
export function LoadProblem({
  title,
  body,
  onRetry,
}: {
  title: string;
  body: string;
  onRetry: () => void;
}) {
  return (
    <View style={styles.wrap} accessibilityLiveRegion="polite">
      <Text style={styles.title}>{title}</Text>
      <Text style={styles.body}>{body}</Text>
      <PressableScale
        style={styles.retry}
        onPress={onRetry}
        accessibilityRole="button"
      >
        <Text style={styles.retryText}>Try again</Text>
      </PressableScale>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    alignItems: "center",
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 32,
  },
  title: {
    fontFamily: Fonts.sansBold,
    fontSize: 17,
    color: Colors.ink,
    textAlign: "center",
  },
  body: {
    fontFamily: Fonts.sans,
    fontSize: 14,
    lineHeight: 20,
    color: Colors.body,
    textAlign: "center",
  },
  retry: {
    minHeight: 44,
    marginTop: 8,
    paddingHorizontal: 24,
    borderRadius: 22,
    backgroundColor: Colors.ink,
    alignItems: "center",
    justifyContent: "center",
  },
  retryText: {
    fontFamily: Fonts.sansSemiBold,
    fontSize: 14,
    color: Colors.paper,
  },
});
