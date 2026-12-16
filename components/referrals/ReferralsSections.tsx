import { ChevronRight } from "@/components/ui/icons";
import { EmptyDoor } from "@/components/brand/DoorPieces";
import { useDoorArrival } from "@/components/brand/useDoorArrival";
import * as Haptics from "expo-haptics";
import React, { useEffect, useRef, useState } from "react";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";
import Animated, { FadeIn, FadeInDown, LinearTransition } from "react-native-reanimated";
import { Colors, Fonts, Glass } from "@/constants/theme";
import { createSeenOnce } from "@/lib/seenOnce";
import { hitSlopTo44 } from "@/lib/responsive";
import { Avatar } from "../ui/Avatar";
import { PressableScale } from "../ui/PressableScale";
import { ShimmerBlock, useShimmer } from "../ui/Shimmer";
import { CompanyLogo } from "../ui/CompanyLogo";
import { formatInboxTime } from "../messages/InboxList";
import { QuietAction } from "../matches/JobSheetKit";
import { UpNextCard } from "./UpNextCard";
import {
  groupRows,
  visibleRowKeys,
  type ReferralRole,
  type ReferralRow,
} from "./referralRows";
import {
  orderQueue,
  type CheckInChip,
  type UpNextAction,
  type UpNextExtras,
} from "./upNext";

/** How many "Waiting to hear back" rows show before "Show all". */
const WAITING_PREVIEW = 3;

// Rows that have already made their entrance this session. The tab unmounts
// on blur, so without this every visit replayed the cascade over cached
// rows and the list looked like it was reloading (lib/seenOnce.ts).
const entered = createSeenOnce();

// "Not now" lasts the session, across tab switches (the tab unmounts on
// blur), and resets on the next launch: snoozing is "later", not "never".
let snoozedThisSession: string[] = [];
/** Test hook: forget this session's snoozes. */
export function resetReferralsSnoozes() {
  snoozedThisSession = [];
}
function rememberSnoozes(keys: string[]) {
  snoozedThisSession = keys;
}

/** The soft card the sections sit in (no rules on its outer edges). */
const GROUP_FILL = Glass.group;

interface ReferralsSectionsProps {
  role: ReferralRole;
  rows: ReferralRow[];
  /** True only on a cold load with nothing cached to show yet. */
  loading: boolean;
  /** Something failed to load — rendered as a quiet line, never a wall. */
  partialError: boolean;
  /** iPad split view: the thread open on the right gets a highlight. */
  selectedConversationId?: string | null;
  onPressRow: (row: ReferralRow) => void;
  /** Long-press a referral row for its details sheet. */
  onOpenDetails?: (row: ReferralRow) => void;
  /** The Up next card's finishing actions. */
  onUpNextAction?: (row: ReferralRow, action: UpNextAction) => void;
  /** The Up next card's one-tap status answers. Reject to keep the card. */
  onQuickCheckIn?: (row: ReferralRow, chip: CheckInChip) => Promise<void>;
  /** Extra facts for the card (e.g. the sponsor role's skills). */
  upNextExtras?: (row: ReferralRow) => UpNextExtras | undefined;
  /** Row key whose primary action is in flight (spinner on the card). */
  busyKey?: string | null;
  hasMore: boolean;
  loadingMore: boolean;
  onLoadMore: () => void;
  onEmptyAction: () => void;
  /** Scrolls the page back to the top — called when a row in "Also your
   * move" is tapped, so the swap into Up next happens where it's seen. */
  onScrollToTop?: () => void;
}

/**
 * The Referrals tab: a queue, not a ledger (2026-12 redesign).
 *
 *   Momentum   three numbers: where things stand at a glance
 *   Up next    ONE card — who, what's going on, and the action that
 *              finishes it (UpNextCard / upNext.ts)
 *   Your move  the rest of the queue; tap one to bring it to the front
 *   In motion  matched or referred and moving, nothing to do
 *   Waiting    applicant interest nobody has answered yet
 *   Closed     behind a "Show N closed" link
 *
 * Sections sit in soft grey cards with hairlines only BETWEEN rows, so
 * there's never a rule stacked on a rule. Each row has one status line in
 * plain words (row.what) instead of reason + preview + stage bar.
 */
