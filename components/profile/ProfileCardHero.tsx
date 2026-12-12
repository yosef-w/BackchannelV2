// ProfileCardHero — the top of the Profile tab: your card as the other side
// sees it, and the editor for it. Tap the part you want to change (photo,
// name and title, location, bio, tags); anything missing is a dashed
// outline that says what to add.
//
// Built like the Referrals tab's Up next card (2026-12-12), so the app's
// "front" cards share one build: white and raised with a hairline edge, a
// small caps label with dots, a photo-and-name row, and words in the soft
// quote box (a candidate's on Referrals, your bio here). The dots are the
// tab's only measure of "how finished am I"; once finished they become a
// green "Ready".

import { Camera, Plus } from "@/components/ui/icons";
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
      <View style={styles.topRow}>
        <Text style={styles.eyebrow}>Your card</Text>
        {complete ? (
          <View style={styles.ready} accessible accessibilityLabel={`Ready. ${Audience} see this card.`}>
            <View style={styles.readyDot} />
            <Text style={styles.readyText}>Ready</Text>
          </View>
        ) : (
          <View
            style={styles.dots}
            accessible
            accessibilityRole="progressbar"
            accessibilityLabel={`${progress.done} of ${progress.total} done`}
          >
            {progress.total <= MAX_DOTS &&
              Array.from({ length: progress.total }, (_, i) => (
                <View key={i} style={[styles.dot, i < progress.done && styles.dotOn]} />
              ))}
            <Text style={styles.count}>{`${progress.done} of ${progress.total} done`}</Text>
          </View>
        )}
      </View>

      <View style={styles.person}>
        <TouchableOpacity
          onPress={onPhoto}
          activeOpacity={0.8}
          accessibilityRole="button"
          accessibilityLabel={photoUrl ? "Change profile photo" : "Add a profile photo"}
        >
          {photoUrl ? (
            <Image source={{ uri: photoUrl }} style={styles.photo} />
          ) : (
            <Avatar name={name} size={PHOTO} borderRadius={17} initialFontSize={20} />
          )}
          <View style={[styles.photoBadge, !photoUrl && styles.photoBadgeInk]}>
            {photoUrl ? (
              <Camera size={11} color={Colors.ink} strokeWidth={2.3} />
            ) : (
              <Plus size={12} color={Colors.paper} strokeWidth={2.8} />
            )}
          </View>
        </TouchableOpacity>

        <View style={styles.personText}>
          <TouchableOpacity
            onPress={onBasics}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel={`${name}, ${roleLine || "add your title"}. Edit name and title`}
          >
            <Text style={styles.name} numberOfLines={1}>
              {name || "Add your name"}
            </Text>
            <Text style={[styles.context, !roleLine && styles.missingText]} numberOfLines={2}>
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
              <Text style={styles.dashedPillText}>+ Add where you&apos;re based</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>

      {/* Your words in the quote box, as a candidate's are on Referrals. */}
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
        <TouchableOpacity onPress={onBio} activeOpacity={0.7} style={styles.dashedBox} accessibilityRole="button">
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
        <Text style={styles.footerText}>
          {complete ? `${Audience} see this card` : "Tap any part to change it"}
        </Text>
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

/** Up next's photo size. */
const PHOTO = 52;
/** Past this many parts the dots stop fitting; the count alone carries it. */
const MAX_DOTS = 12;

const styles = StyleSheet.create({
  // Up next's card (components/referrals/UpNextCard.tsx).
  card: {
    marginTop: 4,
    backgroundColor: Colors.paper,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: Glass.hairline,
    padding: 20,
    paddingBottom: 16,
    shadowColor: Colors.ink,
    shadowOpacity: 0.07,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 3,
  },
  topRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 16,
  },
  eyebrow: {
    fontSize: 12,
    lineHeight: 16,
    fontFamily: Fonts.sansMedium,
    color: Colors.ink,
    letterSpacing: 2,
    textTransform: "uppercase",
  },
  dots: { flexDirection: "row", alignItems: "center", gap: 4 },
  dot: { width: 5, height: 5, borderRadius: 2.5, backgroundColor: Colors.border },
  dotOn: { backgroundColor: Colors.ink },
  count: { marginLeft: 6, fontSize: 12, fontFamily: Fonts.sansMedium, color: Colors.muted },
  ready: { flexDirection: "row", alignItems: "center", gap: 6 },
  readyDot: { width: 7, height: 7, borderRadius: 3.5, backgroundColor: Colors.go },
  readyText: { fontSize: 12, fontFamily: Fonts.sansSemiBold, color: Colors.ink },
  person: { flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 16 },
  personText: { flex: 1, minWidth: 0, alignItems: "flex-start", gap: 2 },
  photo: { width: PHOTO, height: PHOTO, borderRadius: 17, backgroundColor: Colors.surface },
  photoBadge: {
    position: "absolute",
    right: -5,
    bottom: -5,
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: Colors.paper,
    backgroundColor: Glass.onPaper,
    alignItems: "center",
    justifyContent: "center",
  },
  photoBadgeInk: { backgroundColor: Colors.ink },
  name: { fontSize: 16, fontFamily: Fonts.sansSemiBold, color: Colors.ink },
  context: {
    fontSize: 13,
    lineHeight: 17,
    fontFamily: Fonts.sansMedium,
    color: Colors.muted,
    marginTop: 2,
  },
  missingText: { color: Colors.muted },
  location: { fontSize: 13, lineHeight: 17, fontFamily: Fonts.sans, color: Colors.muted },
  dashedPill: {
    marginTop: 4,
    height: 28,
    paddingHorizontal: 11,
    borderRadius: 14,
    borderWidth: 1.5,
    borderStyle: "dashed",
    borderColor: Colors.borderStrong,
    justifyContent: "center",
  },
  dashedPillText: { fontFamily: Fonts.sansSemiBold, fontSize: 12.5, color: Colors.muted },
  // Up next's quote box.
  quoteBox: {
    backgroundColor: Glass.onPaper,
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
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
  chipsEmpty: { alignSelf: "flex-start", marginTop: 14 },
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
  previewLink: { fontFamily: Fonts.sansSemiBold, fontSize: 14, color: Colors.ink },
});
