// YourRoleCard — one of the sponsor's roles on My Roles (2026-12 redesign).
//
// No company logo: every role here is at the sponsor's own company, so the
// same mark on every card said nothing; the title gets the full width and
// the card reads as theirs, not as a listing. One sentence says the one
// thing that matters ("Maya and 2 more want your referral", "4 asked ·
// you've answered everyone"), with at most one button. Faces of the people waiting
// make it a person asking a favour rather than a count.

import { MoreHorizontal } from "@/components/ui/icons";
import type { Job } from "@/types/jobs";
import React from "react";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";
import Animated, { FadeInUp } from "react-native-reanimated";
import { Avatar } from "@/components/ui/Avatar";
import { PressableScale } from "@/components/ui/PressableScale";
import { Colors, Fonts, Glass } from "@/constants/theme";
import { hitSlopTo44 } from "@/lib/responsive";
import { roleLine, roleMeta } from "./yourRoles";

export interface WaitingPerson {
  id: string;
  name: string;
  photoUrl: string | null;
}

const TONE: Record<string, string> = {
  ink: Colors.ink,
  go: Colors.go,
  muted: Colors.body,
};
const DOT: Record<string, string> = {
  ink: Colors.ink,
  go: Colors.go,
  muted: Colors.faint,
};

export function YourRoleCard({
  job,
  now,
  waiting = [],
  inkAction,
  index = 0,
  onOpen,
  onReview,
  onMenu,
}: {
  job: Job;
  now: number;
  /** People waiting on this role, newest first (may be empty while loading). */
  waiting?: WaitingPerson[];
  /** Only the first card with a button gets the page's one ink shape. */
  inkAction: boolean;
  index?: number;
  onOpen: () => void;
  onReview: () => void;
  onMenu: () => void;
}) {
  const firstNames = waiting.map((p) => p.name.split(" ")[0]).filter(Boolean);
  const line = roleLine(job, now, firstNames);
  const faces = line.action === "review" ? waiting.slice(0, 3) : [];
  const meta = roleMeta(job, now);

  return (
    <Animated.View entering={FadeInUp.delay(80 + Math.min(index, 6) * 40).duration(300)}>
      <View style={styles.card}>
        <View style={styles.top}>
          <TouchableOpacity
            style={styles.titleCol}
            onPress={onOpen}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel={`${job.title}. ${meta}. ${line.text}`}
            accessibilityHint="Opens the role as applicants see it"
          >
            <Text style={styles.title} numberOfLines={3}>
              {job.title}
            </Text>
            {!!meta && <Text style={styles.meta}>{meta}</Text>}
          </TouchableOpacity>
          <TouchableOpacity
            onPress={onMenu}
            style={styles.more}
            hitSlop={hitSlopTo44(30, 30)}
            accessibilityRole="button"
            accessibilityLabel={`More for ${job.title}`}
          >
            <MoreHorizontal color={Colors.muted} size={18} />
          </TouchableOpacity>
        </View>

        <View style={styles.bottom}>
          {faces.length > 0 ? (
            <View style={styles.faces} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
              {faces.map((p, i) => (
                <View key={p.id} style={[styles.face, i > 0 && styles.faceOverlap]}>
                  <Avatar photoUrl={p.photoUrl} name={p.name} size={28} borderRadius={14} />
                </View>
              ))}
            </View>
          ) : (
            <View style={[styles.dot, { backgroundColor: DOT[line.tone] }]} />
          )}
          <Text style={[styles.line, { color: TONE[line.tone] }]} numberOfLines={2}>
            {line.text}
          </Text>
          {line.action === "review" && (
            <PressableScale
              onPress={onReview}
              pressedScale={0.95}
              style={[styles.btn, inkAction ? styles.btnInk : styles.btnOutline]}
              hitSlop={hitSlopTo44(80, 34)}
              accessibilityRole="button"
              accessibilityLabel={`Review who wants your referral for ${job.title}`}
            >
              <Text style={[styles.btnText, inkAction && styles.btnTextInk]}>Review</Text>
            </PressableScale>
          )}
        </View>
      </View>
    </Animated.View>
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
  top: { flexDirection: "row", alignItems: "flex-start", gap: 8 },
  titleCol: { flex: 1, minWidth: 0, gap: 4 },
  title: { fontFamily: Fonts.serif, fontSize: 20, lineHeight: 24, color: Colors.ink },
  meta: { fontFamily: Fonts.sans, fontSize: 12.5, color: Colors.muted },
  more: {
    width: 30,
    height: 30,
    marginTop: -4,
    marginRight: -6,
    alignItems: "center",
    justifyContent: "center",
  },
  bottom: { flexDirection: "row", alignItems: "center", gap: 10, marginTop: 14 },
  faces: { flexDirection: "row" },
  face: { borderRadius: 16, borderWidth: 2, borderColor: Glass.group },
  faceOverlap: { marginLeft: -9 },
  dot: { width: 7, height: 7, borderRadius: 4 },
  line: { flex: 1, minWidth: 0, fontFamily: Fonts.sansSemiBold, fontSize: 13.5, lineHeight: 18 },
  btn: {
    minHeight: 34,
    paddingHorizontal: 16,
    borderRadius: 17,
    alignItems: "center",
    justifyContent: "center",
  },
  btnInk: { backgroundColor: Colors.ink },
  btnOutline: { borderWidth: 1, borderColor: Colors.ink },
  btnText: { fontFamily: Fonts.sansSemiBold, fontSize: 13, color: Colors.ink },
  btnTextInk: { color: Colors.paper },
});