export function ReferralsSections({
  role,
  rows,
  loading,
  partialError,
  selectedConversationId,
  onPressRow,
  onOpenDetails,
  onUpNextAction,
  onQuickCheckIn,
  upNextExtras,
  busyKey,
  hasMore,
  loadingMore,
  onLoadMore,
  onEmptyAction,
  onScrollToTop,
}: ReferralsSectionsProps) {
  const [closedOpen, setClosedOpen] = useState(false);
  const [waitingOpen, setWaitingOpen] = useState(false);
  const [snoozed, setSnoozed] = useState<string[]>(snoozedThisSession);
  const [pinnedKey, setPinnedKey] = useState<string | null>(null);
  // The swap waits for the scroll to the top, so it lands in view.
  const swapTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (swapTimer.current) clearTimeout(swapTimer.current);
  }, []);

  const groups = groupRows(rows);
  const queue = orderQueue(groups.action, snoozed, pinnedKey);
  const front = queue[0];
  const rest = queue.slice(1);
  const waitingShown = waitingOpen
    ? groups.waiting
    : groups.waiting.slice(0, WAITING_PREVIEW);
  const shownKeys = visibleRowKeys(groups, waitingShown, closedOpen);
  // After every commit: whatever is on screen now has made its entrance.
  useEffect(() => {
    entered.markSeen(shownKeys);
  });
  // First referral after an empty screen: the sealed door opens first.
  // While the cold load is still in flight nothing counts as shown yet, so
  // rows built from part of the data can't trigger the door either.
  const arriving = useDoorArrival(
    loading ? "other" : rows.length > 0 ? "content" : partialError ? "other" : "empty",
  );

  if (arriving) {
    return (
      <EmptyState role={role} partialError={false} onAction={onEmptyAction} opening />
    );
  }

  // `loading` is true only on a cold load with nothing cached (see
  // MatchesView), so this never blanks a list the user is already looking
  // at. Rows that exist during it are built from PART of the data (the
  // tab-bar badge warms some lists before the tab is first opened), and
  // painting them meant the first visit re-sorted itself in front of the
  // user. Hold the placeholders until every list is in, then paint once.
  if (loading) {
    return <RowsSkeleton />;
  }

  if (rows.length === 0) {
    return (
      <EmptyState
        role={role}
        partialError={partialError}
        onAction={onEmptyAction}
      />
    );
  }

  const notNow = (row: ReferralRow) => {
    const next = [...snoozed.filter((k) => k !== row.key), row.key];
    rememberSnoozes(next);
    setSnoozed(next);
    if (pinnedKey === row.key) setPinnedKey(null);
  };

  // Tapping a row in "Also your move" makes it Up next (2026-12-11). It
  // used to swap in place wherever the page was scrolled, so the card
  // changed off-screen and the list jumped under the finger. Now: a light
  // tap, the page scrolls to the top, THEN the row slides in as the card
  // and the rest of the list glides into its new order.
  const bringToFront = (row: ReferralRow) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    const apply = () => {
      const next = snoozed.filter((k) => k !== row.key);
      rememberSnoozes(next);
      setSnoozed(next);
      setPinnedKey(row.key);
    };
    if (swapTimer.current) clearTimeout(swapTimer.current);
    if (onScrollToTop) {
      onScrollToTop();
      swapTimer.current = setTimeout(apply, SWAP_AFTER_SCROLL_MS);
    } else {
      apply();
    }
  };

  const renderRows = (
    list: ReferralRow[],
    onPress: (row: ReferralRow) => void,
    offset = 0,
  ) =>
    list.map((row, i) => (
      <Animated.View
        key={row.key}
        layout={LinearTransition.duration(260)}
        // Same capped stagger as the inbox: the first screenful cascades,
        // everything past it arrives together. Only on a row's first
        // showing this session — a return visit paints it in place.
        entering={
          entered.isNew(row.key)
            ? FadeInDown.delay(Math.min(i + offset, 8) * 40)
            : undefined
        }
      >
        {i > 0 && <View style={styles.rule} />}
        <RowView
          row={row}
          selected={
            row.source.kind === "thread" &&
            row.source.conversationId === selectedConversationId
          }
          onPress={() => onPress(row)}
          onLongPress={
            onOpenDetails && rowHasReferral(row)
              ? () => onOpenDetails(row)
              : undefined
          }
        />
      </Animated.View>
    ));

  return (
    <View>
      {partialError && (
        <Text style={styles.partialError}>
          Some of this didn&apos;t load. Pull down to try again.
        </Text>
      )}

      {front && onUpNextAction && onQuickCheckIn ? (
        <UpNextCard
          arrived={front.key === pinnedKey}
          key={front.key}
          row={front}
          role={role}
          index={0}
          total={queue.length}
          extras={upNextExtras?.(front)}
          busy={busyKey === front.key}
          onAction={onUpNextAction}
          onCheckIn={onQuickCheckIn}
          onNotNow={notNow}
        />
      ) : !front ? (
        <CaughtUp role={role} onAction={onEmptyAction} />
      ) : null}

      <Animated.View layout={LinearTransition.duration(260)}>
      {rest.length > 0 && (
        <Section title="Also your move" count={rest.length}>
          {renderRows(rest, bringToFront)}
        </Section>
      )}

      {groups.progress.length > 0 && (
        <Section title="In motion" count={groups.progress.length}>
          {renderRows(groups.progress, onPressRow, rest.length)}
        </Section>
      )}

      {groups.waiting.length > 0 && (
        <Section
          title="Waiting to hear back"
          count={groups.waiting.length}
          note="Roles you're interested in. You'll hear when a sponsor says yes."
          footer={
            groups.waiting.length > WAITING_PREVIEW ? (
              <TouchableOpacity
                style={styles.inlineToggle}
                onPress={() => setWaitingOpen((v) => !v)}
                hitSlop={hitSlopTo44(320, 40)}
                accessibilityRole="button"
              >
                <Text style={styles.inlineToggleText}>
                  {waitingOpen
                    ? "Show less"
                    : `Show all ${groups.waiting.length}`}
                </Text>
              </TouchableOpacity>
            ) : null
          }
        >
          {renderRows(waitingShown, onPressRow)}
        </Section>
      )}

      {groups.closed.length > 0 && (
        <View style={styles.section}>
          <TouchableOpacity
            style={styles.closedLink}
            onPress={() => setClosedOpen((v) => !v)}
            hitSlop={hitSlopTo44(200, 32)}
            accessibilityRole="button"
            accessibilityState={{ expanded: closedOpen }}
            accessibilityLabel={
              closedOpen
                ? "Hide closed"
                : `Show ${groups.closed.length} closed`
            }
          >
            <Text style={styles.closedLinkText}>
              {closedOpen ? "Hide closed" : `Show ${groups.closed.length} closed`}
            </Text>
            <ChevronRight
              size={14}
              color={Colors.muted}
              style={closedOpen && { transform: [{ rotate: "90deg" }] }}
            />
          </TouchableOpacity>
          {closedOpen && (
            <Animated.View entering={FadeIn.duration(200)} style={styles.group}>
              {renderRows(groups.closed, onPressRow)}
            </Animated.View>
          )}
        </View>
      )}

      {hasMore && (
        <View style={styles.loadMore}>
          <QuietAction
            label="Load older conversations"
            onPress={onLoadMore}
            loading={loadingMore}
          />
        </View>
      )}
      </Animated.View>
    </View>
  );
}

