// EditorScreen — the shared full-screen shell for every Account editor
// (Edit Profile, Edit Resume, Privacy & Security, Notifications, Insights).
//
// Replaces the old pattern of small blur-overlay popups (and, in Privacy &
// Security's case, a modal opening a second modal on top of it) with one
// consistent full-screen page: slide up, white background, a header with
// back/close + title + an optional right-side slot (used for the
// autosave "Saved" indicator), safe-area aware throughout.
//
// Supports sub-steps within the same screen (pass onBack instead of relying
// on onClose) so flows like Change Password don't need to stack a second
// modal — they just push a step inside this one.

import { ChevronLeft, X } from "@/components/ui/icons";
import React from "react";
import {
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  SafeAreaView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
// Auto-scrolls the focused input above the keyboard (PM: "auto-scroll as
// I navigate through inputs") — same wrapper AuthScreen uses; degrades to
// KeyboardAvoidingView+ScrollView on binaries without the native module.
import { KeyboardAwareScrollView } from "@/components/ui/keyboard";
import { Colors, Fonts } from "@/constants/theme";
import { contentColumn, formColumn } from "@/lib/responsive";

/** Long enough for the blur (and the save it starts) to reach JS. */
const BLUR_BEAT_MS = 60;

interface EditorScreenProps {
  visible: boolean;
  title: string;
  onClose: () => void;
  /**
   * When provided, the header shows a back chevron (not an X) and calls
   * this instead of onClose — use for a sub-step pushed within the same
   * screen (e.g. Change Password inside Privacy & Security).
   */
  onBack?: () => void;
  /** Right-side header slot — typically the autosave status pill. */
  headerRight?: React.ReactNode;
  children: React.ReactNode;
  /** Set false for screens that manage their own ScrollView/layout. */
  scrollable?: boolean;
  /** Width cap for the content. Editors take the narrow form column;
   * a list that pages deeper into a tab screen (Matches "See all") takes
   * that screen's wider content column so it lines up with what it left. */
  column?: "form" | "content";
}

export function EditorScreen({
  visible,
  title,
  onClose,
  onBack,
  headerRight,
  children,
  scrollable = true,
  column = "form",
}: EditorScreenProps) {
  // Every field in here saves when focus leaves it, so let go of the
  // keyboard before the screen goes: tapping X straight from a field used to
  // take the field away with its last edit still in it.
  const leave = () => {
    const go = onBack ?? onClose;
    const typing = Keyboard.isVisible();
    Keyboard.dismiss();
    if (typing) setTimeout(go, BLUR_BEAT_MS);
    else go();
  };
  const columnStyle = column === "content" ? contentColumn : formColumn;
  return (
    <Modal
      visible={visible}
      animationType="slide"
      onRequestClose={leave}
    >
      <SafeAreaView style={styles.safeArea}>
        {/* Header sits outside the keyboard-handling containers — it's
            pinned at the top and never needs to move for the keyboard. */}
        <View style={styles.header}>
          <TouchableOpacity
            onPress={leave}
            style={styles.headerBtn}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            accessibilityRole="button"
            accessibilityLabel={onBack ? "Back" : "Close"}
          >
            {onBack ? (
              <ChevronLeft color={Colors.ink} size={24} strokeWidth={2.2} />
            ) : (
              <X color={Colors.ink} size={22} strokeWidth={2.2} />
            )}
          </TouchableOpacity>
          <Text style={styles.title} numberOfLines={1}>
            {title}
          </Text>
          <View style={styles.headerRightSlot}>{headerRight}</View>
        </View>

        {scrollable ? (
          /* KeyboardAwareScrollView handles keyboard avoidance itself —
             wrapping it in a KeyboardAvoidingView would double-shift. */
          <KeyboardAwareScrollView
            style={styles.flex}
            bottomOffset={24}
            contentContainerStyle={styles.scrollContent}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {/* Every Account editor (Edit Profile, Résumé, Privacy &
                Security, Notifications, Prompts, and PrivacySecurityScreen's
                Change Password/Email/Delete sub-steps) shares this one
                shell, so capping the column HERE fixes all of them at once
                — previously every field, row and button ran the full
                iPad width (976pt+ on a 13"). formColumn reads no window
                size (a static max-width), so it's correct at every size,
                including mid-rotation, and is wider than any phone, so
                iPhone is unchanged. */}
            <View style={columnStyle}>{children}</View>
          </KeyboardAwareScrollView>
        ) : (
          <KeyboardAvoidingView
            style={styles.flex}
            behavior={Platform.OS === "ios" ? "padding" : undefined}
          >
            <View style={[styles.flex, columnStyle]}>{children}</View>
          </KeyboardAvoidingView>
        )}
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: Colors.paper },
  flex: { flex: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  headerBtn: {
    width: 40,
    height: 40,
    alignItems: "center",
    justifyContent: "flex-start",
  },
  // Compact nav-bar title (17px) — below the serif's readability floor,
  // system font kept, token color only. Shared by every settings
  // sub-screen (Change Password, Privacy & Security, Notifications, etc.).
  title: {
    flex: 1,
    fontSize: 17,
    fontFamily: Fonts.sansBold,
    color: Colors.ink,
    textAlign: "center",
    letterSpacing: -0.3,
  },
  headerRightSlot: {
    minWidth: 40,
    alignItems: "flex-end",
    justifyContent: "center",
  },
  scrollContent: {
    paddingHorizontal: 20,
    paddingTop: 20,
    paddingBottom: 48,
  },
});
