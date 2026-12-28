// PromptsIntake — Hinge-style profile prompts (personality intake).
//
// Three focused moments:
//   1. Slots      — filled prompt cards + empty "answer a prompt" invitations.
//   2. Library    — a full-screen, categorized, searchable prompt picker.
//   3. Editor     — a calm full-screen answer editor with an example placeholder.
//
// Pure UI over the existing insights data shape (`{ question, answer }[]`), so
// it drops into both signup questionnaires with no data-model change.

import { ChevronRight, Pencil, Plus, Search, X } from "@/components/ui/icons";
import React, { useMemo, useState } from "react";
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import Animated, { FadeIn, FadeInDown } from "react-native-reanimated";
import type { PromptCategory } from "@/constants/prompts";
import { AndroidInputFix, Colors, Fonts, Type } from "@/constants/theme";
import { ScreenContainer } from "./ScreenContainer";
import { hitSlopTo44 } from "@/lib/responsive";

export interface PromptAnswer {
  question: string;
  answer: string;
}

interface PromptsIntakeProps {
  value: PromptAnswer[];
  onChange: (next: PromptAnswer[]) => void;
  categories: PromptCategory[];
  examples?: Record<string, string>;
  /** Minimum answered prompts (empty slots shown up to this). Default 2. */
  min?: number;
  /** Maximum answered prompts. Default 3. */
  max?: number;
  maxAnswerLength?: number;
  subtitle?: string;
  /** Label on the dashed empty slot. Default "Answer a prompt". */
  emptySlotLabel?: string;
}