/** Long enough for the page's animated scroll to the top to land. */
const SWAP_AFTER_SCROLL_MS = 280;

const rowHasReferral = (row: ReferralRow) =>
  row.source.kind === "referral" ||
  ((row.source.kind === "thread" || row.source.kind === "match") &&
    !!row.source.referral);

function CaughtUp({ role, onAction }: { role: ReferralRole; onAction: () => void }) {
  return (
    <View style={styles.caughtUp}>
      <Text style={styles.caughtUpTitle} accessibilityRole="header">
        You&apos;re all <Text style={styles.caughtUpEm}>caught up.</Text>
      </Text>
      <Text style={styles.caughtUpBody}>
        {role === "applicant"
          ? "Nothing's waiting on you. More sponsors means more ways in."
          : "Nothing's waiting on you. Someone new might be worth vouching for."}
      </Text>
      <PressableScale
        style={styles.caughtUpCta}
        pressedScale={0.96}
        onPress={onAction}
        accessibilityRole="button"
      >
        <Text style={styles.caughtUpCtaText}>
          {role === "applicant" ? "Find more sponsors" : "See today's applicants"}
        </Text>
      </PressableScale>
    </View>
  );
}

function Section({
  title,
  count,
  note,
  footer,
  children,
}: {
  title: string;
  count: number;
  note?: string;
  footer?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle} accessibilityRole="header">
        {title}
        {count > 0 ? ` · ${count}` : ""}
      </Text>
      {!!note && <Text style={styles.sectionNote}>{note}</Text>}
      <View style={styles.group}>
        {children}
        {footer}
      </View>
    </View>
  );
}

