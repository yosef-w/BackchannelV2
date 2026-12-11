// RoleCardSkeleton — My Roles' loading state (2026-12): the role cards that
// are about to land, drawn in shimmer (components/ui/Shimmer), instead of
// a spinner and "Finding opportunities...". Same footprint as
// roleCardStyles' card so nothing jumps when the list fills in.

import React from "react";
import { StyleSheet, View } from "react-native";
import { ShimmerBlock, useShimmer } from "@/components/ui/Shimmer";
import { roleCard } from "./roleCardStyles";

export function RoleCardSkeleton({ count = 3 }: { count?: number }) {
  const p = useShimmer();
  return (
    <View accessible accessibilityRole="progressbar" accessibilityLabel="Loading roles">
      {Array.from({ length: count }, (_, i) => (
        <View key={i} style={[roleCard.card, styles.card]}>
          <View style={roleCard.header}>
            <ShimmerBlock progress={p} style={styles.logo} />
            <View style={styles.text}>
              <ShimmerBlock progress={p} style={styles.company} />
              <ShimmerBlock progress={p} style={styles.title} />
            </View>
            <ShimmerBlock progress={p} style={styles.count} />
          </View>
          <View style={roleCard.tagsRow}>
            <ShimmerBlock progress={p} style={[styles.tag, { width: 92 }]} />
            <ShimmerBlock progress={p} style={[styles.tag, { width: 76 }]} />
          </View>
          <View style={[roleCard.footer, styles.footer]}>
            <ShimmerBlock progress={p} style={styles.link} />
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  // No lift while loading — a shadow under a placeholder reads as content.
  card: { shadowOpacity: 0, elevation: 0 },
  logo: { width: 52, height: 52, borderRadius: 14 },
  text: { flex: 1, gap: 8 },
  company: { height: 11, width: "38%", borderRadius: 5 },
  title: { height: 20, width: "78%", borderRadius: 6 },
  count: { width: 30, height: 30, borderRadius: 8 },
  tag: { height: 26, borderRadius: 13 },
  footer: { justifyContent: "flex-end" },
  link: { height: 13, width: 118, borderRadius: 6 },
});
