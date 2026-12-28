import { ChevronRight } from "@/components/ui/icons";
import React from "react";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";
import Animated, { FadeInDown } from "react-native-reanimated";
import { Avatar } from "../ui/Avatar";
import { StatusChip } from "../ui/StatusChip";
import { Colors, Fonts } from "@/constants/theme";
import { formatServerDate, toMs } from "@/utils/serverTime";

/**
 * The grouped Inbox list for one section (active / past / hidden).
 *
 * A conversation exists per JOB_ID, so matching the same person on N roles
 * yields N threads and the same name would repeat down the inbox. We
 * collapse threads by the other participant into a single row: one thread →
 * a normal row; multiple → a person row with a "N roles" pill that expands
 * (single-open accordion, state owned by the caller) into per-role
 * sub-threads. Threads stay separate underneath, so per-role context and
 * referrals are untouched — only the list collapses.
 */

export type InboxVariant = "active" | "past" | "hidden";

/** The subset of a conversation object the inbox rows actually read. */
export interface InboxConversation {
  id: string;
  otherParticipant?: {
    id?: string;
    name?: string;
    profileImageUrl?: string | null;
  };
  lastMessage?: { content?: string; createdAt?: string } | null;
  unreadCount?: number;
  jobContext?: {
    jobId?: string;
    jobTitle?: string;
    company?: string;
    logoUrl?: string;
  };
  role?: string;
}

interface InboxListProps {
  conversations: InboxConversation[];
  variant: InboxVariant;
  expandedGroups: Set<string>;
  onToggleGroup: (key: string) => void;
  onSelect: (conversationId: string) => void;
}

export const formatInboxTime = (timestamp: string) => {
  const at = toMs(timestamp);
  if (!at) return "";
  const diff = Date.now() - at;
  // Guard against clock skew / future timestamps.
  if (diff < 0) return "just now";
  const minutes = Math.floor(diff / 60000);
  const hours = Math.floor(diff / 3600000);
  const days = Math.floor(diff / 86400000);

  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  if (hours < 24) return `${hours}h ago`;
  if (days < 7) return `${days}d ago`;
  return formatServerDate(timestamp);
};

const convTimeMs = (conv: InboxConversation) =>
  toMs(conv?.lastMessage?.createdAt);

const groupByParticipant = (list: InboxConversation[]) => {
  const map = new Map<string, InboxConversation[]>();
  list.forEach((c) => {
    const key = c.otherParticipant?.id || c.id;
    const arr = map.get(key);
    if (arr) arr.push(c);
    else map.set(key, [c]);
  });
  const groups = Array.from(map.entries()).map(([key, items]) => {
    const sorted = [...items].sort((a, b) => convTimeMs(b) - convTimeMs(a));
    return {
      key,
      items: sorted,
      latest: sorted[0],
      latestAt: convTimeMs(sorted[0]),
      // Count of threads with unread, used for the aggregated dot.
      unreadCount: items.reduce(
        (n, c) => n + ((c.unreadCount ?? 0) > 0 ? 1 : 0),
        0,
      ),
    };
  });
  groups.sort((a, b) => b.latestAt - a.latestAt);
  return groups;
};

function ConvAvatar({
  name,
  imageUrl,
  hidden,
}: {
  name?: string;
  imageUrl?: string | null;
  hidden?: boolean;
}) {
  return (
    <View style={[styles.avatarWrapper, hidden && styles.avatarHidden]}>
      <Avatar photoUrl={imageUrl} name={name} size={48} borderRadius={16} />
    </View>
  );
}

/** The unread signal — an ink bullet floating in the page's own left
 * margin (absolutely positioned, so rows keep their full width and
 * read rows carry no phantom gutter). */
function MarginDot({ unread }: { unread?: boolean }) {
  if (!unread) return null;
  return <View style={styles.marginDot} pointerEvents="none" />;
}

/** Right-hand slot of a row header: timestamp, or the Unmatched chip on past rows. */
function RowTrailing({
  conv,
  variant,
}: {
  conv: InboxConversation;
  variant: InboxVariant;
}) {
  if (variant === "past") {
    return <StatusChip label="Unmatched" tone="muted" />;
  }
  return (
    <Text style={styles.time}>
      {conv.lastMessage
        ? formatInboxTime(conv.lastMessage.createdAt!).toUpperCase()
        : variant === "hidden"
          ? "OLD"
          : "NEW"}
    </Text>
  );
}

