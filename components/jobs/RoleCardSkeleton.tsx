// RoleCardSkeleton — My Roles' loading state: the role cards that are about
// to land (components/jobs/mine/YourRoleCard), drawn in shimmer. Same
// footprint as the real card so nothing jumps when the list fills in.

import React from "react";
import { StyleSheet, View } from "react-native";
import { ShimmerBlock, useShimmer } from "@/components/ui/Shimmer";
import { Glass } from "@/constants/theme";

export function RoleCardSkeleton({ count = 3 }: { count?: number }) {
  const p = useShimmer();
  return (
    <View accessible accessibilityRole="progressbar" accessibilityLabel="Loading roles">
      {Array.from({ length: count }, (_, i) => (
        <View key={i} style={styles.card}>
          <ShimmerBlock progress={p} style={styles.title} />
          <ShimmerBlock progress={p} style={styles.meta} />
          <View style={styles.bottom}>
            <ShimmerBlock progress={p} style={styles.face} />
            <ShimmerBlock progress={p} style={styles.line} />
          </View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: Glass.group,
    borderRadius: 22,
    paddingTop: 16,
    paddingHorizontal: 16,
    paddingBottom: 14,
    marginBottom: 12,
  },
  title: { height: 20, width: "72%", borderRadius: 6 },
  meta: { height: 11, width: "44%", borderRadius: 5, marginTop: 9 },
  bottom: { flexDirection: "row", alignItems: "center", gap: 10, marginTop: 16 },
  face: { width: 28, height: 28, borderRadius: 14 },
  line: { height: 13, width: "56%", borderRadius: 6 },
});