export function PromptsIntake({
  value,
  onChange,
  categories,
  examples = {},
  min = 2,
  max = 3,
  maxAnswerLength = 200,
  subtitle,
  emptySlotLabel = "Answer a prompt",
}: PromptsIntakeProps) {
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [search, setSearch] = useState("");
  // Editor state: `editorPrompt` non-null means the editor is open.
  const [editorPrompt, setEditorPrompt] = useState<string | null>(null);
  const [editorIndex, setEditorIndex] = useState<number | null>(null);
  const [draft, setDraft] = useState("");
  // The prompt being swapped out while the library is open from the editor.
  // Closing the library without picking another returns to it, with the
  // answer still there.
  const [changingFrom, setChangingFrom] = useState<string | null>(null);

  const usedPrompts = useMemo(
    () => new Set(value.map((v) => v.question)),
    [value],
  );

  // Empty slots to render beneath the answered ones (up to `min`), plus an
  // optional "add another" once the minimum is met. Even with min=0 (fully
  // optional, e.g. job insights) an empty list still shows one dashed
  // invitation slot — a bare "add another" link reads like an afterthought.
  const emptySlots = Math.max(
    value.length === 0 && max > 0 ? 1 : 0,
    min - value.length,
  );
  const canAddMore =
    value.length >= Math.max(min, 1) && value.length < max;

  const openLibraryForNew = () => {
    if (value.length >= max) return;
    setEditorPrompt(null);
    setEditorIndex(null);
    setDraft("");
    setSearch("");
    setLibraryOpen(true);
  };

  // From inside the editor ("choose a different prompt"): hide the editor but
  // keep the in-progress draft + index, so it reopens on the new prompt instead
  // of stacking two modals.
  const openLibraryForChange = () => {
    setChangingFrom(editorPrompt);
    setEditorPrompt(null);
    setSearch("");
    setLibraryOpen(true);
  };

  const closeLibrary = () => {
    setLibraryOpen(false);
    if (changingFrom !== null) setEditorPrompt(changingFrom);
    setChangingFrom(null);
  };

  const openEditorForExisting = (index: number) => {
    setEditorPrompt(value[index].question);
    setEditorIndex(index);
    setDraft(value[index].answer);
  };

  const selectPrompt = (prompt: string) => {
    // Keep any in-progress draft/index when swapping the prompt from the editor.
    setEditorPrompt(prompt);
    setChangingFrom(null);
    setLibraryOpen(false);
  };

  const saveEditor = () => {
    if (editorPrompt === null || !draft.trim()) return;
    const item: PromptAnswer = { question: editorPrompt, answer: draft.trim() };
    if (editorIndex === null) {
      onChange([...value, item]);
    } else {
      onChange(value.map((v, i) => (i === editorIndex ? item : v)));
    }
    closeEditor();
  };

  const removeAt = (index: number) => {
    onChange(value.filter((_, i) => i !== index));
  };

  const closeEditor = () => {
    setEditorPrompt(null);
    setEditorIndex(null);
    setDraft("");
  };

  const filteredCategories = useMemo(() => {
    const q = search.trim().toLowerCase();
    return categories
      .map((cat) => ({
        title: cat.title,
        prompts: cat.prompts.filter(
          (p) =>
            // Hide already-used prompts (except the one we're editing).
            (!usedPrompts.has(p) || p === changingFrom) &&
            (!q || p.toLowerCase().includes(q)),
        ),
      }))
      .filter((cat) => cat.prompts.length > 0);
  }, [categories, search, usedPrompts, changingFrom]);

  return (
    <View>
      {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}

      {/* Answered prompts */}
      {value.map((item, index) => (
        <View key={`${item.question}-${index}`} style={styles.filledCard}>
          <View style={styles.filledHeader}>
            <View style={styles.promptBadge}>
              <Text style={styles.promptBadgeText}>{item.question}</Text>
            </View>
            <View style={styles.filledActions}>
              <TouchableOpacity
                onPress={() => openEditorForExisting(index)}
                hitSlop={hitSlopTo44(16, 16)}
                accessibilityRole="button"
                accessibilityLabel="Edit answer"
              >
                <Pencil size={16} color={Colors.muted} />
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => removeAt(index)}
                hitSlop={hitSlopTo44(16, 16)}
                accessibilityRole="button"
                accessibilityLabel="Remove answer"
              >
                <X size={16} color={Colors.muted} />
              </TouchableOpacity>
            </View>
          </View>
          <TouchableOpacity
            activeOpacity={0.7}
            onPress={() => openEditorForExisting(index)}
          >
            <Text style={styles.filledAnswer}>{item.answer}</Text>
          </TouchableOpacity>
        </View>
      ))}

      {/* Empty slots up to the minimum */}
      {Array.from({ length: emptySlots }).map((_, i) => (
        <TouchableOpacity
          key={`empty-${i}`}
          style={styles.emptySlot}
          activeOpacity={0.7}
          onPress={openLibraryForNew}
        >
          <View style={styles.emptyPlus}>
            <Plus size={18} color={Colors.ink} />
          </View>
          <Text style={styles.emptyText}>{emptySlotLabel}</Text>
          <ChevronRight size={18} color={Colors.faint} />
        </TouchableOpacity>
      ))}

      {/* Optional "add another" once the minimum is satisfied */}
      {canAddMore ? (
        <TouchableOpacity
          style={styles.addAnother}
          activeOpacity={0.7}
          onPress={openLibraryForNew}
        >
          <Plus size={16} color={Colors.body} />
          <Text style={styles.addAnotherText}>Add another prompt</Text>
        </TouchableOpacity>
      ) : null}

      {min > 0 && value.length < min ? (
        // Below the requirement — count toward the minimum still needed.
        <Text style={styles.progress}>
          {value.length} of {min} answered
        </Text>
      ) : min > 0 && max > min ? (
        // Requirement met, room left to add more — count toward the max
        // instead. Was always "of {min}", which read as "3 of 2 answered"
        // once you'd answered past the minimum.
        <Text style={styles.progress}>
          {value.length} of {max} answered
        </Text>
      ) : value.length > 0 ? (
        <Text style={styles.progress}>
          {value.length} {value.length === 1 ? "prompt" : "prompts"} answered
        </Text>
      ) : null}

      {/* ── Library sheet ─────────────────────────────────────────────────── */}
      <Modal
        visible={libraryOpen}
        animationType="slide"
        transparent
        onRequestClose={closeLibrary}
        statusBarTranslucent
      >
        <View style={styles.sheet}>
          <SafeAreaView style={styles.sheetSafe}>
            <ScreenContainer variant="form" style={styles.sheetSafe}>
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>Choose a prompt</Text>
              <TouchableOpacity
                onPress={closeLibrary}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                accessibilityRole="button"
                accessibilityLabel="Close"
              >
                <X size={24} color={Colors.ink} />
              </TouchableOpacity>
            </View>

            <View style={styles.searchWrap}>
              <Search size={18} color={Colors.faint} />
              <TextInput
                placeholder="Search prompts…"
                placeholderTextColor={Colors.muted}
                value={search}
                onChangeText={setSearch}
                style={styles.searchInput}
                autoCapitalize="none"
              />
            </View>

            <ScrollView
              contentContainerStyle={styles.sheetScroll}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              {filteredCategories.map((cat) => (
                <View key={cat.title} style={styles.category}>
                  <Text style={styles.categoryTitle}>
                    {cat.title.toUpperCase()}
                  </Text>
                  {cat.prompts.map((prompt) => (
                    <TouchableOpacity
                      key={prompt}
                      style={styles.promptRow}
                      activeOpacity={0.6}
                      onPress={() => selectPrompt(prompt)}
                    >
                      <Text style={styles.promptRowText}>{prompt}</Text>
                      <ChevronRight size={18} color={Colors.faint} />
                    </TouchableOpacity>
                  ))}
                </View>
              ))}
              {filteredCategories.length === 0 ? (
                <Text style={styles.noResults}>No prompts match “{search}”.</Text>
              ) : null}
            </ScrollView>
            </ScreenContainer>
          </SafeAreaView>
        </View>
      </Modal>

      {/* ── Answer editor ─────────────────────────────────────────────────── */}
      <Modal
        visible={editorPrompt !== null}
        animationType="slide"
        onRequestClose={closeEditor}
        statusBarTranslucent
      >
        <SafeAreaView style={styles.editorSafe}>
          <KeyboardAvoidingView
            behavior={Platform.OS === "ios" ? "padding" : undefined}
            style={styles.editorFlex}
          >
            <ScreenContainer variant="form" style={styles.editorFlex}>
            <View style={styles.editorHeader}>
              <TouchableOpacity
                onPress={closeEditor}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                accessibilityRole="button"
                accessibilityLabel="Close"
              >
                <X size={24} color={Colors.ink} />
              </TouchableOpacity>
            </View>

            <ScrollView
              contentContainerStyle={styles.editorScroll}
              keyboardShouldPersistTaps="handled"
            >
              <Animated.View entering={FadeInDown.duration(350)}>
                <View style={styles.editorBadge}>
                  <Text style={styles.editorBadgeText}>{editorPrompt}</Text>
                </View>
                  <TextInput
                    placeholder={
                      (editorPrompt && examples[editorPrompt]) ||
                      "Share your answer…"
                    }
                    placeholderTextColor={Colors.muted}
                    value={draft}
                    onChangeText={setDraft}
                    style={styles.editorInput}
                    multiline
                    autoFocus
                    maxLength={maxAnswerLength}
                    autoCapitalize="sentences"
                  />
                  <View style={styles.editorMetaRow}>
                    <TouchableOpacity
                      onPress={openLibraryForChange}
                      style={styles.changePromptBtn}
                    >
                      <Text style={styles.changePromptText}>
                        Choose a different prompt
                      </Text>
                    </TouchableOpacity>
                    <Text style={styles.charCount}>
                      {draft.length}/{maxAnswerLength}
                    </Text>
                  </View>
                </Animated.View>
              </ScrollView>

              <Animated.View entering={FadeIn} style={styles.editorFooter}>
                <TouchableOpacity
                  style={[
                    styles.saveBtn,
                    !draft.trim() && styles.saveBtnDisabled,
                  ]}
                  disabled={!draft.trim()}
                  onPress={saveEditor}
                  activeOpacity={0.85}
                >
                  <Text style={styles.saveBtnText}>Save answer</Text>
                </TouchableOpacity>
              </Animated.View>
            </ScreenContainer>
          </KeyboardAvoidingView>
        </SafeAreaView>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  subtitle: {
    fontFamily: Fonts.sans,
    fontSize: 16,
    color: Colors.body,
    lineHeight: 24,
    marginBottom: 28,
  },

  // Filled prompt card
  filledCard: {
    backgroundColor: Colors.offWhite,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: 18,
    marginBottom: 14,
  },
  filledHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    marginBottom: 12,
  },
  promptBadge: {
    backgroundColor: Colors.paper,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: Colors.border,
    flexShrink: 1,
  },
  promptBadgeText: {
    fontSize: 11,
    fontFamily: Fonts.sansBold,
    color: Colors.ink,
    letterSpacing: 0.5,
  },
  filledActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 18,
    paddingLeft: 12,
  },
  filledAnswer: { fontSize: 16, color: Colors.ink, lineHeight: 22, fontFamily: Fonts.sansMedium },

  // Empty slot
  emptySlot: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderWidth: 2,
    borderColor: Colors.ink,
    borderStyle: "dashed",
    borderRadius: 16,
    paddingVertical: 20,
    paddingHorizontal: 18,
    marginBottom: 14,
  },
  emptyPlus: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: Colors.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  emptyText: { flex: 1, fontSize: 16, fontFamily: Fonts.sansBold, color: Colors.ink },

  addAnother: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingVertical: 12,
  },
  addAnotherText: { fontSize: 14, fontFamily: Fonts.sansSemiBold, color: Colors.body },

  progress: {
    marginTop: 8,
    fontSize: 14,
    color: Colors.faint,
    fontFamily: Fonts.sansSemiBold,
    textAlign: "center",
  },

  // Library sheet
  sheet: { flex: 1, backgroundColor: Colors.paper },
  sheetSafe: { flex: 1 },
  sheetHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingHorizontal: 24,
    paddingTop: 12,
    paddingBottom: 16,
  },
  sheetTitle: { ...Type.heading, color: Colors.ink },
  searchWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: Colors.surface,
    borderRadius: 12,
    paddingHorizontal: 16,
    height: 48,
    marginHorizontal: 24,
    marginBottom: 8,
  },
  searchInput: {
    flex: 1,
    // Give the input the same fixed height as its row (searchWrap) instead
    // of relying on intrinsic content sizing — without it, centering the
    // text/placeholder within an auto-sized box is unreliable and it ends up
    // sitting low.
    height: 48,
    fontSize: 16,
    color: Colors.ink,
    fontFamily: Fonts.sansMedium,
    paddingVertical: 0,
    ...AndroidInputFix,
  },
  sheetScroll: { paddingHorizontal: 24, paddingTop: 12, paddingBottom: 40 },
  category: { marginBottom: 24 },
  categoryTitle: {
    fontSize: 12,
    fontFamily: Fonts.sansBold,
    color: Colors.muted,
    letterSpacing: 1,
    marginBottom: 8,
  },
  promptRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    paddingVertical: 16,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  promptRowText: {
    fontSize: 15,
    fontFamily: Fonts.sansBold,
    color: Colors.ink,
    letterSpacing: 0.3,
    flex: 1,
  },
  noResults: { fontFamily: Fonts.sans, fontSize: 15, color: Colors.muted, textAlign: "center", marginTop: 24 },

  // Answer editor
  editorSafe: { flex: 1, backgroundColor: Colors.paper },
  editorFlex: { flex: 1 },
  editorHeader: { paddingHorizontal: 24, paddingTop: 12, paddingBottom: 8 },
  editorScroll: { paddingHorizontal: 28, paddingTop: 12 },
  editorBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    alignSelf: "flex-start",
    backgroundColor: Colors.paper,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.border,
    marginBottom: 20,
  },
  editorBadgeText: {
    fontSize: 13,
    fontFamily: Fonts.sansBold,
    color: Colors.ink,
    letterSpacing: 0.5,
  },
  editorInput: {
    fontSize: 22,
    color: Colors.ink,
    fontFamily: Fonts.sansMedium,
    lineHeight: 30,
    minHeight: 140,
    textAlignVertical: "top",
  },
  editorMetaRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginTop: 16,
  },
  changePromptBtn: { paddingVertical: 4 },
  changePromptText: {
    fontSize: 14,
    fontFamily: Fonts.sansSemiBold,
    color: Colors.body,
    textDecorationLine: "underline",
  },
  charCount: { fontSize: 13, color: Colors.faint, fontFamily: Fonts.sansMedium },
  editorFooter: { paddingHorizontal: 28, paddingBottom: 16, paddingTop: 8 },
  // Matches the pill shape (radius = height/2) every other CTA in the
  // sign-up flow uses — this one was squared off (radius 16) before.
  saveBtn: {
    backgroundColor: Colors.ink,
    height: 56,
    borderRadius: 28,
    alignItems: "center",
    justifyContent: "center",
  },
  saveBtnDisabled: { opacity: 0.3 },
  saveBtnText: { color: Colors.paper, fontSize: 16, fontFamily: Fonts.sansBold },
});