function PreviewText({
  conv,
  variant,
  unread,
}: {
  conv: InboxConversation;
  variant: InboxVariant;
  unread?: boolean;
}) {
  const content = conv.lastMessage?.content;
  return (
    <Text
      style={[
        styles.preview,
        variant !== "active" && styles.previewHidden,
        // Unread reads as ink weight, not color — the marked line in a
        // manuscript (the margin bullet carries the signal too).
        unread && styles.previewUnread,
      ]}
      numberOfLines={1}
    >
      {/* Their words, quoted — previews set in the serif quote voice so
          the inbox reads as people talking (placeholders stay bare). */}
      {content
        ? `“${content}”`
        : variant === "active"
          ? "Start a conversation..."
          : "No messages"}
    </Text>
  );
}

/** A single thread shown as a full inbox row (person primary). */
function LeafRow({
  conv,
  variant,
  isLast,
  onSelect,
}: {
  conv: InboxConversation;
  variant: InboxVariant;
  isLast: boolean;
  onSelect: (id: string) => void;
}) {
  const unread = variant === "active" && (conv.unreadCount ?? 0) > 0;
  // Threads exist per job in this product, but a leaf row previously never
  // said which one — the role only surfaced on grouped sub-rows. Show it
  // here too so every row answers "about what?" at a glance.
  const contextLine = [conv.jobContext?.jobTitle, conv.jobContext?.company]
    .filter(Boolean)
    .join(" · ");
  return (
    <TouchableOpacity
      onPress={() => onSelect(conv.id)}
      style={[styles.row, !isLast && styles.rowDivider]}
      activeOpacity={0.7}
      accessibilityRole="button"
      accessibilityValue={unread ? { text: "Unread" } : undefined}
    >
      <MarginDot unread={unread} />
      <ConvAvatar
        name={conv.otherParticipant?.name}
        imageUrl={conv.otherParticipant?.profileImageUrl}
        hidden={variant !== "active"}
      />
      <View style={styles.main}>
        <View style={styles.rowHeader}>
          <Text
            style={[styles.name, variant !== "active" && styles.nameHidden]}
            numberOfLines={1}
          >
            {conv.otherParticipant?.name}
          </Text>
          <RowTrailing conv={conv} variant={variant} />
        </View>
        {!!contextLine && (
          <Text style={styles.contextLine} numberOfLines={1}>
            {contextLine}
          </Text>
        )}
        <PreviewText conv={conv} variant={variant} unread={unread} />
      </View>
    </TouchableOpacity>
  );
}

/** A per-role thread inside an expanded group — role/job primary, since the
 * person is already named on the group header above. */
function SubRow({
  conv,
  variant,
  onSelect,
}: {
  conv: InboxConversation;
  variant: InboxVariant;
  onSelect: (id: string) => void;
}) {
  const roleLabel = conv.jobContext?.jobTitle || conv.role || "Role";
  const unread = variant === "active" && (conv.unreadCount ?? 0) > 0;
  return (
    <TouchableOpacity
      onPress={() => onSelect(conv.id)}
      style={styles.subRow}
      activeOpacity={0.7}
      accessibilityRole="button"
      accessibilityValue={unread ? { text: "Unread" } : undefined}
    >
      <View style={unread ? styles.subRowUnreadDot : styles.subRowDotSpacer} />
      <View style={styles.main}>
        <View style={styles.rowHeader}>
          <Text
            style={[
              styles.subRowRole,
              variant !== "active" && styles.nameHidden,
            ]}
            numberOfLines={1}
          >
            {roleLabel}
          </Text>
          <RowTrailing conv={conv} variant={variant} />
        </View>
        <PreviewText conv={conv} variant={variant} unread={unread} />
      </View>
    </TouchableOpacity>
  );
}

