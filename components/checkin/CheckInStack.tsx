// CheckInStack — the shared card-per-referral session engine both check-in
// sheets render inside CheckInSheetShell. One referral per card, an
// IG-Stories segmented progress bar, the tappable StageTrack as the single
// input, a collapsed optional note, Skip on every card, and a recap frame
// as the session's only exit (the sheet stays deliberately non-dismissible
// — its entry points are all user-initiated, so the lock means "finish the
// pass you started", and Skip keeps it from ever being a hostage
// situation).
//
// Two submit modes, chosen by which callback the role sheet provides:
//  - immediate (applicant): onSubmitCard fires per card; a rejection keeps
//    the card open so nothing is silently lost.
//  - accumulate (sponsor): results collect across cards and onFinalize
//    fires once from the recap (maps onto the batch endpoint).

import { ChevronRight, List, X } from "@/components/ui/icons";
import * as Haptics from "expo-haptics";
import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import Animated, { FadeIn, SlideInRight } from "react-native-reanimated";
import { ConfirmPop } from "@/components/cinema/ConfirmPop";
import { CharCounter } from "../ui/CharCounter";
import { CompanyLogo } from "../ui/CompanyLogo";
import { hitSlopTo44 } from "@/lib/responsive";
import {
  nextPendingIndex,
  summarize,
  type CardResult,
  type SessionResults,
} from "./checkInSession";
import { StageTrack } from "./StageTrack";
import { DoorMark, doorForStage } from "@/components/brand/DoorMark";
import { Colors, Fonts, Type } from "@/constants/theme";

const NOTE_MAX = 500;

export interface StackCardItem {
  id: string;
  /** Big line: company (applicant sheet) / candidate name (sponsor sheet). */
  heading: string;
  /** Role title. */
  subheading: string;
  /** "via Jordan · referred 12 days ago" style context line. */
  meta: string;
  /** Shows the quiet "needs update" tag on the card. */
  stale?: boolean;
  /** Where it stands now, as an index into `stages`. Bulk re-sends this. */
  currentStageIndex?: number;
  /** Avatar/logo image; falls back to initials from `heading`. */
  imageUrl?: string | null;
}

export interface StackSelection {
  stageIndex: number;
  terminal: boolean;
  note: string;
}

interface CheckInStackProps {
  items: StackCardItem[];
  /** Pipeline stages (terminal excluded). */
  stages: readonly string[];
  terminalLabel: string;
  noteEnabled?: boolean;
  notePlaceholder?: string;
  /**
   * How far down the SCREEN this stack's sheet starts (injected by
   * CheckInSheetShell via cloneElement — see its `sheetTopOffset`). The
   * card frame's KeyboardAvoidingView needs this as its
   * `keyboardVerticalOffset`: RN measures a KAV's frame relative to its
   * OWN PARENT, not the screen, so without this the keyboard-overlap math
   * compares an absolute keyboard Y against a small parent-relative frame
   * Y and under-pads — the Send/Skip footer can end up under the keyboard.
   * Defaults to 0 (top-of-screen), matching a KAV that isn't inside a
   * partway-down sheet.
   */
  sheetTopOffset?: number;
  /** Immediate mode: submit this card now; throw to keep the card open. */
  onSubmitCard?: (item: StackCardItem, selection: StackSelection) => Promise<void>;
  /** Accumulate mode: submit everything from the recap. */
  onFinalize?: (
    updates: { id: string; stageIndex: number; terminal: boolean }[],
  ) => Promise<void>;
  /** Recap primary-button label in accumulate mode, given the update count. */
  finalizeLabel?: (count: number) => string;
  /** Recap subtitle line. */
  recapSubtitle: (updated: number) => string;
  /**
   * One-tap bulk answer for every still-pending card, offered from the
   * overview (e.g. applicant: "Mark N remaining as still waiting"). In
   * immediate mode each pending card is submitted sequentially; in
   * accumulate mode the answers are just recorded. Each card keeps its own
   * `currentStageIndex` ("no change"); `stageIndex` is only for a card
   * without one.
   */
  bulkAction?: { label: (pending: number) => string; stageIndex: number };
  /** Session finished and (if accumulate) finalized — dismiss the sheet. */
  onDone: () => void;
  /** Accumulate mode: answers from a pass that was interrupted before they
   * were sent. It carries on from the first card without one. */
  draft?: SessionResults;
  /** Every change to the answers, so an interrupted pass can be resumed. */
  onDraftChange?: (results: SessionResults) => void;
}