function RowView({
  row,
  selected,
  onPress,
  onLongPress,
}: {
  row: ReferralRow;
  selected: boolean;
  onPress: () => void;
  onLongPress?: () => void;
}) {
  const time = row.at ? formatInboxTime(row.at) : null;
  const a11yParts = [
    row.title,
    row.context,
    row.unread ? "unread" : null,
    row.what,
  ].filter(Boolean);
  const yourMove = row.group === "action";

  return (
    <PressableScale
      pressedScale={0.985}
      style={[styles.row, selected && styles.rowSelected]}
      onPress={onPress}
      onLongPress={onLongPress}
      delayLongPress={350}
      accessibilityRole="button"
      accessibilityLabel={a11yParts.join(", ")}
      accessibilityHint={yourMove ? "Brings it to the top" : undefined}
      accessibilityActions={
        onLongPress ? [{ name: "longpress", label: "Referral details" }] : undefined
      }
      onAccessibilityAction={(e) => {
        if (e.nativeEvent.actionName === "longpress") onLongPress?.();
      }}
    >
      <View style={row.muted && styles.leadingMuted}>
        {row.avatar.kind === "person" ? (
          <Avatar
            photoUrl={row.avatar.photoUrl}
            name={row.avatar.name}
            size={44}
            borderRadius={15}
          />
        ) : (
          <CompanyLogo
            logoUrl={row.avatar.logoUrl}
            name={row.avatar.name}
            size={44}
            borderRadius={15}
          />
        )}
      </View>

      <View style={styles.main}>
        <View style={styles.rowHeader}>
          <Text
            style={[styles.title, row.muted && styles.titleMuted]}
            numberOfLines={1}
          >
            {row.title}
          </Text>
          {row.unread && <View style={styles.unreadDot} />}
          <View style={styles.flex} />
          {!!time && <Text style={styles.time}>{time}</Text>}
        </View>
        {!!row.context && (
          <Text style={styles.context} numberOfLines={1}>
            {row.context}
          </Text>
        )}
        <Text
          style={[
            styles.what,
            yourMove && styles.whatInk,
            row.muted && styles.whatMuted,
          ]}
          numberOfLines={1}
        >
          {row.what}
        </Text>
      </View>

      {yourMove && row.verb ? (
        <Text style={styles.verb}>{row.verb}</Text>
      ) : (
        <ChevronRight size={16} color={Colors.faint} />
      )}
    </PressableScale>
  );
}