/** A person with multiple role-threads: one collapsible row. */
function GroupRow({
  group,
  variant,
  expanded,
  isLast,
  onToggle,
  onSelect,
}: {
  group: ReturnType<typeof groupByParticipant>[number];
  variant: InboxVariant;
  expanded: boolean;
  isLast: boolean;
  onToggle: () => void;
  onSelect: (id: string) => void;
}) {
  const conv = group.latest;
  const unread = variant === "active" && group.unreadCount > 0;
  return (
    <View style={!isLast && styles.rowDivider}>
      <TouchableOpacity
        onPress={onToggle}
        style={styles.row}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        accessibilityValue={unread ? { text: "Unread" } : undefined}
      >
        <MarginDot unread={unread} />
        <ConvAvatar
          name={conv.otherParticipant?.name}
          imageUrl={conv.otherParticipant?.profileImageUrl}
          hidden={variant !== "active"}
        />
        <View style={styles.main}>
          <View style={styles.rowHeader}>
            <Text
              style={[styles.name, variant !== "active" && styles.nameHidden]}
              numberOfLines={1}
            >
              {conv.otherParticipant?.name}
            </Text>
            <RowTrailing conv={conv} variant={variant} />
          </View>
          <View style={styles.previewRow}>
            <View style={{ flex: 1 }}>
              <PreviewText conv={conv} variant={variant} />
            </View>
            <Text style={styles.rolesText}>
              {group.items.length} ROLES
            </Text>
          </View>
        </View>
        <ChevronRight
          size={18}
          color={Colors.faint}
          style={[
            styles.groupChevron,
            expanded && { transform: [{ rotate: "90deg" }] },
          ]}
        />
      </TouchableOpacity>
      {expanded && (
        <View style={styles.subList}>
          {group.items.map((c) => (
            <SubRow key={c.id} conv={c} variant={variant} onSelect={onSelect} />
          ))}
        </View>
      )}
    </View>
  );
}

export function InboxList({
  conversations,
  variant,
  expandedGroups,
  onToggleGroup,
  onSelect,
}: InboxListProps) {
  const groups = groupByParticipant(conversations);
  return (
    <>
      {groups.map((group, index) => (
        <Animated.View
          key={group.key}
          // Cap the stagger so a long inbox doesn't take seconds to finish
          // animating in — rows past the first screenful all animate
          // together instead of visibly cascading one by one.
          entering={FadeInDown.delay(Math.min(index, 8) * 50)}
        >
          {group.items.length === 1 ? (
            <LeafRow
              conv={group.items[0]}
              variant={variant}
              isLast={index === groups.length - 1}
              onSelect={onSelect}
            />
          ) : (
            <GroupRow
              group={group}
              variant={variant}
              expanded={expandedGroups.has(group.key)}
              isLast={index === groups.length - 1}
              onToggle={() => onToggleGroup(group.key)}
              onSelect={onSelect}
            />
          )}
        </Animated.View>
      ))}
    </>
  );
}

const styles = StyleSheet.create({
  // Docket/Correspondence rebrand — flat ruled rows on the paper, an ink
  // margin bullet for unread, previews in the serif quote voice.
  // Every row keeps its bottom rule (ledger rhythm), so the Active group
  // closes with a line before the collapsed drawers below it.
  row: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 14,
    gap: 12,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
    position: "relative",
  },
  rowDivider: {},
  avatarWrapper: { position: "relative" },
  avatarHidden: { opacity: 0.55 },
  // Floats in the screen's 28px content padding — rows stay full width.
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
  main: { flex: 1 },
  rowHeader: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 8,
    marginBottom: 3,
  },
  name: { fontSize: 15, fontFamily: Fonts.sansBold, color: Colors.ink, flexShrink: 1 },
  nameHidden: { color: Colors.muted },
  // Which role this thread is about — caps micro, the ledger-key voice.
  contextLine: {
    fontSize: 10,
    fontFamily: Fonts.sansBold,
    letterSpacing: 0.8,
    textTransform: "uppercase",
    color: Colors.body,
    marginBottom: 2,
  },
  time: { fontSize: 10, fontFamily: Fonts.sansBold, color: Colors.faint },
  // Their words, in the serif quote voice.
  preview: {
    fontFamily: Fonts.serifItalic,
    fontSize: 14.5,
    lineHeight: 20,
    color: Colors.muted,
    marginTop: 2,
  },
  previewHidden: { color: Colors.faint },
  previewUnread: { color: Colors.ink },
  previewRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  rolesText: {
    fontSize: 9.5,
    fontFamily: Fonts.sansBold,
    letterSpacing: 0.8,
    color: Colors.muted,
  },
  groupChevron: { marginLeft: -4 },
  // Expanded per-role sub-threads, indented under the person row with a
  // hairline rail aligned to the avatar's right edge (dot slot + avatar).
  subList: {
    marginLeft: 60,
    paddingLeft: 14,
    borderLeftWidth: 1,
    borderLeftColor: Colors.border,
    marginTop: 2,
    marginBottom: 12,
  },
  subRow: { flexDirection: "row", alignItems: "center", paddingVertical: 10 },
  subRowUnreadDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: Colors.ink,
    marginRight: 11,
  },
  subRowDotSpacer: { width: 7, marginRight: 11 },
  subRowRole: {
    fontSize: 14,
    fontFamily: Fonts.sansBold,
    color: Colors.ink,
    flexShrink: 1,
  },
});
