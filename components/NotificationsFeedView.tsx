import { listingTitle } from "@/utils/listingText";
import * as Haptics from "expo-haptics";
import {
    ArrowLeft,
    Award,
    Bell,
    BellRing,
    Briefcase,
    CheckCircle,
    Heart,
    MessageCircle,
    RefreshCw,
    Star,
    Trash2,
    UserPlus,
} from "@/components/ui/icons";
import { EmptyDoor } from "@/components/brand/DoorPieces";
import { DoorRefreshControl, DoorRefreshIndicator, useDoorRefresh } from "@/components/brand/DoorRefresh";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
    ActivityIndicator,
    SectionList,
    StyleSheet,
    Text,
    TouchableOpacity,
    View,
} from "react-native";
import ReanimatedSwipeable from "react-native-gesture-handler/ReanimatedSwipeable";
import Animated, { FadeInUp } from "react-native-reanimated";
import {
    trackAllNotificationsMarkedRead,
    trackNotificationMarkedRead,
    trackNotificationTapped,
} from "@/lib/analytics/mixpanel";
import {
    clearReadNotifications,
    deleteNotification,
    getNotifications,
    getUnreadNotificationCount,
    markAllNotificationsAsRead,
    markNotificationAsRead,
} from "@/lib/api";
import { Avatar } from "@/components/ui/Avatar";
import { useToastStore } from "@/stores/useToastStore";
import { calendarDaysAgo, formatServerDate, toMs } from "@/utils/serverTime";
import { Colors, Fonts, Type } from "@/constants/theme";
import { useQuery, useQueryClient } from "@tanstack/react-query";

// React Query key for the notifications list. Caching it means the screen
// paints instantly on re-entry instead of re-fetching every time, while a
// 20s refetch interval keeps it live. Optimistic mutations (mark-read,
// delete, clear) write to this cache via setQueryData.
const NOTIFICATIONS_QUERY_KEY = ["notifications", "list"] as const;
// The same number the bell shows. The list alone can't say it: older unread
// ones may not be loaded yet.
const UNREAD_QUERY_KEY = ["notifications", "unreadCount"] as const;

const PAGE_SIZE = 50;
/** The server's cap on one request. */
const MAX_PER_REQUEST = 200;

/** The newest `count`, in as few requests as that takes. */
async function fetchNewest(count: number): Promise<BackendNotification[]> {
  const rows = new Map<string, BackendNotification>();
  for (let offset = 0; offset < count; offset += MAX_PER_REQUEST) {
    const limit = Math.min(MAX_PER_REQUEST, count - offset);
    const { notifications } = await getNotifications(
      offset ? { limit, offset } : { limit },
    );
    // One arriving between two requests shifts the pages by one.
    for (const n of notifications) rows.set(n.NOTIFICATION_ID, n);
    if (notifications.length < limit) break;
  }
  return [...rows.values()];
}

interface NotificationsFeedViewProps {
  onBack: () => void;
  /** Open the Messages tab and focus a specific conversation */
  onOpenConversation: (conversationId: string) => void;
  /** Switch the bottom-tab active view */
  onOpenTab: (tab: "home" | "matches" | "jobs" | "messages") => void;
  /**
   * Open the conversation for one relationship (role + the other person).
   * Referrals tab only: a match or referral update lands in the thread
   * where its status now lives, instead of on a list.
   */
  onOpenRelationship?: (jobId: string, userId: string) => void;
}

/** Backend notification shape as returned by GET /api/notifications/ */
type BackendNotification = {
  NOTIFICATION_ID: string;
  USER_ID: string;
  TYPE:
    | "match"
    | "message"
    | "referral"
    | "job_like"
    | "waitlist"
    | "sponsor_request"
    | "connection"
    | "profile_update"
    | string;
  TITLE: string;
  BODY: string;
  IS_READ: boolean;
  RELATED_USER_ID: string | null;
  RELATED_JOB_ID: string | null;
  RELATED_CONVERSATION_ID: string | null;
  CREATED_AT: string;
  // Denormalized metadata from PR #43.
  RELATED_USER_NAME: string | null;
  RELATED_USER_PHOTO_URL: string | null;
  RELATED_JOB_TITLE: string | null;
  RELATED_JOB_COMPANY: string | null;
};

