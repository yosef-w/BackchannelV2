// ProfileCardHero — the top of the Profile tab: your card as the other side
// sees it, and the editor for it. Tap the part you want to change (photo,
// name and title, location, bio, tags); anything missing is a dashed
// outline that says what to add.
//
// 2026-12-13 ("paper cover and a bigger photo"): reads as a profile, not
// as Referrals' Up next. A short band of the Home card's warm paper and
// grain runs across the top; your photo sits large across its edge, with
// how finished you are as a thin ring around it; your name leads in serif.
// Then your words in the quote box, your tags, and a quiet footer.

import { Camera, Plus } from "@/components/ui/icons";
import React from "react";
import { Image, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import Svg, { Circle, Defs, RadialGradient, Rect, Stop } from "react-native-svg";
import { Colors, Fonts, Glass } from "@/constants/theme";
import { FontScale, hitSlopTo44 } from "@/lib/responsive";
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
  const share = progress.total > 0 ? Math.min(1, progress.done / progress.total) : 1;
  return (
    <View style={styles.shadow}>
      <View style={styles.card}>
        {/* The cover: the Home card's paper, lit from above, with grain. */}
        <View style={styles.cover} pointerEvents="none">
          <Svg style={StyleSheet.absoluteFill} preserveAspectRatio="none">
            <Defs>
              <RadialGradient id="coverLight" cx="50%" cy="0%" rx="120%" ry="140%">
                <Stop offset="0" stopColor="#FFFFFF" stopOpacity={1} />
                <Stop offset="0.6" stopColor="#F3F2ED" stopOpacity={1} />
                <Stop offset="1" stopColor="#E9E8E2" stopOpacity={1} />
              </RadialGradient>
            </Defs>
            <Rect x="0" y="0" width="100%" height="100%" fill="url(#coverLight)" />
          </Svg>
          <Image source={GRAIN} resizeMode="repeat" style={styles.grain} />
        </View>

        <View style={styles.body}>
          <View style={styles.photoRow}>
            <TouchableOpacity
              onPress={onPhoto}
              activeOpacity={0.8}
              accessibilityRole="button"
              accessibilityLabel={`${photoUrl ? "Change profile photo" : "Add a profile photo"}. ${
                complete ? "Card ready" : `${progress.done} of ${progress.total} done`
              }`}
            >
              <View style={styles.ringWrap}>
                <Svg width={RING} height={RING} style={StyleSheet.absoluteFill}>
                  <Circle
                    cx={RING / 2}
                    cy={RING / 2}
                    r={RING_R}
                    stroke={Colors.border}
                    strokeWidth={RING_W}
                    fill={Colors.paper}
                  />
                  <Circle
                    cx={RING / 2}
                    cy={RING / 2}
                    r={RING_R}
                    stroke={complete ? Colors.go : Colors.ink}
                    strokeWidth={RING_W}
                    fill="none"
                    strokeLinecap="round"
                    strokeDasharray={`${RING_C * share} ${RING_C}`}
                    transform={`rotate(-90 ${RING / 2} ${RING / 2})`}
                  />
                </Svg>
                {photoUrl ? (
                  <Image source={{ uri: photoUrl }} style={styles.photo} />
                ) : (
                  <Avatar name={name} size={PHOTO} borderRadius={PHOTO / 2} initialFontSize={28} />
                )}
              </View>
              <View style={[styles.photoBadge, !photoUrl && styles.photoBadgeInk]}>
                {photoUrl ? (
                  <Camera size={12} color={Colors.ink} strokeWidth={2.3} />
                ) : (
                  <Plus size={13} color={Colors.paper} strokeWidth={2.8} />
                )}
              </View>
            </TouchableOpacity>

            <PressableScale
              onPress={onBasics}
              style={styles.editPill}
              pressedScale={0.96}
              hitSlop={hitSlopTo44(60, 32)}
              accessibilityRole="button"
              accessibilityLabel="Edit name, title and contact"
            >
              <Text style={styles.editPillText} maxFontSizeMultiplier={FontScale.control}>
                Edit
              </Text>
            </PressableScale>
          </View>

          <TouchableOpacity
            onPress={onBasics}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel={`${name}, ${roleLine || "add your title"}. Edit name and title`}
          >
            <Text style={styles.name} numberOfLines={2}>
              {name || "Add your name"}
            </Text>
            <Text style={styles.context} numberOfLines={2}>
              {roleLine || "+ Add your title"}
            </Text>
          </TouchableOpacity>
          {location ? (
            <TouchableOpacity
              onPress={onLocation}
              activeOpacity={0.7}
              hitSlop={hitSlopTo44(160, 20)}
              style={styles.locationTap}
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
              <Text style={styles.dashedPillText}>+ Add where you&apos;re based</Text>
            </TouchableOpacity>
          )}

          {/* Your words in the quote box. */}
          {bio ? (
            <TouchableOpacity
              onPress={onBio}
              activeOpacity={0.7}
              style={styles.quoteBox}
              accessibilityRole="button"
              accessibilityLabel={`Bio: ${bio}. Edit bio`}
            >
              <Text style={styles.quote} numberOfLines={4}>
                {`\u201C${bio}\u201D`}
              </Text>
            </TouchableOpacity>
          ) : (
            <TouchableOpacity
              onPress={onBio}
              activeOpacity={0.7}
              style={[styles.dashedBox, styles.quoteGap]}
              accessibilityRole="button"
            >
              <Text style={styles.dashedBoxText}>+ Add a two-line bio. {Audience} read this first.</Text>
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

          <View style={styles.footer}>
            {complete ? (
              <View style={styles.ready} accessible accessibilityLabel={`Ready. ${Audience} see this card.`}>
                <View style={styles.readyDot} />
                <Text style={styles.readyText}>Ready</Text>
              </View>
            ) : (
              <Text style={styles.footerText}>{`${progress.done} of ${progress.total} done`}</Text>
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
      </View>
    </View>
  );
}

const GRAIN = require("@/assets/textures/grain.png");
/** The cover band's height; the photo straddles its bottom edge. */
const COVER = 64;
const PHOTO = 72;
const RING_W = 3;
/** Ring = photo + a 3pt gap + the stroke, all round. */
const RING = PHOTO + 2 * (3 + RING_W);
const RING_R = (RING - RING_W) / 2;
const RING_C = 2 * Math.PI * RING_R;
const RADIUS = 24;

const styles = StyleSheet.create({
  // Shadow on the outside, clip on the inside (iOS drops a shadow on a
  // view that clips).
  shadow: {
    marginTop: 4,
    borderRadius: RADIUS,
    backgroundColor: Colors.paper,
    shadowColor: Colors.ink,
    shadowOpacity: 0.07,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 3,
  },
  card: {
    borderRadius: RADIUS,
    borderWidth: 1,
    borderColor: Glass.hairline,
    overflow: "hidden",
    backgroundColor: Colors.paper,
  },
  cover: { height: COVER },
  grain: {
    position: "absolute",
    top: 0,
    left: 0,
    width: "100%",
    height: "100%",
  },
  body: { paddingHorizontal: 20, paddingBottom: 16 },
  photoRow: {
    flexDirection: "row",
    alignItems: "flex-end",
    justifyContent: "space-between",
    marginTop: -RING / 2,
    marginBottom: 10,
  },
  ringWrap: {
    width: RING,
    height: RING,
    alignItems: "center",
    justifyContent: "center",
  },
  photo: {
    width: PHOTO,
    height: PHOTO,
    borderRadius: PHOTO / 2,
    backgroundColor: Colors.surface,
  },
  photoBadge: {
    position: "absolute",
    right: 0,
    bottom: 2,
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 2,
    borderColor: Colors.paper,
    backgroundColor: Glass.onPaper,
    alignItems: "center",
    justifyContent: "center",
  },
  photoBadgeInk: { backgroundColor: Colors.ink },
  editPill: {
    minHeight: 32,
    paddingHorizontal: 14,
    borderRadius: 16,
    backgroundColor: Glass.onPaper,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Glass.hairline,
    justifyContent: "center",
    marginBottom: 6,
  },
  editPillText: { fontFamily: Fonts.sansSemiBold, fontSize: 13, color: Colors.ink },
  name: { fontFamily: Fonts.serif, fontSize: 26, lineHeight: 31, color: Colors.ink },
  context: {
    fontSize: 14,
    lineHeight: 19,
    fontFamily: Fonts.sansMedium,
    color: Colors.muted,
    marginTop: 2,
  },
  locationTap: { alignSelf: "flex-start", marginTop: 2 },
  location: { fontSize: 13, lineHeight: 18, fontFamily: Fonts.sans, color: Colors.muted },
  dashedPill: {
    alignSelf: "flex-start",
    marginTop: 6,
    height: 28,
    paddingHorizontal: 11,
    borderRadius: 14,
    borderWidth: 1.5,
    borderStyle: "dashed",
    borderColor: Colors.borderStrong,
    justifyContent: "center",
  },
  dashedPillText: { fontFamily: Fonts.sansSemiBold, fontSize: 12.5, color: Colors.muted },
  quoteBox: {
    marginTop: 14,
    backgroundColor: Glass.onPaper,
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  quoteGap: { marginTop: 14 },
  quote: { fontFamily: Fonts.serifItalic, fontSize: 15.5, lineHeight: 22, color: Colors.ink },
  dashedBox: {
    borderWidth: 1.5,
    borderStyle: "dashed",
    borderColor: Colors.borderStrong,
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  dashedBoxText: { fontFamily: Fonts.sansSemiBold, fontSize: 13.5, color: Colors.muted },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 14 },
  chipsEmpty: { marginTop: 14 },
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
  chipText: { fontFamily: Fonts.sansSemiBold, fontSize: 12.5, color: Colors.ink },
  footer: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginTop: 16,
  },
  footerText: { fontFamily: Fonts.sans, fontSize: 13, color: Colors.muted },
  ready: { flexDirection: "row", alignItems: "center", gap: 6 },
  readyDot: { width: 7, height: 7, borderRadius: 3.5, backgroundColor: Colors.go },
  readyText: { fontSize: 13, fontFamily: Fonts.sansSemiBold, color: Colors.ink },
  previewLink: { fontFamily: Fonts.sansSemiBold, fontSize: 14, color: Colors.ink },
});
