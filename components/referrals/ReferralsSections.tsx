import { ChevronRight, Handshake } from "@/components/ui/icons";
import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import Animated, { FadeInDown } from "react-native-reanimated";
import { Colors, Fonts } from "@/constants/theme";
import { createSeenOnce } from "@/lib/seenOnce";
import { hitSlopTo44 } from "@/lib/responsive";
import { Avatar } from "../ui/Avatar";
import { CompanyLogo } from "../ui/CompanyLogo";
import { StatusChip } from "../ui/StatusChip";
import { formatInboxTime } from "../messages/InboxList";
import { QuietAction } from "../matches/JobSheetKit";
import { ReferralStageBar } from "./ReferralStageBar";
import {
  groupRows,
  visibleRowKeys,
  type ReferralRole,
  type ReferralRow,
} from "./referralRows";

/** How many "Waiting to hear back" rows show before "Show all". */
const WAITING_PREVIEW = 3;

// Rows that have already made their entrance this session. The tab unmounts
// on blur, so without this every visit replayed the cascade over cached
// rows and the list looked like it was reloading (lib/seenOnce.ts).
const entered = createSeenOnce();
const CTA_HIT_SLOP = hitSlopTo44(60, 27);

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
  onPressCta: (row: ReferralRow) => void;
  /** Long-press a referral row for its details sheet. */
  onOpenDetails?: (row: ReferralRow) => void;
  hasMore: boolean;
  loadingMore: boolean;
  onLoadMore: () => void;
  onEmptyAction: () => void;
}

/**
 * The Referrals tab's list: Action needed → In progress → Waiting to hear
 * back → Closed. One row per relationship, built by referralRows.ts; this
 * file only lays them out. Docket voice throughout — flat ruled rows on the
 * paper, caps micro labels, their words quoted in the serif, the ink
 * margin bullet for unread — so it reads as the inbox it replaces.
 */