/**
 * Per-type icon mapping. Icons render monochrome (black glyph on a light
 * gray circle) — the brand is predominantly black/white, so the icon
 * SHAPE plus the notification title carry the "what happened" signal
 * rather than colored chips. Keeps the screen calm and editorial.
 */
const NOTIFICATION_ICON: Record<string, React.ComponentType<any>> = {
  match: Heart,
  message: MessageCircle,
  referral: Award,
  job_like: Star,
  profile_like: Heart,
  waitlist: Briefcase,
  sponsor_request: BellRing,
  connection: UserPlus,
  profile_update: CheckCircle,
};

const DEFAULT_ICON = Bell;

function formatRelativeTime(isoString: string): string {
  const diffMs = Date.now() - toMs(isoString);
  // Guard against clock skew / future timestamps.
  if (diffMs < 0) return "Just now";
  const diffMins = Math.floor(diffMs / 60_000);
  const diffHours = Math.floor(diffMins / 60);
  const diffDays = Math.floor(diffHours / 24);
  if (diffMins < 1) return "Just now";
  if (diffMins < 60) return `${diffMins}m ago`;
  if (diffHours < 24) return `${diffHours}h ago`;
  if (diffDays < 7) return `${diffDays}d ago`;
  return formatServerDate(isoString);
}

/** Message rows arrive titled just "New Message": say who it's from. */
export function notificationTitle(
  n: Pick<BackendNotification, "TYPE" | "TITLE" | "RELATED_USER_NAME">,
): string {
  return (n.TYPE === "message" && n.RELATED_USER_NAME?.trim()) || n.TITLE;
}

/** Saved by the server, which puts "None" where a name is missing and keeps a
 * listing's web codes. A message is left exactly as they wrote it. */
