// ProfileNextStep — the Profile tab's single "Up next" card: the gap that
// matters most, why it matters, and the controls that finish it right here
// (edit the bio starter and save, type your city, upload a résumé and watch
// it fill in). It disappears once the card is complete; months later it
// comes back only as a one-tap freshness check. Copy lives in
// profileSteps.ts; this file lays it out.

import {
  Briefcase,
  Camera,
  FileText,
  MapPin,
  MessageSquareQuote,
  Pencil,
  RefreshCw,
  Star,
  User,
} from "@/components/ui/icons";
import React, { useState } from "react";
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import Animated, { FadeIn } from "react-native-reanimated";
import { GOOGLE_PLACES_API_KEY } from "@/constants/config";
import { Colors, Fonts, Glass } from "@/constants/theme";
import { hitSlopTo44 } from "@/lib/responsive";
import { PressableScale } from "../ui/PressableScale";
import { PlacesAutocomplete } from "../ui/PlacesAutocomplete";
import { PhotoFramingGuide } from "./PhotoFramingGuide";
import type { ProfileRole, StepCopy, StepKey } from "./profileSteps";

export type NextStepKind = StepKey | "fresh-resume" | "fresh-role";

export type NextStepAction =
  | "takePhoto"
  | "pickPhoto"
  | "uploadResume"
  | "resumeByHand"
  | "openPrompts"
  | "openBasics"
  | "openSkills"
  | "freshConfirm"
  | "freshUpdate";

export interface ResumeProgress {
  step: "idle" | "uploading" | "analyzing" | "done" | "error";
  elapsedSecs: number;
  error?: string | null;
}

export interface ProfileNextStepProps {
  kind: NextStepKind;
  role: ProfileRole;
  copy: StepCopy;
  /** Steps left including this one; "Not now" shows when there's another. */
  remaining: number;
  /** Bio step: the starter to edit (or empty). */
  bioDraft?: string | null;
  /** Prompts step: an unanswered prompt and its example. */
  promptExample?: { question: string; example: string } | null;
  resume?: ResumeProgress;
  onAction: (action: NextStepAction) => void;
  onSaveBio: (text: string) => Promise<void>;
  onSaveCity: (text: string) => Promise<void>;
  onNotNow?: () => void;
}

const ICONS: Record<
  NextStepKind,
  React.ComponentType<{ size?: number; color?: string; strokeWidth?: number }>
> = {
  resume: FileText,
  photo: Camera,
  bio: Pencil,
  prompts: MessageSquareQuote,
  city: MapPin,
  basics: User,
  skills: Star,
  background: Briefcase,
  "fresh-resume": RefreshCw,
  "fresh-role": RefreshCw,
};

