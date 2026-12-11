import React from "react";
import { StyleSheet, Text, View } from "react-native";
import Animated, { FadeIn } from "react-native-reanimated";
import { Colors, Fonts } from "@/constants/theme";
import { PressableScale } from "../ui/PressableScale";

interface JobsEmptyStateProps {
  icon: React.ReactNode;
  title: string;
  description: string;
  actionText?: string;
  onAction?: () => void;
}

/**
 * Empty/error state for the Job Board — the same voice as Referrals' empty
 * state (2026-12): a hairline icon ring, a serif line, a sentence of body,
 * one ink pill. Doubles as the home of the full-size
 * "Create Listing" CTA — creating a listing is the primary action when
 * there's nothing to show, even though it's a compact header action
 * everywhere else.
 */
export function JobsEmptyState({
  icon,
  title,
  description,
  actionText,
  onAction,
}: JobsEmptyStateProps) {
  return (
    <Animated.View entering={FadeIn.duration(400)} style={styles.container}>
      <View style={styles.iconTile}>{icon}</View>
      <Text style={styles.title} accessibilityRole="header">
        {title}
      </Text>
      <Text style={styles.description}>{description}</Text>
      {actionText && onAction && (
        <PressableScale
          style={styles.actionBtn}
          pressedScale={0.96}
          onPress={onAction}
          accessibilityRole="button"
        >
          <Text style={styles.actionText}>{actionText}</Text>
        </PressableScale>
      )}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: "center",
    paddingVertical: 56,
    paddingHorizontal: 32,
  },
  iconTile: {
    width: 64,
    height: 64,
    borderRadius: 32,
    borderWidth: 1,
    borderColor: Colors.border,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 16,
  },
  title: {
    fontSize: 26,
    lineHeight: 31,
    fontFamily: Fonts.serif,
    color: Colors.ink,
    marginBottom: 8,
    textAlign: "center",
  },
  description: {
    fontFamily: Fonts.sans,
    fontSize: 14.5,
    color: Colors.body,
    textAlign: "center",
    lineHeight: 21,
  },
  actionBtn: {
    marginTop: 22,
    backgroundColor: Colors.ink,
    paddingHorizontal: 26,
    height: 50,
    borderRadius: 25,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: Colors.ink,
    shadowOpacity: 0.2,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 3,
  },
  actionText: { color: Colors.paper, fontSize: 15, fontFamily: Fonts.sansSemiBold },
});
