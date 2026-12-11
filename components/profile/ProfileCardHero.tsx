// ProfileCardHero — the top of the Profile tab: your card as the other side
// sees it, and the editor for it. Tap the part you want to change (photo,
// name and title, location, bio, tags); anything missing is a dashed
// outline that says what to add. Until it's finished, one progress bar
// underneath is the tab's only measure of "how finished am I"; once it's
// finished the bar goes and the card closes on a quiet "ready" line
// (2026-12-11) — a full bar on a finished card was just noise.

import { Camera, Check, Plus } from "@/components/ui/icons";
import React from "react";
import { Image, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { Colors, Fonts, Glass } from "@/constants/theme";
import { hitSlopTo44 } from "@/lib/responsive";
import { Avatar } from "../ui/Avatar";
import { PressableScale } from "../ui/PressableScale";

export interface ProfileCardHeroProps {
  name: string;
  photoUrl: string | null;
  /** "Product Designer" or "Design Lead · Capital One". */
  roleLine: string;
  location: string;
  bio: string;
  chips: string[];
  /** Who reads this card: drives the empty-state copy. */
  audience: "sponsors" | "applicants";
  progress: { done: number; total: number };
  onPhoto: () => void;
  onBasics: () => void;
  onLocation: () => void;
  onBio: () => void;
  onChips: () => void;
  onPreview: () => void;
}

export function ProfileCardHero({
  name,
  photoUrl,
  roleLine,
  location,
  bio,
  chips,
  audience,
  progress,
  onPhoto,
  onBasics,
  onLocation,
  onBio,
  onChips,
  onPreview,
}: ProfileCardHeroProps) {
  const complete = progress.done >= progress.total;
  const Audience = audience === "sponsors" ? "Sponsors" : "Applicants";
  return (
    <View style={styles.card}>
      <Text style={styles.eyebrow}>Your card · tap any part to edit</Text>

      <View style={styles.top}>
        <TouchableOpacity
          onPress={onPhoto}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel={
            photoUrl ? "Change profile photo" : "Add a profile photo"
          }
        >
          {photoUrl ? (
            <Image source={{ uri: photoUrl }} style={styles.photo} />
          ) : (
            <Avatar
              name={name}
              size={68}
              borderRadius={20}
              initialFontSize={24}
            />
          )}
          <View style={[styles.photoBadge, !photoUrl && styles.photoBadgeInk]}>
            {photoUrl ? (
              <Camera size={12} color={Colors.ink} strokeWidth={2.3} />
            ) : (
              <Plus size={13} color={Colors.paper} strokeWidth={2.8} />
            )}
          </View>
        </TouchableOpacity>

        <View style={styles.identity}>
          <TouchableOpacity
            onPress={onBasics}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel={`${name}, ${roleLine || "add your title"}. Edit name and title`}
          >
            <Text style={styles.name} numberOfLines={2}>
              {name || "Add your name"}
            </Text>
            <Text
              style={[styles.role, !roleLine && styles.missingText]}
              numberOfLines={2}
            >
              {roleLine || "+ Add your title"}
            </Text>
          </TouchableOpacity>
          {location ? (
            <TouchableOpacity
              onPress={onLocation}
              activeOpacity={0.7}
              hitSlop={hitSlopTo44(160, 20)}
              accessibilityRole="button"
              accessibilityLabel={`${location}. Edit location`}
            >
              <Text style={styles.location}>{location}</Text>
            </TouchableOpacity>
          ) : (
            <TouchableOpacity
              onPress={onLocation}
              style={styles.dashedPill}
              activeOpacity={0.7}
              hitSlop={hitSlopTo44(180, 28)}
              accessibilityRole="button"
            >
              <Text style={styles.dashedPillText}>
                + Add where you&apos;re based
              </Text>
            </TouchableOpacity>
          )}
        </View>
      </View>

      {bio ? (
        <TouchableOpacity
          onPress={onBio}
          activeOpacity={0.7}
          style={styles.bioWrap}
          accessibilityRole="button"
          accessibilityLabel={`Bio: ${bio}. Edit bio`}
        >
          <Text style={styles.bio} numberOfLines={4}>
            {bio}
          </Text>
        </TouchableOpacity>
      ) : (
        <TouchableOpacity
          onPress={onBio}
          activeOpacity={0.7}
          style={styles.dashedBox}
          accessibilityRole="button"
        >
          <Text style={styles.dashedBoxText}>
            + Add a two-line bio. {Audience} read this first.
          </Text>
        </TouchableOpacity>
      )}

      {chips.length > 0 ? (
        <TouchableOpacity
          onPress={onChips}
          activeOpacity={0.7}
          style={styles.chips}
          accessibilityRole="button"
          accessibilityLabel={`${chips.join(", ")}. Edit`}
        >
          {chips.map((c) => (
            <View key={c} style={styles.chip}>
              <Text style={styles.chipText} numberOfLines={1}>
                {c}
              </Text>
            </View>
          ))}
        </TouchableOpacity>
      ) : (
        <TouchableOpacity
          onPress={onChips}
          activeOpacity={0.7}
          style={[styles.dashedPill, styles.chipsEmpty]}
          accessibilityRole="button"
        >
          <Text style={styles.dashedPillText}>+ Add skills</Text>
        </TouchableOpacity>
      )}

      {complete ? null : (
        <View
          style={styles.bar}
          accessible
          accessibilityRole="progressbar"
          accessibilityLabel={`${progress.done} of ${progress.total} done`}
        >
          {Array.from({ length: progress.total }, (_, i) => (
            <View key={i} style={[styles.seg, i < progress.done && styles.segOn]} />
          ))}
        </View>
      )}
      <View style={[styles.barRow, complete && styles.readyRow]}>
        {complete ? (
          <View style={styles.ready} accessible accessibilityLabel={`Complete. ${Audience} see this card.`}>
            <View style={styles.readySeal}>
              <Check size={11} color={Colors.paper} strokeWidth={3} />
            </View>
            <Text style={styles.readyText}>{Audience} see this card</Text>
          </View>
        ) : (
          <Text style={styles.barText}>{`${progress.done} of ${progress.total} done`}</Text>
        )}
        <PressableScale
          onPress={onPreview}
          hitSlop={hitSlopTo44(100, 24)}
          accessibilityRole="button"
          accessibilityLabel={`See your full card as ${audience} see it`}
        >
          <Text style={styles.previewLink}>See full card</Text>
        </PressableScale>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    marginTop: 16,
    backgroundColor: Glass.group,
    borderRadius: 24,
    padding: 18,
  },
  eyebrow: {
    fontSize: 12,
    lineHeight: 16,
    fontFamily: Fonts.sansMedium,
    color: Colors.muted,
    letterSpacing: 2,
    textTransform: "uppercase",
  },
  top: { flexDirection: "row", alignItems: "center", gap: 14, marginTop: 14 },
  photo: {
    width: 68,
    height: 68,
    borderRadius: 20,
    backgroundColor: Colors.surface,
  },
  photoBadge: {
    position: "absolute",
    right: -5,
    bottom: -5,
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 2,
    borderColor: Glass.group,
    backgroundColor: Glass.onPaper,
    alignItems: "center",
    justifyContent: "center",
    ...Glass.lensShadow,
  },
  photoBadgeInk: { backgroundColor: Colors.ink },
  identity: { flex: 1, minWidth: 0, alignItems: "flex-start", gap: 4 },
  name: {
    fontFamily: Fonts.serif,
    fontSize: 24,
    lineHeight: 28,
    color: Colors.ink,
    letterSpacing: -0.3,
  },
  role: {
    fontFamily: Fonts.sansMedium,
    fontSize: 13.5,
    lineHeight: 19,
    color: Colors.body,
    marginTop: 3,
  },
  missingText: { color: Colors.muted },
  location: { fontFamily: Fonts.sans, fontSize: 13, color: Colors.muted },
  dashedPill: {
    marginTop: 2,
    height: 28,
    paddingHorizontal: 11,
    borderRadius: 14,
    borderWidth: 1.5,
    borderStyle: "dashed",
    borderColor: Colors.borderStrong,
    justifyContent: "center",
  },
  dashedPillText: {
    fontFamily: Fonts.sansSemiBold,
    fontSize: 12.5,
    color: Colors.muted,
  },
  bioWrap: { marginTop: 14 },
  bio: {
    fontFamily: Fonts.serif,
    fontSize: 16,
    lineHeight: 22,
    color: Colors.ink,
  },
  dashedBox: {
    marginTop: 14,
    borderWidth: 1.5,
    borderStyle: "dashed",
    borderColor: Colors.borderStrong,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  dashedBoxText: {
    fontFamily: Fonts.sansSemiBold,
    fontSize: 13.5,
    color: Colors.muted,
  },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 12 },
  chipsEmpty: { alignSelf: "flex-start", marginTop: 12 },
  chip: {
    height: 28,
    paddingHorizontal: 11,
    borderRadius: 14,
    backgroundColor: Colors.paper,
    borderWidth: 1,
    borderColor: Colors.border,
    justifyContent: "center",
    maxWidth: 200,
  },
  chipText: {
    fontFamily: Fonts.sansSemiBold,
    fontSize: 12.5,
    color: Colors.ink,
  },
  bar: { flexDirection: "row", gap: 4, marginTop: 16 },
  seg: { flex: 1, height: 5, borderRadius: 3, backgroundColor: Colors.border },
  segOn: { backgroundColor: Colors.ink },
  barRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginTop: 8,
  },
  barText: { fontFamily: Fonts.sansSemiBold, fontSize: 13, color: Colors.ink },
  // Finished: a hairline closes the card instead of the bar.
  readyRow: {
    marginTop: 16,
    paddingTop: 14,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Glass.hairline,
  },
  ready: { flexDirection: "row", alignItems: "center", gap: 8 },
  readySeal: {
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: Colors.go,
    alignItems: "center",
    justifyContent: "center",
  },
  readyText: { fontFamily: Fonts.sansSemiBold, fontSize: 13, color: Colors.ink },
  previewLink: {
    fontFamily: Fonts.sansSemiBold,
    fontSize: 13,
    color: Colors.ink,
    textDecorationLine: "underline",
  },
});