export function ReferralsSections({
  role,
  rows,
  loading,
  partialError,
  selectedConversationId,
  onPressRow,
  onPressCta,
  onOpenDetails,
  hasMore,
  loadingMore,
  onLoadMore,
  onEmptyAction,
}: ReferralsSectionsProps) {
  const [closedOpen, setClosedOpen] = useState(false);
  const [waitingOpen, setWaitingOpen] = useState(false);

  const groups = groupRows(rows);
  const waitingShown = waitingOpen
    ? groups.waiting
    : groups.waiting.slice(0, WAITING_PREVIEW);
  const shownKeys = visibleRowKeys(groups, waitingShown, closedOpen);
  // After every commit: whatever is on screen now has made its entrance.
  useEffect(() => {
    entered.markSeen(shownKeys);
  });

  if (loading && rows.length === 0) {
    return (
      <View style={styles.loading}>
        <ActivityIndicator size="small" color={Colors.muted} />
      </View>
    );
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

  const renderRows = (list: ReferralRow[], offset = 0) =>
    list.map((row, i) => (
      <Animated.View
        key={row.key}
        // Same capped stagger as the inbox: the first screenful cascades,
        // everything past it arrives together. Only on a row's first
        // showing this session — a return visit paints it in place.
        entering={
          entered.isNew(row.key)
            ? FadeInDown.delay(Math.min(i + offset, 8) * 40)
            : undefined
        }
      >
        <RowView
          row={row}
          selected={
            row.source.kind === "thread" &&
            row.source.conversationId === selectedConversationId
          }
          onPress={() => onPressRow(row)}
          onPressCta={() => onPressCta(row)}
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

      <Section
        title="Action needed"
        count={groups.action.length}
        emphasis
      >
        {groups.action.length ? (
          renderRows(groups.action)
        ) : (
          <Text style={styles.caughtUp}>You&apos;re all caught up.</Text>
        )}
      </Section>

      {groups.progress.length > 0 && (
        <Section title="In progress" count={groups.progress.length}>
          {renderRows(groups.progress, groups.action.length)}
        </Section>
      )}

      {groups.waiting.length > 0 && (
        <Section
          title="Waiting to hear back"
          count={groups.waiting.length}
          note="Roles you're interested in. You'll hear when a sponsor says yes."
        >
          {renderRows(waitingShown)}
          {groups.waiting.length > WAITING_PREVIEW && (
            <TouchableOpacity
              style={styles.inlineToggle}
              onPress={() => setWaitingOpen((v) => !v)}
              hitSlop={hitSlopTo44(320, 40)}
              accessibilityRole="button"
            >
              <Text style={styles.inlineToggleText}>
                {waitingOpen ? "Show less" : `Show all ${groups.waiting.length}`}
              </Text>
            </TouchableOpacity>
          )}
        </Section>
      )}

      {groups.closed.length > 0 && (
        <View style={styles.section}>
          <TouchableOpacity
            style={styles.drawer}
            onPress={() => setClosedOpen((v) => !v)}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityState={{ expanded: closedOpen }}
            accessibilityLabel={`Closed, ${groups.closed.length}`}
          >
            <Text style={styles.sectionTitle}>
              Closed · {groups.closed.length}
            </Text>
            <ChevronRight
              size={16}
              color={Colors.muted}
              style={closedOpen && { transform: [{ rotate: "90deg" }] }}
            />
          </TouchableOpacity>
          {closedOpen && <View>{renderRows(groups.closed)}</View>}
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
    </View>
  );
}

const rowHasReferral = (row: ReferralRow) =>
  row.source.kind === "referral" ||
  ((row.source.kind === "thread" || row.source.kind === "match") &&
    !!row.source.referral);

function Section({
  title,
  count,
  note,
  emphasis,
  children,
}: {
  title: string;
  count: number;
  note?: string;
  emphasis?: boolean;
  children: React.ReactNode;
}) {
  return (
    <View style={styles.section}>
      <Text
        style={[styles.sectionTitle, emphasis && count > 0 && styles.sectionTitleInk]}
        accessibilityRole="header"
      >
        {title}
        {count > 0 ? ` · ${count}` : ""}
      </Text>
      {!!note && <Text style={styles.sectionNote}>{note}</Text>}
      <View style={styles.group}>{children}</View>
    </View>
  );
}

function RowView({
  row,
  selected,
  onPress,
  onPressCta,
  onLongPress,
}: {
  row: ReferralRow;
  selected: boolean;
  onPress: () => void;
  onPressCta: () => void;
  onLongPress?: () => void;
}) {
  const showStage = !!row.stage && row.group !== "closed";
  const time = row.at ? formatInboxTime(row.at).toUpperCase() : null;
  const a11yParts = [
    row.title,
    row.context,
    row.unread ? "unread" : null,
    row.reason ?? (row.preview ? `“${row.preview}”` : null),
    row.chip?.label,
  ].filter(Boolean);

  return (
    <TouchableOpacity
      style={[styles.row, selected && styles.rowSelected]}
      onPress={onPress}
      onLongPress={onLongPress}
      delayLongPress={350}
      activeOpacity={0.7}
      accessibilityRole="button"
      accessibilityLabel={a11yParts.join(", ")}
      accessibilityActions={
        onLongPress ? [{ name: "longpress", label: "Referral details" }] : undefined
      }
      onAccessibilityAction={(e) => {
        if (e.nativeEvent.actionName === "longpress") onLongPress?.();
      }}
    >
      {row.unread && <View style={styles.marginDot} pointerEvents="none" />}
      <View style={row.muted && styles.leadingMuted}>
        {row.avatar.kind === "person" ? (
          <Avatar
            photoUrl={row.avatar.photoUrl}
            name={row.avatar.name}
            size={48}
            borderRadius={16}
          />
        ) : (
          <CompanyLogo
            logoUrl={row.avatar.logoUrl}
            name={row.avatar.name}
            size={48}
            borderRadius={16}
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
          {!!time && !row.cta && <Text style={styles.time}>{time}</Text>}
        </View>
        {!!row.context && (
          <Text style={styles.context} numberOfLines={1}>
            {row.context}
          </Text>
        )}
        {row.reason ? (
          <Text style={styles.reason} numberOfLines={1}>
            {row.reason}
          </Text>
        ) : row.preview ? (
          <Text
            style={[
              styles.preview,
              row.unread && styles.previewUnread,
              row.muted && styles.previewMuted,
            ]}
            numberOfLines={1}
          >
            {`“${row.preview}”`}
          </Text>
        ) : null}
        {showStage && row.stage && <ReferralStageBar stage={row.stage} />}
      </View>

      {row.cta ? (
        <TouchableOpacity
          style={styles.ctaPill}
          onPress={onPressCta}
          hitSlop={CTA_HIT_SLOP}
          accessibilityRole="button"
          accessibilityLabel={`${row.cta}, ${row.title}`}
        >
          <Text style={styles.ctaText}>{row.cta}</Text>
        </TouchableOpacity>
      ) : row.chip ? (
        <StatusChip label={row.chip.label} tone={row.chip.tone} />
      ) : null}
    </TouchableOpacity>
  );
}

function EmptyState({
  role,
  partialError,
  onAction,
}: {
  role: ReferralRole;
  partialError: boolean;
  onAction: () => void;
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
        <Handshake size={28} color={Colors.ink} strokeWidth={1.75} />
      </View>
      <Text style={styles.emptyTitle}>Nothing here yet</Text>
      <Text style={styles.emptyBody}>
        {role === "applicant"
          ? "When a sponsor wants to refer you, it shows up here. So does every conversation, and where each referral stands."
          : "People who want your referral show up here, along with your conversations and every referral you've made."}
      </Text>
      <TouchableOpacity
        style={styles.emptyCta}
        onPress={onAction}
        accessibilityRole="button"
      >
        <Text style={styles.emptyCtaText}>
          {role === "applicant" ? "See today's roles" : "See today's applicants"}
        </Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  loading: { paddingVertical: 48, alignItems: "center" },
  partialError: {
    fontFamily: Fonts.sans,
    fontSize: 12,
    color: Colors.muted,
    marginBottom: 16,
  },
  section: { marginBottom: 28 },
  sectionTitle: {
    fontSize: 12,
    fontFamily: Fonts.sansBold,
    color: Colors.muted,
    letterSpacing: 0.8,
    textTransform: "uppercase",
    marginBottom: 8,
  },
  // The one group that's about you — it gets the ink.
  sectionTitleInk: { color: Colors.ink },
  sectionNote: {
    fontFamily: Fonts.sans,
    fontSize: 12,
    color: Colors.muted,
    lineHeight: 16,
    marginTop: -4,
    marginBottom: 10,
  },
  group: { borderTopWidth: 1, borderTopColor: Colors.border },
  caughtUp: {
    fontFamily: Fonts.serifItalic,
    fontSize: 15,
    color: Colors.muted,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 14,
    gap: 12,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
    position: "relative",
  },
  rowSelected: {
    backgroundColor: Colors.surface,
    marginHorizontal: -12,
    paddingHorizontal: 12,
    borderRadius: 12,
  },
  // Floats in the screen's content padding, exactly like the inbox's.
  marginDot: {
    position: "absolute",
    left: -16,
    top: "50%",
    marginTop: -3.5,
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: Colors.ink,
  },
  leadingMuted: { opacity: 0.55 },
  main: { flex: 1, minWidth: 0 },
  rowHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    marginBottom: 3,
  },
  title: { fontSize: 15, fontFamily: Fonts.sansBold, color: Colors.ink, flexShrink: 1 },
  titleMuted: { color: Colors.muted },
  time: { fontSize: 10, fontFamily: Fonts.sansBold, color: Colors.muted },
  context: {
    fontSize: 10,
    fontFamily: Fonts.sansBold,
    letterSpacing: 0.8,
    textTransform: "uppercase",
    color: Colors.body,
    marginBottom: 2,
  },
  reason: {
    fontSize: 13.5,
    fontFamily: Fonts.sansSemiBold,
    color: Colors.ink,
    marginTop: 2,
  },
  preview: {
    fontFamily: Fonts.serifItalic,
    fontSize: 14.5,
    lineHeight: 20,
    color: Colors.muted,
    marginTop: 2,
  },
  previewUnread: { color: Colors.ink },
  previewMuted: { color: Colors.muted },
  ctaPill: {
    backgroundColor: Colors.ink,
    paddingHorizontal: 13,
    paddingVertical: 7,
    borderRadius: 999,
  },
  ctaText: {
    color: Colors.paper,
    fontSize: 10.5,
    fontFamily: Fonts.sansBold,
    letterSpacing: 0.6,
    textTransform: "uppercase",
  },
  drawer: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingVertical: 12,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: Colors.border,
    minHeight: 44,
  },
  inlineToggle: { paddingVertical: 12, alignItems: "center" },
  inlineToggleText: { fontSize: 13, fontFamily: Fonts.sansBold, color: Colors.ink },
  loadMore: { alignItems: "center", marginVertical: 8 },
  empty: { alignItems: "center", paddingVertical: 56, paddingHorizontal: 32 },
  emptyIcon: {
    width: 64,
    height: 64,
    borderRadius: 32,
    borderWidth: 1,
    borderColor: Colors.border,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 16,
  },
  emptyTitle: {
    fontSize: 17,
    fontFamily: Fonts.sansBold,
    color: Colors.ink,
    marginBottom: 6,
    textAlign: "center",
  },
  emptyBody: {
    fontFamily: Fonts.sans,
    fontSize: 13,
    color: Colors.muted,
    textAlign: "center",
    lineHeight: 19,
  },
  emptyCta: {
    marginTop: 20,
    backgroundColor: Colors.ink,
    paddingHorizontal: 24,
    height: 44,
    borderRadius: 22,
    alignItems: "center",
    justifyContent: "center",
  },
  emptyCtaText: { color: Colors.paper, fontSize: 14, fontFamily: Fonts.sansBold },
});