/** Loading: the strip, the card, and the rows that are about to land. */
function RowsSkeleton() {
  const p = useShimmer();
  return (
    <View accessible accessibilityRole="progressbar" accessibilityLabel="Loading referrals">
      <ShimmerBlock progress={p} style={styles.skelStrip} />
      <View style={styles.skelCard}>
        <View style={styles.skelPerson}>
          <ShimmerBlock progress={p} style={styles.skelAvatar} />
          <View style={styles.skelText}>
            <ShimmerBlock progress={p} style={[styles.skelTitle, { width: "55%" }]} />
            <ShimmerBlock progress={p} style={[styles.skelLine, { width: "40%" }]} />
          </View>
        </View>
        <ShimmerBlock progress={p} style={styles.skelHeadline} />
        <ShimmerBlock progress={p} style={[styles.skelLine, { width: "90%" }]} />
        <ShimmerBlock progress={p} style={styles.skelButton} />
      </View>
      <View style={styles.group}>
        {[0.62, 0.48, 0.7].map((w, i) => (
          <View key={i} style={styles.row}>
            <ShimmerBlock progress={p} style={styles.skelAvatarSm} />
            <View style={styles.skelText}>
              <ShimmerBlock progress={p} style={[styles.skelTitle, { width: `${w * 100}%` }]} />
              <ShimmerBlock progress={p} style={styles.skelLine} />
            </View>
          </View>
        ))}
      </View>
    </View>
  );
}

