import { Globe, Link2, X } from "@/components/ui/icons";
import { isValidUrl } from "@/lib/validation";
import { requireOptionalNativeModule } from "expo";
import React, { useEffect, useState } from "react";
import {
    StyleSheet,
    Text,
    TextInput,
    TouchableOpacity,
    View,
} from "react-native";
import { CreateJobStepHeader } from "./CreateJobStepHeader";
import { useKeyboardVisible } from "./useKeyboardVisible";
import { AndroidInputFix, Colors, Fonts, Type } from "@/constants/theme";

interface CreateJobUrlScreenProps {
  visible: boolean;
  url: string;
  onSetUrl: (url: string) => void;
  /** Pass a link to read that one (the clipboard chip) instead of the field. */
  onContinue: (link?: string) => void;
  onClose: () => void;
}

/**
 * Step 1 — paste a job posting link. Detects a URL already sitting on the
 * clipboard (the overwhelmingly common case: a sponsor just copied the
 * posting) and offers it as a one-tap chip instead of a manual paste.
 */
export function CreateJobUrlScreen({
  visible,
  url,
  onSetUrl,
  onContinue,
  onClose,
}: CreateJobUrlScreenProps) {
  const [clipboardUrl, setClipboardUrl] = useState<string | null>(null);
  const keyboardVisible = useKeyboardVisible();

  useEffect(() => {
    if (!visible) {
      setClipboardUrl(null);
      return;
    }
    let cancelled = false;
    // The ExpoClipboard native module is resolved optionally: dev clients
    // built before the expo-clipboard dependency don't include it, and the
    // clipboard suggestion is a nice-to-have — degrade to manual paste.
    // getUrlAsync is iOS-only, hence the extra typeof guard.
    const NativeClipboard = requireOptionalNativeModule<{
      getUrlAsync?: () => Promise<string | null>;
    }>("ExpoClipboard");
    if (!NativeClipboard || typeof NativeClipboard.getUrlAsync !== "function") {
      return;
    }
    NativeClipboard.getUrlAsync()
      .then((clipped) => {
        if (!cancelled && clipped && isValidUrl(clipped)) {
          setClipboardUrl(clipped);
        }
      })
      .catch(() => {
        // Clipboard access can fail (permissions, platform quirks) — the
        // manual paste path still works, so this is silent.
      });
    return () => {
      cancelled = true;
    };
  }, [visible]);

  if (!visible) return null;

  const canContinue = isValidUrl(url.trim());

  return (
    <View style={styles.screen}>
      <CreateJobStepHeader title="New role" step={1} totalSteps={3} onClose={onClose} />
      {/* Keyboard avoidance is handled once at the flow root
          (CreateJobFlowScreen) — no per-screen KAV. */}
      <View style={styles.flex}>
        <View style={styles.content}>
          <Text style={styles.heading}>Paste the job link</Text>
          <Text style={styles.subheading}>
            We&apos;ll read the posting and build the listing for you. You can
            fine-tune everything before it goes live.
          </Text>

          {clipboardUrl && clipboardUrl !== url && (
            <TouchableOpacity
              style={styles.clipboardChip}
              // They copied it to use it: start reading straight away.
              onPress={() => {
                onSetUrl(clipboardUrl);
                setClipboardUrl(null);
                onContinue(clipboardUrl);
              }}
              accessibilityRole="button"
              activeOpacity={0.8}
            >
              <Link2 size={15} color={Colors.ink} />
              <Text style={styles.clipboardChipText} numberOfLines={1}>
                Read copied link: {clipboardUrl.replace(/^https?:\/\//, "")}
              </Text>
            </TouchableOpacity>
          )}

          <View style={styles.inputContainer}>
            <Globe color={Colors.muted} size={18} />
            <TextInput
              style={styles.textInput}
              placeholder="https://jobs.company.com/role"
              placeholderTextColor={Colors.muted}
              value={url}
              onChangeText={onSetUrl}
              keyboardType="url"
              autoCapitalize="none"
              autoCorrect={false}
              autoFocus
              onSubmitEditing={canContinue ? () => onContinue() : undefined}
              returnKeyType="go"
              accessibilityLabel="Job link"
            />
            {url.trim().length > 0 && (
              <TouchableOpacity
                onPress={() => onSetUrl("")}
                hitSlop={{ top: 14, bottom: 14, left: 14, right: 14 }}
                accessibilityRole="button"
                accessibilityLabel="Clear link"
              >
                <X color={Colors.muted} size={16} />
              </TouchableOpacity>
            )}
          </View>

          <Text style={styles.hint}>
            Works with Greenhouse, Lever, Workday, and most job boards.
          </Text>
        </View>

        <View style={[styles.footer, keyboardVisible && styles.footerKeyboard]}>
          <TouchableOpacity
            style={[styles.continueBtn, !canContinue && styles.continueBtnDisabled]}
            disabled={!canContinue}
            onPress={() => onContinue()}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityState={{ disabled: !canContinue }}
          >
            <Text
              style={[
                styles.continueBtnText,
                !canContinue && styles.continueBtnTextDisabled,
              ]}
            >
              Continue
            </Text>
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.paper },
  flex: { flex: 1 },
  content: { flex: 1, paddingHorizontal: 24, paddingTop: 28 },
  heading: {
    ...Type.title,
    fontSize: 26,
    lineHeight: 30,
    color: Colors.ink,
    marginBottom: 8,
  },
  subheading: {
    fontFamily: Fonts.sans,
    fontSize: 15,
    color: Colors.body,
    lineHeight: 21,
    marginBottom: 24,
  },
  clipboardChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: Colors.paper,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 999,
    paddingHorizontal: 15,
    paddingVertical: 12,
    marginBottom: 16,
  },
  clipboardChipText: {
    flex: 1,
    fontSize: 13,
    fontFamily: Fonts.sansSemiBold,
    color: Colors.ink,
  },
  // Letterpress rule-line input — the search fields' vocabulary.
  inputContainer: {
    flexDirection: "row",
    alignItems: "center",
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
    paddingHorizontal: 2,
    gap: 10,
  },
  textInput: {
    flex: 1,
    height: 52,
    fontSize: 15,
    color: Colors.ink,
    fontFamily: Fonts.sansMedium,
    paddingVertical: 0,
    ...AndroidInputFix,
  },
  hint: {
    fontSize: 13,
    color: Colors.muted,
    marginTop: 10,
    fontFamily: Fonts.sansMedium,
    lineHeight: 18,
  },
  footer: {
    paddingHorizontal: 24,
    paddingBottom: 24,
    paddingTop: 12,
  },
  footerKeyboard: { paddingBottom: 12 },
  continueBtn: {
    backgroundColor: Colors.ink,
    height: 54,
    borderRadius: 27,
    alignItems: "center",
    justifyContent: "center",
  },
  continueBtnDisabled: { backgroundColor: Colors.border },
  continueBtnText: { color: Colors.paper, fontSize: 15.5, fontFamily: Fonts.sansBold },
  continueBtnTextDisabled: { color: Colors.faint },
});