export function CheckInStack({
  items,
  stages,
  terminalLabel,
  noteEnabled = false,
  notePlaceholder,
  onSubmitCard,
  onFinalize,
  finalizeLabel,
  recapSubtitle,
  bulkAction,
  sheetTopOffset = 0,
  onDone,
  draft,
  onDraftChange,
}: CheckInStackProps) {
  const ids = useMemo(() => items.map((i) => i.id), [items]);

  // Only answers for cards still in this pass, and only once: later changes
  // come back out through onDraftChange.
  const [resumed] = useState<SessionResults>(() =>
    Object.fromEntries(
      Object.entries(draft ?? {}).filter(
        ([id, r]) => r?.kind === "updated" && ids.includes(id),
      ),
    ),
  );
  const firstOpen = ids.findIndex((id) => !resumed[id]);
  const [index, setIndex] = useState(Math.max(0, firstOpen));
  const [results, setResults] = useState<SessionResults>(resumed);
  // Never opens on the recap: with everything answered it starts at the first
  // card, that answer already picked, so they can see and change it.
  const [showRecap, setShowRecap] = useState(false);
  const onDraftChangeRef = useRef(onDraftChange);
  useEffect(() => {
    onDraftChangeRef.current = onDraftChange;
  }, [onDraftChange]);
  useEffect(() => {
    onDraftChangeRef.current?.(results);
  }, [results]);
  const [showOverview, setShowOverview] = useState(false);
  const [bulkRunning, setBulkRunning] = useState(false);

  // Per-card transient state.
  const [stageIndex, setStageIndex] = useState<number | null>(null);
  const [terminal, setTerminal] = useState(false);
  const [note, setNote] = useState("");
  const [noteOpen, setNoteOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [finalizing, setFinalizing] = useState(false);
  // Synchronous re-entrancy guards. `submitting`/`finalizing` (state) only
  // disable their buttons on the NEXT render — two invocations in the same
  // tick (a fast double-tap, or an assistive-tech double-activate) would
  // both read the pre-update `false` and both fire a real backend write. A
  // ref is checked and set before anything else runs, closing that window.
  const submittingRef = useRef(false);
  const finalizingRef = useRef(false);

  const current = items[index] ?? null;

  // Reset per-card state when the card changes. By card, not position: a
  // choice must never carry over to someone else. An answer waiting for the
  // recap comes back picked.
  const cardId = current?.id;
  const accumulates = !!onFinalize;
  const resultsRef = useRef(results);
  useEffect(() => {
    resultsRef.current = results;
  }, [results]);
  useEffect(() => {
    const given = cardId && accumulates ? resultsRef.current[cardId] : undefined;
    const kept = given?.kind === "updated" ? given : null;
    setStageIndex(kept && !kept.terminal ? kept.stageIndex : null);
    setTerminal(!!kept?.terminal);
    setNote("");
    setNoteOpen(false);
  }, [cardId, accumulates]);

  const summary = summarize(ids, results);
  const hasSelection = terminal || stageIndex !== null;
  const stageDoor = doorForStage(stageIndex, stages.length);

  const advance = (nextResults: SessionResults) => {
    const next = nextPendingIndex(ids, nextResults, index);
    if (next === null) {
      setShowRecap(true);
    } else {
      setIndex(next);
    }
  };

  const handleSkip = () => {
    if (submitting || !current) return;
    // Skip never downgrades: a card the user already UPDATED this session
    // (then jumped back to via the overview) keeps its update — skipping
    // there means "leave it as answered", not "unanswer it".
    const existing = results[current.id];
    const nextResults: SessionResults = {
      ...results,
      [current.id]:
        existing?.kind === "updated" ? existing : { kind: "skipped" },
    };
    setResults(nextResults);
    advance(nextResults);
  };

  const handleBulk = async () => {
    if (!bulkAction || bulkRunning || submitting) return;
    const pendingItems = items.filter((i) => !results[i.id]);
    if (pendingItems.length === 0) return;

    setBulkRunning(true);
    const nextResults: SessionResults = { ...results };
    try {
      for (const item of pendingItems) {
        const stageIndex = item.currentStageIndex ?? bulkAction.stageIndex;
        if (onSubmitCard) {
          // Immediate mode: real submits, sequentially; the first failure
          // stops the run — everything already sent stays recorded.
          await onSubmitCard(item, {
            stageIndex,
            terminal: false,
            note: "",
          });
        }
        nextResults[item.id] = { kind: "updated", stageIndex, terminal: false };
      }
      Haptics.notificationAsync(
        Haptics.NotificationFeedbackType.Success,
      ).catch(() => {});
      setResults(nextResults);
      setShowOverview(false);
      setShowRecap(true);
    } catch {
      // Parent toasted; keep what succeeded and stay in the overview.
      setResults(nextResults);
    } finally {
      setBulkRunning(false);
    }
  };

  const handleSend = async () => {
    if (!current || !hasSelection || submitting) return;
    // The terminal stage ends this referral's pipeline tracking — unlike
    // every other stage (which can be freely revised on a later pass), so
    // it gets one distinct confirmation instead of firing on the same tap
    // as a routine "still in Recruiter Screen" update. Only in immediate
    // mode, though (onSubmitCard present) — accumulate mode (sponsor)
    // doesn't actually submit anything at this tap, just records the
    // answer for the recap, which is itself already a review-then-confirm
    // step before the real API call. Without this gate, marking 8
    // candidates "No Longer Active" in one pass fired 8 confirmation
    // dialogs before a single request had even been made.
    if (terminal && onSubmitCard) {
      Alert.alert(
        `Mark as "${terminalLabel}"?`,
        "This ends pipeline tracking for this referral. You can still check in on it again later if that changes.",
        [
          { text: "Cancel", style: "cancel" },
          {
            text: "Confirm",
            style: "destructive",
            onPress: () => {
              void submitCurrent();
            },
          },
        ],
      );
      return;
    }
    await submitCurrent();
  };

  const submitCurrent = async () => {
    if (!current || !hasSelection || submitting || submittingRef.current) return;
    submittingRef.current = true;
    const selection: StackSelection = {
      stageIndex: terminal ? -1 : (stageIndex as number),
      terminal,
      note: note.trim(),
    };
    const result: CardResult = {
      kind: "updated",
      stageIndex: selection.stageIndex,
      terminal,
    };

    if (onSubmitCard) {
      try {
        setSubmitting(true);
        await onSubmitCard(current, selection);
      } catch {
        // The role sheet surfaced the error (toast); keep the card open so
        // the answer isn't lost.
        setSubmitting(false);
        submittingRef.current = false;
        return;
      }
      setSubmitting(false);
      submittingRef.current = false;
    } else {
      submittingRef.current = false;
    }

    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(
      () => {},
    );
    const nextResults: SessionResults = { ...results, [current.id]: result };
    setResults(nextResults);
    advance(nextResults);
  };

  const handleFinalize = async () => {
    if (finalizingRef.current) return;
    if (!onFinalize) {
      onDone();
      return;
    }
    const updates = ids
      .map((id) => {
        const r = results[id];
        if (r?.kind !== "updated") return null;
        return { id, stageIndex: r.stageIndex, terminal: r.terminal };
      })
      .filter((u): u is NonNullable<typeof u> => u !== null);

    if (updates.length === 0) {
      onDone();
      return;
    }

    finalizingRef.current = true;
    try {
      setFinalizing(true);
      await onFinalize(updates);
      onDone();
    } catch {
      // Role sheet surfaced the error — stay on the recap so nothing is lost.
    } finally {
      setFinalizing(false);
      finalizingRef.current = false;
    }
  };

  // ── Recap frame ──────────────────────────────────────────────────────────
  if (showRecap) {
    const unsent = !!onFinalize && summary.updated > 0;
    const primaryLabel =
      unsent
        ? (finalizeLabel?.(summary.updated) ??
          `Send ${summary.updated} update${summary.updated === 1 ? "" : "s"}`)
        : "Done";
    return (
      <Animated.View entering={FadeIn.duration(280)} style={styles.recap}>
        {/* A long pass scrolls; the button under it is the only way out of
            this sheet, so it never leaves the screen. */}
        <ScrollView
          style={styles.recapScroll}
          contentContainerStyle={styles.recapScrollContent}
          showsVerticalScrollIndicator={false}
        >
        {/* Silent — the submit interaction already landed the success
            haptic; doubling it here would buzz twice for one action. No
            check mark while the answers are still waiting to be sent. */}
        {!unsent && <ConfirmPop size={64} haptic={null} />}
        <Text style={styles.recapTitle}>
          {unsent
            ? "Ready to send"
            : summary.updated > 0
              ? "All caught up"
              : "Nothing updated"}
        </Text>
        <Text style={styles.recapSubtitle}>
          {summary.updated > 0
            ? recapSubtitle(summary.updated)
            : "You skipped everything this pass. We'll nudge you again later."}
        </Text>

        <View style={styles.recapList}>
          {items.map((item) => {
            const r = results[item.id];
            return (
              <View key={item.id} style={styles.recapRow}>
                <Text style={styles.recapRowText} numberOfLines={1}>
                  {item.heading}
                </Text>
                {r?.kind === "updated" ? (
                  <View style={styles.recapRowBadge}>
                    {!r.terminal && (
                      <DoorMark
                        size={9}
                        color={Colors.paper}
                        mode="level"
                        level={doorForStage(r.stageIndex, stages.length) ?? 0}
                      />
                    )}
                    <Text style={styles.recapRowBadgeText}>
                      {r.terminal ? terminalLabel : stages[r.stageIndex]}
                    </Text>
                  </View>
                ) : (
                  <Text style={styles.recapRowSkipped}>Skipped</Text>
                )}
              </View>
            );
          })}
        </View>
        </ScrollView>

        <TouchableOpacity
          accessibilityRole="button"
          accessibilityState={{ disabled: finalizing, busy: finalizing }}
          style={[styles.primaryBtn, finalizing && styles.primaryBtnDisabled]}
          onPress={handleFinalize}
          disabled={finalizing}
          activeOpacity={0.85}
        >
          {finalizing ? (
            <ActivityIndicator color={Colors.paper} />
          ) : (
            <Text style={styles.primaryBtnText}>{primaryLabel}</Text>
          )}
        </TouchableOpacity>
        {/* Sending can keep failing (no connection); the answers are kept. */}
        {unsent && (
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityHint="Closes this and keeps your answers for next time"
            style={styles.laterBtn}
            onPress={onDone}
            disabled={finalizing}
            activeOpacity={0.7}
          >
            <Text style={styles.laterBtnText}>Not now</Text>
          </TouchableOpacity>
        )}
      </Animated.View>
    );
  }

  // ── Overview frame — the scale view: jump anywhere, or bulk-answer ──────
  if (showOverview) {
    const pendingCount = items.filter((i) => !results[i.id]).length;
    return (
      <Animated.View entering={FadeIn.duration(180)} style={styles.flex}>
        <View style={styles.overviewHeader}>
          <Text style={styles.overviewTitle}>This pass</Text>
          <TouchableOpacity
            onPress={() => {
              // Leaving the overview while the bulk-answer loop is still
              // running lands the user on whatever card `index` currently
              // is — unchanged by bulk itself, but handleBulk's own
              // completion (setShowRecap(true)) still fires moments later
              // and yanks them away from it regardless. Block leaving until
              // it's done, same as entering is already blocked while a
              // per-card submit is in flight.
              if (bulkRunning) return;
              setShowOverview(false);
            }}
            disabled={bulkRunning}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            accessibilityRole="button"
            accessibilityLabel="Back to cards"
          >
            <X
              color={bulkRunning ? Colors.faint : Colors.ink}
              size={20}
              strokeWidth={2.2}
            />
          </TouchableOpacity>
        </View>

        <ScrollView
          style={styles.flex}
          showsVerticalScrollIndicator={false}
          contentContainerStyle={styles.overviewList}
        >
          {items.map((item, i) => {
            const r = results[item.id];
            return (
              <TouchableOpacity
                key={item.id}
                style={styles.overviewRow}
                accessibilityRole="button"
                onPress={() => {
                  // Defense in depth: the "See all referrals" entry point is
                  // already blocked while a submit is in-flight, so this
                  // shouldn't be reachable mid-submit — but never let a jump
                  // land while one is, regardless of how overview was opened.
                  // bulkRunning too: handleBulk's sequential real submits
                  // (immediate mode) run under this separate flag, not
                  // `submitting` — a jump mid-bulk changes `index` while the
                  // loop's own completion still fires setShowRecap(true)
                  // moments later, yanking the user off whatever card they
                  // just manually navigated to. Same race, different flag.
                  if (submitting || bulkRunning) return;
                  setIndex(i);
                  setShowOverview(false);
                }}
                activeOpacity={0.7}
              >
                <View style={styles.overviewRowText}>
                  <Text style={styles.overviewRowHeading} numberOfLines={1}>
                    {item.heading}
                  </Text>
                  <Text style={styles.overviewRowSub} numberOfLines={1}>
                    {item.subheading}
                  </Text>
                </View>
                {r?.kind === "updated" ? (
                  <View style={styles.recapRowBadge}>
                    {!r.terminal && (
                      <DoorMark
                        size={9}
                        color={Colors.paper}
                        mode="level"
                        level={doorForStage(r.stageIndex, stages.length) ?? 0}
                      />
                    )}
                    <Text style={styles.recapRowBadgeText}>
                      {r.terminal ? terminalLabel : stages[r.stageIndex]}
                    </Text>
                  </View>
                ) : r?.kind === "skipped" ? (
                  <Text style={styles.recapRowSkipped}>Skipped</Text>
                ) : (
                  <Text style={styles.overviewPending}>
                    {item.stale ? "Needs update" : "Pending"}
                  </Text>
                )}
              </TouchableOpacity>
            );
          })}
        </ScrollView>

        {bulkAction && pendingCount > 0 && (
          <TouchableOpacity
            style={[styles.bulkBtn, bulkRunning && styles.primaryBtnDisabled]}
            onPress={handleBulk}
            accessibilityRole="button"
            disabled={bulkRunning}
            activeOpacity={0.85}
          >
            {bulkRunning ? (
              <ActivityIndicator color={Colors.paper} />
            ) : (
              <Text style={styles.primaryBtnText}>
                {bulkAction.label(pendingCount)}
              </Text>
            )}
          </TouchableOpacity>
        )}
      </Animated.View>
    );
  }

  if (!current) return null;

  // ── Card frame ───────────────────────────────────────────────────────────
  const position = Math.min(summary.updated + summary.skipped + 1, items.length);

  return (
    <KeyboardAvoidingView
      style={styles.flex}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      keyboardVerticalOffset={sheetTopOffset}
    >
      {/* Stories-style segmented progress — one segment per referral. */}
      {items.length > 1 && (
        <View style={styles.progressRow}>
          {ids.map((id, i) => {
            const handled = !!results[id];
            const isCurrent = i === index;
            return (
              <View
                key={id}
                style={[
                  styles.progressSegment,
                  handled && styles.progressSegmentDone,
                  isCurrent && styles.progressSegmentCurrent,
                ]}
              />
            );
          })}
        </View>
      )}

      <ScrollView
        style={styles.flex}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={styles.cardScroll}
      >
        <Animated.View
          key={current.id}
          entering={
            items.length > 1
              ? SlideInRight.duration(240)
              : FadeIn.duration(200)
          }
        >
          {items.length > 1 && (
            <View style={styles.positionRow}>
              <Text style={styles.positionText}>
                {position} of {items.length}
              </Text>
              <TouchableOpacity
                onPress={() => {
                  // Entering the overview lets the user jump to a different
                  // card by index. If a submit for THIS card is still
                  // in-flight, that jump would let the submit's own
                  // completion (advance(), keyed to the index captured when
                  // it started) yank the user back off whatever card they
                  // manually navigated to — silently discarding the
                  // in-progress selection there. Blocking entry while
                  // submitting closes that race at its only entry point.
                  // bulkRunning shouldn't be reachable from here (the bulk
                  // button only exists inside the overview itself), but
                  // guarded for the same reason as the overview's own X and
                  // row taps: never assume a flag can't be true just
                  // because today's code paths don't reach it that way.
                  if (submitting || bulkRunning) return;
                  setShowOverview(true);
                }}
                disabled={submitting || bulkRunning}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                accessibilityRole="button"
                accessibilityLabel="See all referrals"
              >
                <List
                  color={submitting || bulkRunning ? Colors.faint : Colors.muted}
                  size={18}
                  strokeWidth={2.2}
                />
              </TouchableOpacity>
            </View>
          )}

          {/* Identity block */}
          <View style={styles.identity}>
            <View>
              <CompanyLogo
                logoUrl={current.imageUrl ?? undefined}
                name={current.heading}
                size={56}
                borderRadius={18}
                initialFontSize={22}
              />
              {/* The door opens a little with each stage, fully at Hired;
                  no door for the exit (docs/BRAND_MOMENTS.md). */}
              {!terminal && stageDoor !== null && (
                <View style={styles.stageDoor} pointerEvents="none">
                  <DoorMark size={11} color={Colors.ink} mode="level" level={stageDoor} />
                </View>
              )}
            </View>
            <Text style={styles.heading} numberOfLines={1}>
              {current.heading}
            </Text>
            <Text style={styles.subheading} numberOfLines={1}>
              {current.subheading}
            </Text>
            <Text style={styles.metaText} numberOfLines={1}>
              {current.meta}
            </Text>
            {current.stale && (
              <View style={styles.stalePill}>
                <Text style={styles.stalePillText}>Needs an update</Text>
              </View>
            )}
          </View>

          <Text style={styles.promptText}>
            {current.currentStageIndex
              ? `Last update: ${stages[current.currentStageIndex]}. Where are things now?`
              : "Where are things now?"}
          </Text>

          <StageTrack
            stages={stages}
            selectedIndex={stageIndex}
            terminalSelected={terminal}
            terminalLabel={terminalLabel}
            onSelectStage={(i) => {
              setStageIndex(i);
              setTerminal(false);
            }}
            onSelectTerminal={() => {
              setTerminal(true);
              setStageIndex(null);
            }}
          />

          {/* Collapsed optional note. */}
          {noteEnabled &&
            (noteOpen ? (
              <View style={styles.noteWrap}>
                <TextInput
                  style={styles.noteInput}
                  placeholder={notePlaceholder ?? "Add a note (optional)"}
                  placeholderTextColor={Colors.muted}
                  accessibilityLabel="Note, optional"
                  multiline
                  value={note}
                  onChangeText={setNote}
                  maxLength={NOTE_MAX}
                  autoCapitalize="sentences"
                  textAlignVertical="top"
                  autoFocus
                />
                <CharCounter count={note.length} max={NOTE_MAX} />
              </View>
            ) : (
              <TouchableOpacity
                style={styles.noteToggle}
                onPress={() => setNoteOpen(true)}
                accessibilityRole="button"
                activeOpacity={0.7}
                hitSlop={hitSlopTo44(80, 30)}
              >
                <Text style={styles.noteToggleText}>+ Add a note</Text>
              </TouchableOpacity>
            ))}
        </Animated.View>
      </ScrollView>

      {/* Footer — Skip is always available so one confusing referral can't
          dam the whole session; it comes back around via the nudge cadence. */}
      <View style={styles.footer}>
        <TouchableOpacity
          style={styles.skipBtn}
          onPress={handleSkip}
          accessibilityRole="button"
          disabled={submitting}
          activeOpacity={0.7}
        >
          <Text style={styles.skipBtnText}>Skip</Text>
        </TouchableOpacity>
        <TouchableOpacity
          style={[
            styles.sendBtn,
            (!hasSelection || submitting) && styles.sendBtnDisabled,
          ]}
          onPress={handleSend}
          accessibilityRole="button"
          accessibilityState={{ disabled: !hasSelection || submitting, busy: submitting }}
          disabled={!hasSelection || submitting}
          activeOpacity={0.85}
        >
          {submitting ? (
            <ActivityIndicator color={Colors.paper} />
          ) : (
            <>
              <Text
                style={[
                  styles.sendBtnText,
                  !hasSelection && styles.sendBtnTextDisabled,
                ]}
              >
                {onSubmitCard ? "Send update" : "Save answer"}
              </Text>
              {hasSelection && (
                <ChevronRight color={Colors.paper} size={17} strokeWidth={2.5} />
              )}
            </>
          )}
        </TouchableOpacity>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },

  // Stories-style progress
  progressRow: {
    flexDirection: "row",
    gap: 4,
    marginBottom: 18,
  },
  progressSegment: {
    flex: 1,
    height: 3,
    borderRadius: 2,
    backgroundColor: Colors.border,
  },
  progressSegmentDone: {
    backgroundColor: Colors.ink,
  },
  progressSegmentCurrent: {
    backgroundColor: Colors.faint,
  },

  cardScroll: {
    paddingBottom: 16,
  },
  positionRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 14,
  },
  positionText: {
    fontSize: 12,
    fontFamily: Fonts.sansBold,
    color: Colors.muted,
    letterSpacing: 0.8,
    textTransform: "uppercase",
  },

  // Overview (scale view)
  overviewHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: 14,
  },
  overviewTitle: {
    fontFamily: Type.heading.fontFamily,
    fontSize: 18,
    color: Colors.ink,
  },
  overviewList: {
    gap: 8,
    paddingBottom: 12,
  },
  overviewRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    backgroundColor: Colors.offWhite,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  overviewRowText: {
    flex: 1,
    gap: 2,
  },
  overviewRowHeading: {
    fontSize: 14,
    fontFamily: Fonts.sansBold,
    color: Colors.ink,
  },
  overviewRowSub: {
    fontSize: 12,
    color: Colors.muted,
    fontFamily: Fonts.sansMedium,
  },
  overviewPending: {
    fontSize: 12,
    fontFamily: Fonts.sansBold,
    color: Colors.body,
  },
  bulkBtn: {
    backgroundColor: Colors.ink,
    minHeight: 54,
    borderRadius: 27,
    justifyContent: "center",
    alignItems: "center",
    marginTop: 10,
  },

  identity: {
    alignItems: "center",
    gap: 4,
    marginBottom: 22,
  },
  // The referral's name/company — headline-tier, same rule as elsewhere.
  heading: {
    ...Type.heading,
    marginTop: 10,
    color: Colors.ink,
  },
  subheading: {
    fontSize: 15,
    fontFamily: Fonts.sansSemiBold,
    color: Colors.body,
  },
  metaText: {
    fontSize: 13,
    color: Colors.muted,
    fontFamily: Fonts.sansMedium,
  },
  stalePill: {
    marginTop: 8,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 10,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  stalePillText: {
    fontSize: 12,
    fontFamily: Fonts.sansSemiBold,
    color: Colors.body,
  },

  promptText: {
    fontSize: 12,
    fontFamily: Fonts.sansBold,
    color: Colors.muted,
    letterSpacing: 0.8,
    textTransform: "uppercase",
    marginBottom: 16,
  },

  noteToggle: {
    alignSelf: "center",
    marginTop: 18,
    paddingVertical: 6,
    paddingHorizontal: 12,
  },
  noteToggleText: {
    fontSize: 13,
    fontFamily: Fonts.sansSemiBold,
    color: Colors.muted,
  },
  noteWrap: {
    marginTop: 16,
  },
  noteInput: {
    minHeight: 84,
    backgroundColor: Colors.offWhite,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: 14,
    fontFamily: Fonts.sans,
    fontSize: 14,
    color: Colors.ink,
    lineHeight: 20,
  },

  footer: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: Colors.surface,
  },
  skipBtn: {
    paddingVertical: 16,
    paddingHorizontal: 18,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  skipBtnText: {
    fontSize: 14,
    fontFamily: Fonts.sansBold,
    color: Colors.body,
  },
  sendBtn: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    backgroundColor: Colors.ink,
    minHeight: 54,
    borderRadius: 27,
  },
  sendBtnDisabled: {
    backgroundColor: Colors.border,
  },
  sendBtnText: {
    color: Colors.paper,
    fontSize: 15,
    fontFamily: Fonts.sansBold,
  },
  sendBtnTextDisabled: {
    color: Colors.faint,
  },

  // Recap
  recap: {
    flex: 1,
  },
  recapScroll: { flexGrow: 0, flexShrink: 1 },
  recapScrollContent: { alignItems: "center", paddingTop: 28 },
  recapTitle: {
    ...Type.heading,
    fontSize: 24,
    color: Colors.ink,
    marginBottom: 6,
  },
  recapSubtitle: {
    fontFamily: Fonts.sans,
    fontSize: 14,
    color: Colors.body,
    textAlign: "center",
    lineHeight: 20,
    marginBottom: 22,
    paddingHorizontal: 12,
  },
  recapList: {
    alignSelf: "stretch",
    gap: 8,
    marginBottom: 24,
  },
  stageDoor: {
    position: "absolute",
    right: -8,
    bottom: -8,
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: Colors.paper,
    borderWidth: 1,
    borderColor: Colors.border,
    alignItems: "center",
    justifyContent: "center",
  },
  recapRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    backgroundColor: Colors.offWhite,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  recapRowText: {
    flex: 1,
    fontSize: 14,
    fontFamily: Fonts.sansBold,
    color: Colors.ink,
  },
  recapRowBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    backgroundColor: Colors.ink,
    borderRadius: 999,
    paddingHorizontal: 9,
    paddingVertical: 5,
  },
  recapRowBadgeText: {
    color: Colors.paper,
    fontSize: 12,
    fontFamily: Fonts.sansBold,
  },
  recapRowSkipped: {
    fontSize: 12,
    fontFamily: Fonts.sansSemiBold,
    color: Colors.faint,
  },
  primaryBtn: {
    alignSelf: "stretch",
    backgroundColor: Colors.ink,
    minHeight: 54,
    borderRadius: 27,
    justifyContent: "center",
    alignItems: "center",
  },
  primaryBtnDisabled: {
    opacity: 0.6,
  },
  laterBtn: { minHeight: 44, alignSelf: "stretch", alignItems: "center", justifyContent: "center" },
  laterBtnText: { color: Colors.muted, fontSize: 14, fontFamily: Fonts.sansSemiBold },
  primaryBtnText: {
    color: Colors.paper,
    fontSize: 15,
    fontFamily: Fonts.sansBold,
  },
});