function EmptyState({
  role,
  partialError,
  onAction,
  opening = false,
}: {
  role: ReferralRole;
  partialError: boolean;
  onAction: () => void;
  /** The first referral just arrived: the door opens, then rows replace this. */
  opening?: boolean;
}) {
  if (partialError) {
    return (
      <View style={styles.empty}>
        <Text style={styles.emptyTitle}>Couldn&apos;t load your referrals</Text>
        <Text style={styles.emptyBody}>
          Check your connection, then pull down to try again.
        </Text>
      </View>
    );
  }
  return (
    <View style={styles.empty}>
      <View style={styles.emptyIcon}>
        <EmptyDoor size={64} opening={opening} />
      </View>
      <Text style={styles.emptyTitle} accessibilityRole="header">
        Nothing here <Text style={styles.emptyTitleEm}>yet.</Text>
      </Text>
      <Text style={styles.emptyBody}>
        {role === "applicant"
          ? "When a sponsor wants to refer you, it shows up here. So does every conversation, and where each referral stands."
          : "People who want your referral show up here, along with your conversations and every referral you've made."}
      </Text>
      <PressableScale
        style={styles.emptyCta}
        pressedScale={0.96}
        onPress={onAction}
        accessibilityRole="button"
      >
        <Text style={styles.emptyCtaText}>
          {role === "applicant" ? "See today's roles" : "See today's applicants"}
        </Text>
      </PressableScale>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  skelStrip: { height: 72, borderRadius: 20, marginBottom: 16 },
  skelCard: {
    borderRadius: 24,
    borderWidth: 1,
    borderColor: Glass.hairline,
    padding: 20,
    gap: 10,
    marginBottom: 28,
  },
  skelPerson: { flexDirection: "row", alignItems: "center", gap: 12, marginBottom: 6 },
  skelAvatar: { width: 52, height: 52, borderRadius: 17 },
  skelAvatarSm: { width: 44, height: 44, borderRadius: 15 },
  skelHeadline: { height: 22, width: "75%", borderRadius: 8 },
  skelButton: { height: 50, borderRadius: 25, marginTop: 8 },
  skelText: { flex: 1, gap: 8 },
  skelTitle: { height: 14, borderRadius: 6 },
  skelLine: { height: 12, width: "82%", borderRadius: 6 },
  partialError: {
    fontFamily: Fonts.sans,
    fontSize: 12,
    color: Colors.muted,
    marginBottom: 16,
  },
  section: { marginBottom: 24 },
  // The Eyebrow voice (home/sponsor/Eyebrow) — the app's one section label.
  sectionTitle: {
    fontSize: 12,
    lineHeight: 16,
    fontFamily: Fonts.sansMedium,
    color: Colors.muted,
    letterSpacing: 2,
    textTransform: "uppercase",
    marginBottom: 10,
  },
  sectionNote: {
    fontFamily: Fonts.sans,
    fontSize: 12,
    color: Colors.muted,
    lineHeight: 16,
    marginTop: -4,
    marginBottom: 10,
  },
  group: {
    backgroundColor: GROUP_FILL,
    borderRadius: 20,
    paddingHorizontal: 14,
    overflow: "hidden",
  },
  // Between rows only — never on a group's outer edge.
  rule: { height: StyleSheet.hairlineWidth, backgroundColor: Colors.borderStrong, marginLeft: 56 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 13,
    gap: 12,
  },
  rowSelected: {
    backgroundColor: Colors.paper,
    marginHorizontal: -8,
    paddingHorizontal: 8,
    borderRadius: 14,
  },
  leadingMuted: { opacity: 0.55 },
  main: { flex: 1, minWidth: 0 },
  rowHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginBottom: 2,
  },
  title: { fontSize: 15, fontFamily: Fonts.sansSemiBold, color: Colors.ink, flexShrink: 1 },
  titleMuted: { color: Colors.muted },
  unreadDot: { width: 7, height: 7, borderRadius: 3.5, backgroundColor: Colors.ink },
  time: { fontSize: 12, fontFamily: Fonts.sansMedium, color: Colors.muted },
  context: {
    fontSize: 13,
    lineHeight: 17,
    fontFamily: Fonts.sansMedium,
    color: Colors.muted,
  },
  what: {
    fontSize: 13.5,
    lineHeight: 18,
    fontFamily: Fonts.sansMedium,
    color: Colors.body,
    marginTop: 2,
  },
  whatInk: { color: Colors.ink, fontFamily: Fonts.sansSemiBold },
  whatMuted: { color: Colors.muted },
  verb: {
    fontSize: 13,
    fontFamily: Fonts.sansSemiBold,
    color: Colors.ink,
  },
  caughtUp: {
    backgroundColor: GROUP_FILL,
    borderRadius: 24,
    padding: 22,
    marginBottom: 28,
    alignItems: "flex-start",
  },
  caughtUpTitle: {
    fontFamily: Fonts.serif,
    fontSize: 24,
    lineHeight: 29,
    color: Colors.ink,
    marginBottom: 6,
  },
  caughtUpEm: { fontFamily: Fonts.serifItalic, color: Colors.muted },
  caughtUpBody: {
    fontFamily: Fonts.sans,
    fontSize: 14.5,
    lineHeight: 21,
    color: Colors.body,
  },
  caughtUpCta: {
    marginTop: 16,
    backgroundColor: Colors.ink,
    paddingHorizontal: 22,
    height: 46,
    borderRadius: 23,
    alignItems: "center",
    justifyContent: "center",
  },
  caughtUpCtaText: { color: Colors.paper, fontSize: 14.5, fontFamily: Fonts.sansSemiBold },
  closedLink: {
    flexDirection: "row",
    alignItems: "center",
    alignSelf: "center",
    gap: 4,
    paddingVertical: 8,
    marginBottom: 8,
  },
  closedLinkText: { fontSize: 13, fontFamily: Fonts.sansSemiBold, color: Colors.muted },
  inlineToggle: {
    paddingVertical: 12,
    alignItems: "center",
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Colors.borderStrong,
  },
  inlineToggleText: { fontSize: 13, fontFamily: Fonts.sansBold, color: Colors.ink },
  loadMore: { alignItems: "center", marginVertical: 8 },
  empty: { alignItems: "center", paddingVertical: 56, paddingHorizontal: 32 },
  // The sealed B: nothing here yet (components/brand/DoorPieces).
  emptyIcon: {
    marginBottom: 16,
  },
  // Empty states speak like Home's: a serif line with the italic trail-off,
  // a sentence of body, one ink pill.
  emptyTitle: {
    fontSize: 26,
    lineHeight: 31,
    fontFamily: Fonts.serif,
    color: Colors.ink,
    marginBottom: 8,
    textAlign: "center",
  },
  emptyTitleEm: { fontFamily: Fonts.serifItalic, color: Colors.muted },
  emptyBody: {
    fontFamily: Fonts.sans,
    fontSize: 14.5,
    color: Colors.body,
    textAlign: "center",
    lineHeight: 21,
  },
  emptyCta: {
    marginTop: 22,
    backgroundColor: Colors.ink,
    paddingHorizontal: 26,
    height: 50,
    borderRadius: 25,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: Colors.ink,
    shadowOpacity: 0.2,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 6 },
    elevation: 3,
  },
  emptyCtaText: { color: Colors.paper, fontSize: 15, fontFamily: Fonts.sansSemiBold },
});