export function notificationBody(
  n: Pick<BackendNotification, "TYPE" | "BODY">,
): string {
  if (n.TYPE === "message") return n.BODY;
  return listingTitle(n.BODY)
    .replace(/^None None\b/, "Someone")
    .replace(/^None (?=[A-Z])/, "")
    .replace(/^([^"]{1,60}?) None (?=[a-z])/, "$1 ");
}

type SectionKey = "today" | "yesterday" | "thisWeek" | "earlier";
const SECTION_LABELS: Record<SectionKey, string> = {
  today: "TODAY",
  yesterday: "YESTERDAY",
  thisWeek: "THIS WEEK",
  earlier: "EARLIER",
};

function bucketForDate(iso: string): SectionKey {
  const days = calendarDaysAgo(toMs(iso));
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  if (days <= 7) return "thisWeek";
  return "earlier";
}

export function NotificationsFeedView({
  onBack,
  onOpenConversation,
  onOpenTab,
  onOpenRelationship,
}: NotificationsFeedViewProps) {
  const [isRefreshing, setIsRefreshing] = useState(false);
  const doorRefresh = useDoorRefresh(isRefreshing);
  const [isMarkingAll, setIsMarkingAll] = useState(false);
  const [isClearingRead, setIsClearingRead] = useState(false);
  const showToast = useToastStore((state) => state.showToast);
  const queryClient = useQueryClient();

  // How many of the newest to keep loaded; grows as they scroll. Starts at
  // whatever the cache already holds, so reopening doesn't shorten the list.
  const [cachedCount] = useState(
    () =>
      queryClient.getQueryData<BackendNotification[]>(NOTIFICATIONS_QUERY_KEY)
        ?.length ?? 0,
  );
  const wantedRef = useRef(
    Math.max(1, Math.ceil(cachedCount / PAGE_SIZE)) * PAGE_SIZE,
  );
  // The last load filled its page, so there may be older ones behind it.
  const mayHaveMoreRef = useRef(cachedCount >= PAGE_SIZE);
  const [loadingMore, setLoadingMore] = useState(false);

  // Notifications list — cached so the screen paints instantly on re-entry.
  // refetchInterval replaces the old manual `?since=` polling: it re-pulls
  // the list every 20s (server is the source of truth for read/delete state).
  const {
    data,
    isPending: isLoading,
    error: errorObj,
    refetch,
  } = useQuery({
    queryKey: NOTIFICATIONS_QUERY_KEY,
    queryFn: async (): Promise<BackendNotification[]> => {
      try {
        const wanted = wantedRef.current;
        const rows = await fetchNewest(wanted);
        mayHaveMoreRef.current = rows.length >= wanted;
        return rows;
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : "Failed to load notifications";
        // 404 = endpoint not yet seeded / user has no notifications — empty.
        if (msg.includes("404") || msg.includes("Not found")) return [];
        throw err;
      }
    },
    refetchInterval: 20_000,
  });
  const notifications = useMemo(() => data ?? [], [data]);
  // Only when there's nothing to show: a failed background refresh keeps
  // the list that's already on screen.
  const error = !!errorObj && !data;

  const loadOlder = async () => {
    if (loadingMore || !mayHaveMoreRef.current) return;
    const before = wantedRef.current;
    wantedRef.current = before + PAGE_SIZE;
    setLoadingMore(true);
    const { isError } = await refetch();
    // Scrolling to the end again retries it.
    if (isError) wantedRef.current = before;
    setLoadingMore(false);
  };

  const { data: serverUnread, refetch: refetchUnread } = useQuery({
    queryKey: UNREAD_QUERY_KEY,
    queryFn: async () => (await getUnreadNotificationCount()).unread_count,
    refetchInterval: 20_000,
  });
  const patchUnread = useCallback(
    (change: (n: number) => number) =>
      queryClient.setQueryData<number>(UNREAD_QUERY_KEY, (n) =>
        n === undefined ? n : Math.max(0, change(n)),
      ),
    [queryClient],
  );

  // Optimistically patch the cached notifications list. Mirrors the previous
  // setNotifications((prev) => ...) calls; the updater shape is identical.
  const patchNotifications = useCallback(
    (updater: (prev: BackendNotification[]) => BackendNotification[]) => {
      queryClient.setQueryData<BackendNotification[]>(
        NOTIFICATIONS_QUERY_KEY,
        (prev) => updater(prev ?? []),
      );
    },
    [queryClient],
  );

  // Bump this counter every 30s so relative-time strings refresh on screen
  // without re-fetching from the server.
  const [, setTimeTick] = useState(0);
  useEffect(() => {
    const id = setInterval(() => setTimeTick((t) => t + 1), 30_000);
    return () => clearInterval(id);
  }, []);

  const handlePullToRefresh = useCallback(async () => {
    setIsRefreshing(true);
    try {
      await Promise.all([refetch(), refetchUnread()]);
    } finally {
      setIsRefreshing(false);
    }
  }, [refetch, refetchUnread]);

  const markOneRead = useCallback(
    async (notification: BackendNotification) => {
      if (notification.IS_READ) return;
      // Optimistic UI
      patchNotifications((prev) =>
        prev.map((n) =>
          n.NOTIFICATION_ID === notification.NOTIFICATION_ID
            ? { ...n, IS_READ: true }
            : n,
        ),
      );
      patchUnread((n) => n - 1);
      try {
        await markNotificationAsRead(notification.NOTIFICATION_ID);
        trackNotificationMarkedRead({
          notificationId: notification.NOTIFICATION_ID,
        });
      } catch (err) {
        // Revert on failure — the gesture/tap shouldn't lie about state
        patchNotifications((prev) =>
          prev.map((n) =>
            n.NOTIFICATION_ID === notification.NOTIFICATION_ID
              ? { ...n, IS_READ: false }
              : n,
          ),
        );
        patchUnread((n) => n + 1);
        console.warn(
          "[NotificationsFeedView] Failed to mark notification as read:",
          err,
        );
      }
    },
    [patchNotifications, patchUnread],
  );

  const handleMarkAllRead = async () => {
    if (isMarkingAll) return;
    setIsMarkingAll(true);
    try {
      await markAllNotificationsAsRead();
      patchNotifications((prev) => prev.map((n) => ({ ...n, IS_READ: true })));
      patchUnread(() => 0);
      trackAllNotificationsMarkedRead({ count: unreadCount });
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    } catch (err) {
      console.warn("[NotificationsFeedView] Failed to mark all read:", err);
      showToast("Failed to mark all as read. Please try again.", "error");
    } finally {
      setIsMarkingAll(false);
    }
  };

  // Deletes a single notification via DELETE /api/notifications/<id>/.
  // Optimistically removes from state — restores on failure so the row
  // doesn't lie about its existence.
  const handleDeleteNotification = useCallback(
    async (n: BackendNotification) => {
      const previous =
        queryClient.getQueryData<BackendNotification[]>(
          NOTIFICATIONS_QUERY_KEY,
        ) ?? [];
      patchNotifications((prev) =>
        prev.filter((row) => row.NOTIFICATION_ID !== n.NOTIFICATION_ID),
      );
      if (!n.IS_READ) patchUnread((count) => count - 1);
      try {
        await deleteNotification(n.NOTIFICATION_ID);
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      } catch (err) {
        console.warn("[NotificationsFeedView] Failed to delete:", err);
        queryClient.setQueryData(NOTIFICATIONS_QUERY_KEY, previous);
        if (!n.IS_READ) patchUnread((count) => count + 1);
        showToast("Couldn't delete that. Please try again.", "error");
      }
    },
    [patchNotifications, patchUnread, queryClient, showToast],
  );

  // Bulk-delete every notification that's already read.
  const handleClearRead = async () => {
    if (isClearingRead) return;
    setIsClearingRead(true);
    const previous =
      queryClient.getQueryData<BackendNotification[]>(NOTIFICATIONS_QUERY_KEY) ??
      [];
    // Optimistic — pull the read rows out immediately.
    patchNotifications((prev) => prev.filter((n) => !n.IS_READ));
    try {
      await clearReadNotifications();
      // Older ones move up into the space.
      refetch();
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    } catch (err) {
      console.warn("[NotificationsFeedView] Failed to clear read:", err);
      queryClient.setQueryData(NOTIFICATIONS_QUERY_KEY, previous);
      showToast("Couldn't clear read notifications.", "error");
    } finally {
      setIsClearingRead(false);
    }
  };

  /**
   * Tap: mark-read (if unread) + deep-link to the related surface.
   * Falls through to a tab switch when a specific target isn't available.
   */
  const handleNotificationPress = async (n: BackendNotification) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    trackNotificationTapped({
      notificationId: n.NOTIFICATION_ID,
      notificationType: n.TYPE,
    });
    // Kick off mark-read in the background; don't await — routing shouldn't wait.
    markOneRead(n);

    switch (n.TYPE) {
      case "message": {
        if (n.RELATED_CONVERSATION_ID) {
          onOpenConversation(n.RELATED_CONVERSATION_ID);
        } else {
          onOpenTab("messages");
        }
        return;
      }
      case "match":
      case "referral": {
        if (onOpenRelationship && n.RELATED_JOB_ID && n.RELATED_USER_ID) {
          onOpenRelationship(n.RELATED_JOB_ID, n.RELATED_USER_ID);
          return;
        }
        onOpenTab("matches");
        return;
      }
      case "sponsor_request": {
        // Sponsor requests surface in Matches' "Your Move" section (see
        // getSponsorRequests() in MatchesView) — same deep link as
        // match/referral.
        onOpenTab("matches");
        return;
      }
      case "job_like": {
        // An applicant liked the sponsor's job — they surface in Matches'
        // interested section, same place applicants land for the mirror
        // notification (profile_like). Used to open the Jobs tab, which
        // read as the wrong destination.
        onOpenTab("matches");
        return;
      }
      case "profile_like": {
        // Sponsor liked the applicant's profile without a match yet (§D) —
        // surfaces under Matches' "Interested in You" section.
        onOpenTab("matches");
        return;
      }
      case "waitlist": {
        // The role has its own card there, ready to connect. It usually
        // isn't in today's deck.
        onOpenTab("matches");
        return;
      }
      default: {
        // Unknown / connection / profile_update — no deep link target.
        // Mark-read already fired; stay on the list.
        return;
      }
    }
  };

  // Swipe-left → delete (PR #43). Backed by DELETE /api/notifications/<id>/.
  const handleSwipeCommit = useCallback(
    (n: BackendNotification) => {
      handleDeleteNotification(n);
    },
    [handleDeleteNotification],
  );

  const unreadCount = Math.max(
    serverUnread ?? 0,
    notifications.filter((n) => !n.IS_READ).length,
  );
  const hasUnread = unreadCount > 0;
  const hasRead = notifications.some((n) => n.IS_READ);

  /**
   * Group rows into time buckets, preserving newest-first ordering. Shaped
   * for SectionList directly (`title`/`data`) rather than the app's usual
   * `label`/`rows` naming, since that's the prop contract SectionList reads.
   */
  const sections = useMemo(() => {
    const buckets: Record<SectionKey, BackendNotification[]> = {
      today: [],
      yesterday: [],
      thisWeek: [],
      earlier: [],
    };
    for (const n of notifications) {
      buckets[bucketForDate(n.CREATED_AT)].push(n);
    }
    return (Object.keys(SECTION_LABELS) as SectionKey[])
      .filter((k) => buckets[k].length > 0)
      .map((k) => ({
        key: k,
        title: SECTION_LABELS[k],
        data: buckets[k],
      }));
  }, [notifications]);

  const listHeader = (
    <>
      {/* ── Header — flat, no card. Plain back arrow, large title, an
          unread-count subtitle, and one understated action pill. ── */}
      <View style={styles.header}>
        <TouchableOpacity
          onPress={onBack}
          activeOpacity={0.6}
          style={styles.backButton}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
          accessibilityRole="button"
          accessibilityLabel="Back"
        >
          <ArrowLeft color={Colors.ink} size={24} strokeWidth={2.5} />
        </TouchableOpacity>

        <View style={styles.headerRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.title}>
            Your <Text style={styles.titleEm}>notifications.</Text>
          </Text>
            <Text style={styles.subtitle}>
              {isLoading
                ? "Loading…"
                : unreadCount > 0
                  ? `${unreadCount} unread`
                  : "You're all caught up"}
            </Text>
          </View>

          {hasUnread ? (
            <TouchableOpacity
              accessibilityRole="button"
              onPress={handleMarkAllRead}
              disabled={isMarkingAll}
              activeOpacity={0.7}
              style={[styles.actionPill, isMarkingAll && { opacity: 0.4 }]}
            >
              <Text style={styles.actionPillText}>
                {isMarkingAll ? "Marking…" : "Mark all read"}
              </Text>
            </TouchableOpacity>
          ) : hasRead ? (
            <TouchableOpacity
              accessibilityRole="button"
              onPress={handleClearRead}
              disabled={isClearingRead}
              activeOpacity={0.7}
              style={[styles.actionPill, isClearingRead && { opacity: 0.4 }]}
            >
              <Text style={styles.actionPillText}>
                {isClearingRead ? "Clearing…" : "Clear read"}
              </Text>
            </TouchableOpacity>
          ) : null}
        </View>
      </View>

      {/* Loading state */}
      {isLoading && (
        <View style={styles.centeredState}>
          <View style={styles.stateIconCircle}>
            <Bell color={Colors.faint} size={28} strokeWidth={2} />
          </View>
          <Text
            style={{
              fontSize: 14,
              fontFamily: Fonts.sansSemiBold,
              color: Colors.faint,
              marginTop: 4,
            }}
          >
            Loading notifications…
          </Text>
        </View>
      )}

      {/* Error state */}
      {!isLoading && error && (
        <View style={styles.centeredState}>
          <View style={styles.stateIconCircle}>
            <Bell color={Colors.faint} size={28} strokeWidth={2} />
          </View>
          <Text style={styles.errorText}>Couldn&apos;t load notifications</Text>
          <TouchableOpacity
            accessibilityRole="button"
            onPress={() => refetch()}
            style={styles.retryButton}
            activeOpacity={0.8}
          >
            <RefreshCw color={Colors.paper} size={15} strokeWidth={2.5} />
            <Text style={styles.retryText}>Try again</Text>
          </TouchableOpacity>
        </View>
      )}

      {/* Empty state — user has no notifications at all */}
      {!isLoading && !error && notifications.length === 0 && (
        <View style={styles.emptyState}>
          <View style={styles.emptyDoor}>
            <EmptyDoor size={64} />
          </View>
          <Text style={styles.emptyStateTitle}>No notifications yet</Text>
          <Text style={styles.emptyStateText}>
            Matches, messages, and referral updates will show up here.
          </Text>
        </View>
      )}
    </>
  );

  return (
    <View style={styles.doorWrap}>
    <SectionList
      style={styles.container}
      onScroll={doorRefresh.onScroll}
      scrollEventThrottle={16}
      contentContainerStyle={styles.scrollContent}
      showsVerticalScrollIndicator={false}
      // Loading/error/empty already render their own state inside the
      // header; suppress the section rows entirely while any of those
      // apply so nothing double-renders.
      sections={isLoading || error || notifications.length === 0 ? [] : sections}
      keyExtractor={(item) => item.NOTIFICATION_ID}
      stickySectionHeadersEnabled={false}
      onEndReached={loadOlder}
      onEndReachedThreshold={0.5}
      ListFooterComponent={
        loadingMore ? (
          <ActivityIndicator color={Colors.muted} style={styles.loadingMore} />
        ) : null
      }
      ListHeaderComponent={listHeader}
      renderSectionHeader={({ section }) => (
        <Text
          style={[
            styles.sectionLabel,
            sections[0]?.key !== section.key && styles.sectionSpacer,
          ]}
        >
          {section.title}
        </Text>
      )}
      refreshControl={
        <DoorRefreshControl
          refreshing={isRefreshing}
          onRefresh={handlePullToRefresh}
          tintColor={Colors.ink}
        />
      }
      renderItem={({ item: notification, index: rowIdx }) => {
        const Icon = NOTIFICATION_ICON[notification.TYPE] ?? DEFAULT_ICON;
        const isUnread = !notification.IS_READ;

        // Backend (PR #43) supplies denormalized RELATED_* metadata when
        // present. Prefer the related user's avatar over the generic
        // type-icon; the icon falls back when no photo.
        const hasAvatar = !!notification.RELATED_USER_PHOTO_URL;
        const jobContext =
          [
            listingTitle(notification.RELATED_JOB_TITLE),
            listingTitle(notification.RELATED_JOB_COMPANY),
          ]
            .filter(Boolean)
            .join(" · ") || null;

        const row = (
          <TouchableOpacity
            activeOpacity={0.6}
            onPress={() => handleNotificationPress(notification)}
            style={[styles.row, isUnread ? styles.rowUnread : styles.rowRead]}
            accessibilityRole="button"
            accessibilityLabel={[
              isUnread ? "Unread" : "",
              notificationTitle(notification),
              notificationBody(notification),
              jobContext,
              formatRelativeTime(notification.CREATED_AT),
            ]
              .filter(Boolean)
              .join(", ")}
            // Deleting was swipe-only — no path for VoiceOver/Switch
            // Control/keyboard users, who can't perform a swipe gesture.
            // This exposes the exact same delete the swipe commits to
            // (handleSwipeCommit → handleDeleteNotification) as a named
            // accessibility action instead.
            accessibilityActions={[
              { name: "delete", label: "Delete notification" },
            ]}
            onAccessibilityAction={(event) => {
              if (event.nativeEvent.actionName === "delete") {
                handleSwipeCommit(notification);
              }
            }}
          >
            {/* Leading avatar or monochrome icon */}
            {hasAvatar ? (
              <Avatar
                photoUrl={notification.RELATED_USER_PHOTO_URL}
                name={notification.RELATED_USER_NAME}
                size={46}
                borderRadius={12}
              />
            ) : (
              <View style={styles.iconCircle}>
                <Icon color={Colors.ink} size={20} strokeWidth={2.3} />
              </View>
            )}

            {/* Text column */}
            <View style={styles.rowText}>
              <Text
                style={[styles.rowTitle, !isUnread && styles.rowTitleRead]}
                numberOfLines={1}
              >
                {notificationTitle(notification)}
              </Text>
              <Text style={styles.rowBody} numberOfLines={2}>
                {notificationBody(notification)}
              </Text>
              <View style={styles.rowMeta}>
                <Text style={styles.rowTime}>
                  {formatRelativeTime(notification.CREATED_AT)}
                </Text>
                {!!jobContext && (
                  <>
                    <View style={styles.metaDot} />
                    <Text style={styles.rowContext} numberOfLines={1}>
                      {jobContext}
                    </Text>
                  </>
                )}
              </View>
            </View>

            {/* Single unread signal — a small filled dot. */}
            {isUnread && <View style={styles.unreadDot} />}
          </TouchableOpacity>
        );

        return (
          <View style={styles.notificationsList}>
            <Animated.View
              entering={FadeInUp.delay(rowIdx * 40).duration(320)}
            >
              <ReanimatedSwipeable
                friction={2}
                rightThreshold={48}
                overshootRight={false}
                renderRightActions={() => (
                  <View style={styles.swipeActionContainer}>
                    <View style={styles.swipeActionDelete}>
                      <Trash2 color={Colors.paper} size={18} strokeWidth={2.5} />
                      <Text style={styles.swipeActionText}>Delete</Text>
                    </View>
                  </View>
                )}
                onSwipeableOpen={() => handleSwipeCommit(notification)}
              >
                {row}
              </ReanimatedSwipeable>
            </Animated.View>
          </View>
        );
      }}
    />
    <DoorRefreshIndicator state={doorRefresh} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.paper,
  },
  scrollContent: {
    paddingHorizontal: 20,
    paddingTop: 8,
    paddingBottom: 120,
  },

  // ── Header — flat, sits directly on the white background ──
  header: {
    marginBottom: 8,
  },
  backButton: {
    width: 32,
    height: 32,
    alignItems: "flex-start",
    justifyContent: "center",
    marginBottom: 12,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  title: {
    ...Type.title,
    fontSize: 30,
    lineHeight: 34,
    color: Colors.ink,
  },
  titleEm: { fontFamily: Fonts.serifItalic, color: Colors.muted },
  subtitle: {
    fontSize: 13,
    fontFamily: Fonts.sansSemiBold,
    color: Colors.muted,
    marginTop: 3,
  },
  actionPill: {
    backgroundColor: Colors.surface,
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 9,
  },
  actionPillText: {
    fontSize: 13,
    fontFamily: Fonts.sansBold,
    color: Colors.ink,
    letterSpacing: -0.1,
  },

  // ── States ──
  centeredState: {
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 80,
  },
  stateIconCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: Colors.surface,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 16,
  },
  errorText: {
    fontSize: 15,
    fontFamily: Fonts.sansBold,
    color: Colors.ink,
    marginBottom: 16,
    textAlign: "center",
  },
  retryButton: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    backgroundColor: Colors.ink,
    paddingHorizontal: 20,
    paddingVertical: 11,
    borderRadius: 999,
  },
  retryText: {
    fontSize: 14,
    fontFamily: Fonts.sansBold,
    color: Colors.paper,
  },

  loadingMore: { marginTop: 20 },

  // ── Section grouping ──
  sectionSpacer: {
    marginTop: 26,
  },
  sectionLabel: {
    fontSize: 12,
    fontFamily: Fonts.sansBold,
    color: Colors.muted,
    letterSpacing: 0.8,
    textTransform: "uppercase",
    marginBottom: 8,
    marginLeft: 4,
  },
  // Per-row wrapper — used to be `gap: 4` on a container of all of a
  // section's rows; SectionList renders each row in isolation (no shared
  // sibling container to apply flex `gap` to), so the same 4px breathing
  // room between rows is now a per-row marginBottom instead.
  notificationsList: {
    marginBottom: 4,
  },

  // ── Notification row — flat, no shadow. Unread rows lift via a subtle
  //    gray fill; read rows are transparent and recede. One signal. ──
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    paddingVertical: 14,
    paddingHorizontal: 14,
    borderRadius: 18,
  },
  // Unread lift — was #F5F6F8, a bluish gray that had become the only
  // off-palette color left in the app; #F4F4F5 is the system neutral.
  rowUnread: {
    backgroundColor: Colors.surface,
  },
  rowRead: {
    backgroundColor: "transparent",
  },
  // Square tiles — the house ID language.
  iconCircle: {
    width: 46,
    height: 46,
    borderRadius: 12,
    backgroundColor: Colors.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  rowText: {
    flex: 1,
    minWidth: 0,
  },
  rowTitle: {
    fontSize: 15,
    fontFamily: Fonts.sansBold,
    color: Colors.ink,
    letterSpacing: -0.2,
  },
  // Read rows soften the title so unread ones lead the eye.
  rowTitleRead: {
    fontFamily: Fonts.sansSemiBold,
    color: Colors.body,
  },
  rowBody: {
    fontSize: 13.5,
    fontFamily: Fonts.sansMedium,
    color: Colors.muted,
    lineHeight: 19,
    marginTop: 2,
  },
  rowMeta: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: 5,
  },
  rowTime: {
    fontSize: 12,
    fontFamily: Fonts.sansSemiBold,
    color: Colors.faint,
  },
  metaDot: {
    width: 3,
    height: 3,
    borderRadius: 1.5,
    backgroundColor: Colors.faint,
  },
  rowContext: {
    fontSize: 12,
    fontFamily: Fonts.sansSemiBold,
    color: Colors.faint,
    flexShrink: 1,
  },
  unreadDot: {
    width: 9,
    height: 9,
    borderRadius: 4.5,
    backgroundColor: Colors.ink,
  },

  // ── Swipe-to-delete ──
  swipeActionContainer: {
    justifyContent: "center",
    paddingLeft: 8,
  },
  swipeActionDelete: {
    backgroundColor: Colors.danger,
    borderRadius: 18,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    paddingHorizontal: 22,
    height: "100%",
    minWidth: 96,
  },
  swipeActionText: {
    color: Colors.paper,
    fontSize: 13,
    fontFamily: Fonts.sansBold,
    letterSpacing: 0.3,
  },

  doorWrap: { flex: 1 },
  // ── Empty state ──
  // The sealed B: nothing here yet (components/brand/DoorPieces).
  emptyDoor: { marginBottom: 16 },
  emptyState: {
    alignItems: "center",
    paddingVertical: 70,
  },
  // Below the serif's ~18px floor — system font, token color only.
  emptyStateTitle: {
    fontSize: 17,
    fontFamily: Fonts.sansBold,
    color: Colors.ink,
    letterSpacing: -0.3,
    marginBottom: 6,
  },
  emptyStateText: {
    fontSize: 14,
    fontFamily: Fonts.sansMedium,
    color: Colors.muted,
    textAlign: "center",
    lineHeight: 20,
    paddingHorizontal: 40,
  },
});
