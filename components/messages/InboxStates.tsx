import { DoorLoader, EmptyDoor } from "@/components/brand/DoorPieces";
import { QuietAction } from "../matches/JobSheetKit";
import React from "react";
import { StyleSheet, Text, View } from "react-native";
import { Colors, Fonts } from "@/constants/theme";

/**
 * Inbox loading / error / empty states, styled to match the equivalent
 * states on the Matches screen (quiet spinner, inline error text, icon-tile
 * empty state) instead of the previous ad-hoc inline blocks.
 */

export function InboxLoading() {
  return (
    <View style={styles.center}>
      <DoorLoader label="Loading conversations" />
    </View>
  );
}

export function InboxError({
  message,
  onRetry,
}: {
  message: string;
  onRetry: () => void;
}) {
  return (
    <View style={styles.center}>
      <Text style={styles.errorTitle}>Failed to load conversations</Text>
      <Text style={styles.errorDetail}>{message}</Text>
      <QuietAction label="Try again" onPress={onRetry} />
    </View>
  );
}

export function InboxEmpty() {
  return (
    <View style={styles.emptyContainer}>
      <View style={styles.iconTile}>
        <EmptyDoor size={64} />
      </View>
      <Text style={styles.emptyTitle}>No conversations yet</Text>
      <Text style={styles.emptySubtitle}>
        When you match with someone, your conversation will start here.
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { paddingVertical: 40, alignItems: "center" },
  errorTitle: {
    color: Colors.danger,
    fontSize: 15,
    fontFamily: Fonts.sansSemiBold,
    marginBottom: 8,
  },
  errorDetail: {
    color: Colors.muted,
    fontFamily: Fonts.sans,
    fontSize: 13,
    textAlign: "center",
    paddingHorizontal: 20,
  },
  emptyContainer: {
    alignItems: "center",
    paddingVertical: 56,
    paddingHorizontal: 32,
  },
  // The sealed B: nothing here yet (components/brand/DoorPieces).
  iconTile: {
    marginBottom: 16,
  },
  // Below the serif's ~18px floor — system font, token color only.
  emptyTitle: {
    fontSize: 17,
    fontFamily: Fonts.sansBold,
    color: Colors.ink,
    marginBottom: 6,
  },
  emptySubtitle: {
    fontFamily: Fonts.sans,
    fontSize: 13,
    color: Colors.muted,
    textAlign: "center",
    lineHeight: 19,
  },
});