export function ProfileNextStep({
  kind,
  role,
  copy,
  remaining,
  bioDraft,
  promptExample,
  resume,
  onAction,
  onSaveBio,
  onSaveCity,
  onNotNow,
}: ProfileNextStepProps) {
  const Icon = ICONS[kind];
  const [bio, setBio] = useState(bioDraft ?? "");
  const [city, setCity] = useState("");
  const [manualCity, setManualCity] = useState(!GOOGLE_PLACES_API_KEY);
  const [saving, setSaving] = useState(false);

  const save = async (fn: () => Promise<void>) => {
    if (saving) return;
    setSaving(true);
    try {
      await fn();
    } catch {
      // The save path toasts its own error; keep the card so they can retry.
    } finally {
      setSaving(false);
    }
  };

  const uploading =
    resume && (resume.step === "uploading" || resume.step === "analyzing");
  const usesResume =
    kind === "resume" || kind === "background" || kind === "fresh-resume";

  let primary: {
    label: string;
    onPress: () => void;
    disabled?: boolean;
  } | null = null;
  let secondary: { label: string; onPress: () => void } | null = null;
  switch (kind) {
    case "resume":
      primary = {
        label: "Upload résumé",
        onPress: () => onAction("uploadResume"),
      };
      secondary = {
        label: "Fill it in by hand",
        onPress: () => onAction("resumeByHand"),
      };
      break;
    case "background":
      primary = {
        label: "Upload résumé",
        onPress: () => onAction("uploadResume"),
      };
      secondary = {
        label: "Add by hand",
        onPress: () => onAction("resumeByHand"),
      };
      break;
    case "photo":
      primary = { label: "Take a photo", onPress: () => onAction("takePhoto") };
      secondary = {
        label: "Choose from library",
        onPress: () => onAction("pickPhoto"),
      };
      break;
    case "bio":
      primary = {
        label: "Save bio",
        onPress: () => save(() => onSaveBio(bio.trim())),
        disabled: !bio.trim(),
      };
      break;
    case "prompts":
      primary = {
        label: "Answer a prompt",
        onPress: () => onAction("openPrompts"),
      };
      break;
    case "city":
      // Always offered: a typed city counts even when it isn't picked from
      // the suggestions.
      primary = {
        label: "Save",
        onPress: () => save(() => onSaveCity(city.trim())),
        disabled: !city.trim(),
      };
      break;
    case "basics":
      primary = { label: "Add them", onPress: () => onAction("openBasics") };
      break;
    case "skills":
      primary = {
        label: role === "applicant" ? "Add skills" : "Add what you help with",
        onPress: () => onAction("openSkills"),
      };
      break;
    case "fresh-resume":
      primary = {
        label: "Upload new résumé",
        onPress: () => onAction("uploadResume"),
      };
      secondary = {
        label: "Still current",
        onPress: () => onAction("freshConfirm"),
      };
      break;
    case "fresh-role":
      primary = {
        label: "Yes, still there",
        onPress: () => onAction("freshConfirm"),
      };
      secondary = {
        label: "I changed roles",
        onPress: () => onAction("freshUpdate"),
      };
      break;
  }

  const fresh = kind === "fresh-resume" || kind === "fresh-role";

  return (
    <Animated.View entering={FadeIn.duration(220)} style={styles.card}>
      <Text style={styles.eyebrow}>{fresh ? "Keep it fresh" : "Up next"}</Text>
      <View style={styles.head}>
        <View style={styles.iconTile}>
          <Icon size={22} color={Colors.ink} strokeWidth={1.9} />
        </View>
        <View style={styles.headText}>
          <Text style={styles.headline} accessibilityRole="header">
            {copy.headline}
          </Text>
          <Text style={styles.facts}>{copy.facts}</Text>
        </View>
      </View>
      <Text style={styles.explain}>{copy.explain}</Text>

      {kind === "photo" && role === "applicant" && (
        <PhotoFramingGuide style={styles.guide} />
      )}

      {kind === "bio" && (
        <View style={styles.draftBox}>
          <Text style={styles.draftLabel}>
            {bioDraft ? "Starter, ready to edit" : "Your bio"}
          </Text>
          <TextInput
            style={styles.draftInput}
            value={bio}
            onChangeText={setBio}
            multiline
            maxLength={1000}
            placeholder={
              role === "applicant"
                ? "What you do, and what you're looking for next."
                : "What you do, and how you can help."
            }
            placeholderTextColor={Colors.muted}
            autoCapitalize="sentences"
            accessibilityLabel="Bio"
          />
        </View>
      )}

      {kind === "prompts" && !!promptExample && (
        <View style={styles.draftBox}>
          <Text style={styles.draftLabel}>{promptExample.question}</Text>
          <Text style={styles.example}>{promptExample.example}</Text>
        </View>
      )}

      {kind === "city" && (
        <View style={styles.cityWrap}>
          {manualCity ? (
            <View style={styles.cityInputWrap}>
              <MapPin color={Colors.faint} size={18} />
              <TextInput
                style={styles.cityInput}
                value={city}
                onChangeText={setCity}
                placeholder="e.g., Austin, TX"
                placeholderTextColor={Colors.muted}
                autoCapitalize="words"
                returnKeyType="done"
                onSubmitEditing={() =>
                  city.trim() && save(() => onSaveCity(city.trim()))
                }
                accessibilityLabel="City"
              />
            </View>
          ) : (
            <PlacesAutocomplete
              mode="city"
              inputStyle={styles.cityPlaces}
              placeholder="Start typing your city"
              onChangeText={setCity}
              onSelect={(addr) => {
                const value =
                  [addr.city, addr.state].filter(Boolean).join(", ") ||
                  addr.city;
                if (!value) return;
                // So Save repeats this pick, not the letters typed before it.
                setCity(value);
                save(() => onSaveCity(value));
              }}
              onError={() => setManualCity(true)}
              onSwitchToManual={() => setManualCity(true)}
            />
          )}
        </View>
      )}

      {usesResume && uploading ? (
        <View style={styles.progress} accessibilityLiveRegion="polite">
          <ActivityIndicator color={Colors.ink} />
          <View style={styles.progressText}>
            <Text style={styles.progressTitle}>
              {resume!.step === "uploading"
                ? "Uploading your résumé…"
                : "Filling in your profile…"}
            </Text>
            <Text style={styles.progressSub}>
              {resume!.elapsedSecs < 30
                ? "About a minute. You can leave this screen."
                : "Almost there."}
            </Text>
          </View>
          <Text style={styles.progressSecs}>{resume!.elapsedSecs}s</Text>
        </View>
      ) : (
        <>
          {usesResume && resume?.step === "error" && !!resume.error && (
            <Text style={styles.error}>{resume.error}</Text>
          )}
          {primary && (
            <PressableScale
              pressedScale={0.96}
              style={[
                styles.primary,
                (primary.disabled || saving) && styles.primaryDim,
              ]}
              onPress={primary.onPress}
              disabled={primary.disabled || saving}
              accessibilityRole="button"
              accessibilityState={{
                disabled: !!primary.disabled || saving,
                busy: saving,
              }}
            >
              {saving ? (
                <ActivityIndicator color={Colors.paper} />
              ) : (
                <Text style={styles.primaryText}>{primary.label}</Text>
              )}
            </PressableScale>
          )}
          {(secondary || (onNotNow && remaining > 1)) && (
            <View style={styles.footer}>
              {secondary && (
                <PressableScale
                  pressedScale={0.97}
                  style={styles.secondary}
                  onPress={secondary.onPress}
                  accessibilityRole="button"
                >
                  <Text style={styles.secondaryText}>{secondary.label}</Text>
                </PressableScale>
              )}
              {onNotNow && remaining > 1 && (
                <TouchableOpacity
                  style={styles.notNow}
                  onPress={onNotNow}
                  hitSlop={hitSlopTo44(90, 44)}
                  accessibilityRole="button"
                  accessibilityLabel="Not now, show this later"
                >
                  <Text style={styles.notNowText}>Not now</Text>
                </TouchableOpacity>
              )}
            </View>
          )}
        </>
      )}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  card: {
    marginTop: 16,
    backgroundColor: Colors.paper,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: 18,
    shadowColor: Colors.ink,
    shadowOpacity: 0.07,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 3,
  },
  eyebrow: {
    fontSize: 12,
    lineHeight: 16,
    fontFamily: Fonts.sansMedium,
    color: Colors.ink,
    letterSpacing: 2,
    textTransform: "uppercase",
  },
  head: { flexDirection: "row", alignItems: "center", gap: 12, marginTop: 14 },
  iconTile: {
    width: 52,
    height: 52,
    borderRadius: 16,
    backgroundColor: Glass.group,
    alignItems: "center",
    justifyContent: "center",
  },
  headText: { flex: 1, minWidth: 0 },
  headline: {
    fontFamily: Fonts.serif,
    fontSize: 22,
    lineHeight: 26,
    color: Colors.ink,
  },
  facts: {
    fontFamily: Fonts.sans,
    fontSize: 13,
    lineHeight: 18,
    color: Colors.muted,
    marginTop: 3,
  },
  explain: {
    fontFamily: Fonts.sans,
    fontSize: 14.5,
    lineHeight: 21,
    color: Colors.body,
    marginTop: 12,
  },
  guide: { marginTop: 12 },
  draftBox: {
    marginTop: 12,
    backgroundColor: Glass.group,
    borderRadius: 16,
    borderBottomLeftRadius: 6,
    paddingHorizontal: 14,
    paddingTop: 11,
    paddingBottom: 12,
  },
  draftLabel: {
    fontSize: 11,
    lineHeight: 14,
    fontFamily: Fonts.sansMedium,
    color: Colors.muted,
    letterSpacing: 1.6,
    textTransform: "uppercase",
  },
  draftInput: {
    fontFamily: Fonts.sans,
    fontSize: 15,
    lineHeight: 21,
    color: Colors.ink,
    marginTop: 6,
    minHeight: 64,
    padding: 0,
    textAlignVertical: "top",
  },
  example: {
    fontFamily: Fonts.serifItalic,
    fontSize: 15.5,
    lineHeight: 21,
    color: Colors.muted,
    marginTop: 5,
  },
  cityWrap: { marginTop: 14 },
  cityInputWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    borderRadius: 14,
    paddingHorizontal: 12,
    height: 50,
  },
  cityInput: {
    flex: 1,
    fontFamily: Fonts.sans,
    fontSize: 16,
    color: Colors.ink,
  },
  cityPlaces: {
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    borderRadius: 14,
    paddingHorizontal: 14,
    height: 50,
    fontFamily: Fonts.sans,
    fontSize: 16,
    color: Colors.ink,
  },
  progress: {
    marginTop: 16,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: Glass.group,
    borderRadius: 16,
    padding: 14,
  },
  progressText: { flex: 1 },
  progressTitle: {
    fontFamily: Fonts.sansSemiBold,
    fontSize: 14.5,
    color: Colors.ink,
  },
  progressSub: {
    fontFamily: Fonts.sans,
    fontSize: 12.5,
    color: Colors.muted,
    marginTop: 2,
  },
  progressSecs: {
    fontFamily: Fonts.sansMedium,
    fontSize: 12.5,
    color: Colors.muted,
  },
  error: {
    fontFamily: Fonts.sans,
    fontSize: 13,
    color: Colors.danger,
    marginTop: 12,
  },
  primary: {
    marginTop: 16,
    height: 50,
    borderRadius: 25,
    backgroundColor: Colors.ink,
    alignItems: "center",
    justifyContent: "center",
  },
  primaryDim: { opacity: 0.4 },
  primaryText: {
    color: Colors.paper,
    fontSize: 15.5,
    fontFamily: Fonts.sansSemiBold,
  },
  footer: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 8 },
  secondary: {
    flex: 1,
    height: 46,
    borderRadius: 23,
    backgroundColor: Glass.onPaper,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Glass.hairline,
    alignItems: "center",
    justifyContent: "center",
  },
  secondaryText: {
    fontFamily: Fonts.sansSemiBold,
    fontSize: 14.5,
    color: Colors.ink,
  },
  notNow: {
    height: 46,
    paddingHorizontal: 12,
    justifyContent: "center",
    marginLeft: "auto",
  },
  notNowText: {
    fontFamily: Fonts.sansSemiBold,
    fontSize: 14,
    color: Colors.muted,
  },
});
