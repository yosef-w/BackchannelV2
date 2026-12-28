import { listingTitle } from "@/utils/listingText";
import { toMs } from "@/utils/serverTime";
import type { PublicProfileUserData } from "@/types/profiles";
import { PageHeader } from "@/components/ui/PageHeader";
import {
    trackConversationOpened,
    trackMessageSent,
} from "@/lib/analytics/mixpanel";
import {
    getBasicProfile,
    sendMessage,
    WS_BASE_URL,
    type ConversationRow,
} from "@/lib/api";
import { useAuthStore } from "@/stores/useAuthStore";
import { Sentry } from "@/lib/sentry";
import { useToastStore } from "@/stores/useToastStore";
import { useUserProfileStore } from "@/stores/useUserProfileStore";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
    AppState,
    Keyboard,
    Pressable,
    ScrollView,
    StyleSheet,
    Text,
    TouchableOpacity,
    View,
} from "react-native";
import Animated, {
    FadeInDown,
    useAnimatedKeyboard,
    useAnimatedStyle,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { InboxList } from "./messages/InboxList";
import { InboxSection } from "./messages/InboxSection";
import { InboxEmpty, InboxError, InboxLoading } from "./messages/InboxStates";
import { ThreadScreen } from "./messages/ThreadScreen";
import {
    CONVERSATIONS_PAGE,
    fetchConversationRows,
} from "./messages/conversationPages";
import {
    describeSendFailure,
    loadThreadHistory,
    mergeHistory,
    mergeIncomingMessage,
    type ThreadMessage,
} from "./messages/threadMessages";
import { markThreadRead, readsSettled } from "./messages/threadRead";
import {
    matchesScreenKeys,
    parseSkillsField,
    referralsQuery,
    type Referral,
} from "./matches/matchesQueries";
import { useIsOffline } from "@/lib/network";
import { MessageCircle } from "@/components/ui/icons";
import { QuietAction } from "./matches/JobSheetKit";
import { Layout, useResponsive } from "@/lib/responsive";
import { Colors, Fonts, Spacing } from "@/constants/theme";


/** UI-shaped conversation, as transformConversation() produces from a raw
 * ConversationRow — the type every inbox/thread render site consumes. */
export interface Conversation {
  id: string;
  status: "ACTIVE" | "CLOSED";
  name: string;
  role: string;
  company: string;
  profileImageUrl: string | null;
  skills: string[];
  experience: string;
  otherParticipant: {
    id: string;
    name: string;
    profileImageUrl: string | null;
    /** A role they hold. Absent for applicants: the server only says what
     * they're looking for. */
    role?: string;
    company?: string;
    /** Applicants: the first role they want. */
    lookingFor?: string;
  };
  lastMessage?: {
    content: string;
    senderId: string;
    createdAt: string;
    isRead: boolean;
  };
  unreadCount: number;
  jobContext: {
    jobId: string;
    jobTitle: string;
    company: string;
    logoUrl?: string;
  };
  /** True when ACTIVE but no activity in 30+ days — buckets into the
   * "Hidden (30+ days inactive)" section instead of Active. */
  isHidden: boolean;
}

export type { ThreadMessage } from "./messages/threadMessages";

interface PendingSend {
  senderId: string;
  content: string;
  /** The server's id, once a socket has shown the message arrived. */
  deliveredId?: string;
}

interface MessagesViewProps {
  onThreadActiveChange?: (isThreadActive: boolean) => void;
  userType?: "applicant" | "sponsor";
  onShowPublicProfile?: (userData: PublicProfileUserData) => void;
  selectedConversationId?: string | null;
  onConversationChange?: (conversationId: string | null) => void;
  pendingJobId?: string | null;
  // Counterpart user id — when present, the auto-navigate effect picks the
  // conversation matching BOTH jobId AND otherParticipant.id, which is
  // required for sponsors with multiple matched applicants on the same job.
  pendingUserId?: string | null;
  onPendingJobConsumed?: () => void;
  // Deep-link target from a push notification tap — the conversation to open
  // directly (the push carries related_conversation_id). Consumed once opened.
  pendingConversationId?: string | null;
  onPendingConversationConsumed?: () => void;
  /**
   * Fired the first time this session that the user successfully sends a
   * message. Used by MainApp to trigger the push-notification permission
   * prompt at a moment the user has an obvious reason to want it, instead of
   * cold-asking on app open.
   */
  onFirstMessageSent?: () => void;
  /** A conversation's messages just loaded, so its "New Message"
   * notifications have been read too. */
  onConversationRead?: (conversationId: string) => void;
  /**
   * Referrals tab: replaces the inbox list with the caller's own list
   * (the merged Referrals list), while this component keeps owning
   * everything about conversations — the cached list, both sockets,
   * deep links, the thread, the iPad split. Omit for the classic inbox.
   */
  renderList?: (ctx: ConversationListContext) => React.ReactNode;
  /** Referrals tab: pin the referral status strip in every thread. */
  showReferralStatus?: boolean;
  /** Open the check-in sheet, focused on one referral when given. */
  onOpenCheckIn?: (referralId?: string) => void;
}

/** What MessagesView hands a custom list (renderList). */
export interface ConversationListContext {
  conversations: Conversation[];
  conversationsLoading: boolean;
  conversationsError: string | null;
  selectedConversationId: string | null;
  onSelect: (conversationId: string) => void;
  refresh: () => Promise<unknown>;
  hasMore: boolean;
  loadingMore: boolean;
  loadMore: () => void;
}

/** How long after a live message the server is told it was read. */
const READ_DELAY_MS = 1500;

export function MessagesView({
  onThreadActiveChange,
  userType = "sponsor",
  onShowPublicProfile,
  selectedConversationId: externalSelectedConversationId,
  onConversationChange,
  pendingJobId,
  pendingUserId,
  onPendingJobConsumed,
  pendingConversationId,
  onPendingConversationConsumed,
  onFirstMessageSent,
  onConversationRead,
  renderList,
  showReferralStatus = false,
  onOpenCheckIn,
}: MessagesViewProps) {
  // Who we are decides which participant is "the other person", and keys the
  // conversations query. The profile store has it from sign-in, so the cached
  // list paints on the very first render (the tabs unmount on blur). It has
  // nothing after a cold start whose profile load failed; then ask directly,
  // and use whichever answers first.
  const storeUserId = useUserProfileStore((state) => state.userId);
  const {
    data: fetchedUserId,
    error: userIdError,
    refetch: refetchUserId,
  } = useQuery({
    queryKey: ["currentUserId"],
    enabled: !storeUserId,
    refetchOnWindowFocus: false, // the AppState listener below does it
    queryFn: async () => (await getBasicProfile()).USER_ID,
  });
  const currentUserId = storeUserId ?? fetchedUserId ?? null;
  const showToast = useToastStore((state) => state.showToast);
  const queryClient = useQueryClient();

  const [selectedConversation, setSelectedConversation] = useState<
    string | null
  >(externalSelectedConversationId ?? null);
  // Follow the shell when IT changes the selection while this tab is already
  // on screen (a notification that leads to the list closes the thread). Our
  // own selections report up through onConversationChange, so by the time
  // they come back here they already match. Declared before the pending-*
  // effects below so that a thread being opened wins.
  useEffect(() => {
    setSelectedConversation(externalSelectedConversationId ?? null);
  }, [externalSelectedConversationId]);
  const scrollViewRef = useRef<ScrollView>(null);
  const insets = useSafeAreaInsets();
  const keyboard = useAnimatedKeyboard();
  // Master-detail on wide screens (iPad mini portrait, ~744pt, and up) —
  // see the render branch near the bottom of this component. `isSplit`
  // re-derives live from useWindowDimensions, so rotating into/out of a
  // Split View width mid-session switches layouts without a remount.
  const { isSplit } = useResponsive();

  // Real data state
  const [hasMoreConversations, setHasMoreConversations] = useState(false);

  // Conversations list — backed by React Query so it survives tab switches and
  // paints instantly on re-entry. staleTime: Infinity + refetchOnWindowFocus:
  // false means React Query doesn't auto-refetch behind the live inbox
  // WebSocket. The socket only lives while this tab is on screen, so every
  // return refetches once (refetchOnMount) to pick up what arrived meanwhile.
  // While here, the socket and pagination keep the cached list current through
  // the `setConversations` shim below, which has the exact signature of a
  // useState setter so every existing call site (WS updates, pagination,
  // mark-read/closed) is unchanged. Explicit refreshes go through
  // refreshConversations() → refetchConversations().
  const {
    data: conversations = [],
    isLoading: conversationsQueryLoading,
    isFetching: conversationsFetching,
    error: conversationsErrorObj,
    refetch: refetchConversations,
  } = useQuery({
    queryKey: ["conversations", "list", currentUserId],
    enabled: !!currentUserId,
    staleTime: Infinity,
    refetchOnMount: "always",
    refetchOnWindowFocus: false,
    queryFn: async (): Promise<Conversation[]> => {
      try {
        // Any REFETCH of this query (React Query's own retry, the inbox
        // socket's reconnect-triggered refreshConversations, or the
        // AppState foreground listener below) used to always re-fetch just
        // the first page and replace the cache outright — silently
        // truncating anyone who had paginated further via "Load more" back
        // down to 20. Re-fetching at least as many rows as are already
        // cached keeps every one of those refetch triggers from discarding
        // pages the user already loaded; a first load (nothing cached yet)
        // still asks for the normal page size.
        const alreadyLoaded =
          queryClient.getQueryData<Conversation[]>([
            "conversations",
            "list",
            currentUserId,
          ])?.length ?? 0;
        await readsSettled();
        const { rows, hasMore } = await fetchConversationRows(
          0,
          Math.max(CONVERSATIONS_PAGE, alreadyLoaded),
        );
        setHasMoreConversations(hasMore);
        // The open thread is being read right now: a list requested just
        // before its history loaded can still call it unread.
        return rows.map(transformConversation).map((c) =>
          c.id === selectedConversationRef.current && c.unreadCount > 0
            ? { ...c, unreadCount: 0 }
            : c,
        );
      } catch (err) {
        const errorMessage =
          err instanceof Error ? err.message : "Failed to fetch conversations";
        // 404 = endpoint not available yet or no conversations — empty state.
        if (errorMessage.includes("Not found") || errorMessage.includes("404"))
          return [];
        throw err;
      }
    },
  });
  // Until the user id resolves we're still "loading", unless asking for it
  // failed; after that, follow the query's first-load state only —
  // background refetches keep `conversations` visible (no flash).
  const conversationsLoading = currentUserId
    ? conversationsQueryLoading
    : !userIdError;
  const loadError = currentUserId ? conversationsErrorObj : userIdError;
  const conversationsError =
    loadError instanceof Error ? loadError.message : null;

  // Shim with the exact (value | updater) signature of a useState setter, so
  // every existing setConversations(...) call site works unchanged while the
  // list actually lives in the React Query cache.
  const setConversations = useCallback(
    (next: Conversation[] | ((prev: Conversation[]) => Conversation[])) => {
      queryClient.setQueryData<Conversation[]>(
        ["conversations", "list", currentUserId],
        (prev) =>
          typeof next === "function"
            ? (next as (p: Conversation[]) => Conversation[])(prev ?? [])
            : next,
      );
    },
    [queryClient, currentUserId],
  );
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  // Inbox grouping: which participant-groups are expanded (keyed by the
  // other participant's user id). Multi-thread people collapse into one row;
  // tapping expands their per-role sub-threads.
  const [expandedGroups, setExpandedGroups] = useState<Set<string>>(new Set());

  const [messages, setMessages] = useState<ThreadMessage[]>([]);
  const [messagesLoading, setMessagesLoading] = useState(false);
  const [messagesError, setMessagesError] = useState<string | null>(null);
  // Bumped by the thread's "Try again" to rerun the history fetch.
  const [historyAttempt, setHistoryAttempt] = useState(0);

  // Conversations with a send on its way. Per conversation, so a slow one
  // doesn't block the others. The state is for rendering; the ref also holds
  // what the sockets have confirmed since.
  const [sendingIn, setSendingIn] = useState<Set<string>>(new Set());
  const sendsRef = useRef(new Map<string, PendingSend>());
  /** Our own message came back over a socket: it arrived, even if the reply
   * to the send itself never does. */
  const noteDelivered = (
    conversationId: string,
    data: { message_id?: string; sender_user_id: string; body: string },
  ) => {
    const send = sendsRef.current.get(conversationId);
    if (
      send &&
      data.message_id &&
      String(data.sender_user_id) === send.senderId &&
      data.body === send.content
    ) {
      send.deliveredId ??= data.message_id;
    }
  };

  // Which applicant and role pairs are already referred. Read from the same
  // cache as the list, so withdrawing there shows up here too.
  const { data: referrals } = useQuery({
    ...referralsQuery(userType),
    enabled: userType === "sponsor",
  });
  const referredKeys = useMemo(
    () =>
      new Set(
        (referrals ?? [])
          .filter((r) => r.status === "REFERRED")
          .map((r) => `${r.applicantUserId}:${r.jobId}`),
      ),
    [referrals],
  );
  // Just referred here, until the refetched list has it.
  const [justReferred, setJustReferred] = useState<Set<string>>(new Set());
  useEffect(() => {
    setJustReferred((prev) => {
      const waiting = [...prev].filter((key) => !referredKeys.has(key));
      return waiting.length === prev.size ? prev : new Set(waiting);
    });
  }, [referredKeys]);
  const referredSet = useMemo(
    () => new Set([...referredKeys, ...justReferred]),
    [referredKeys, justReferred],
  );

  // Refs mirror state for use inside the long-lived inbox WebSocket handler,
  // which is created once and must read the *current* values without the
  // socket reconnecting every time selection or the list changes.
  const selectedConversationRef = useRef<string | null>(selectedConversation);
  const conversationsRef = useRef<Conversation[]>(conversations);
  const currentUserIdRef = useRef(currentUserId);
  const prevSelectedRef = useRef<string | null>(selectedConversation);
  // How many messages were already in the thread the moment it was opened —
  // only messages at or past this index get the entering fade (see the
  // render below). Without this, opening a 100-message history staggered
  // every bubble in at `index * 50`ms, so the user watched ~5 seconds of
  // messages they'd already read fade in one by one.
  const initialMessageCountRef = useRef(0);
  useEffect(() => {
    selectedConversationRef.current = selectedConversation;
  }, [selectedConversation]);
  useEffect(() => {
    conversationsRef.current = conversations;
  }, [conversations]);
  useEffect(() => {
    currentUserIdRef.current = currentUserId;
  }, [currentUserId]);

  // (Initial fetch is handled by the conversations useQuery above, which runs
  // automatically once `currentUserId` is set — no manual effect needed.)

  // Build a transformed conversation object from raw API response (shared by initial fetch + load more)
  const transformConversation = (c: ConversationRow): Conversation => {
    const isCurrentUserApplicant = c.APPLICANT_USER_ID === currentUserId;
    const otherPersonFirstName = isCurrentUserApplicant
      ? c.SPONSOR_FIRST_NAME
      : c.APPLICANT_FIRST_NAME;
    const otherPersonLastName = isCurrentUserApplicant
      ? c.SPONSOR_LAST_NAME
      : c.APPLICANT_LAST_NAME;
    const otherPersonPhoto = isCurrentUserApplicant
      ? c.SPONSOR_PHOTO_URL
      : c.APPLICANT_PHOTO_URL;
    const otherPersonId = isCurrentUserApplicant
      ? c.SPONSOR_USER_ID
      : c.APPLICANT_USER_ID;
    const otherPersonRole = isCurrentUserApplicant ? c.SPONSOR_JOB_TITLE : "";
    const otherPersonCompany = isCurrentUserApplicant ? c.SPONSOR_COMPANY : "";
    return {
      id: c.CONVERSATION_ID,
      // Backend returns 'ACTIVE' or 'CLOSED' (closed = unmatched).
      status: (c.STATUS as "ACTIVE" | "CLOSED") || "ACTIVE",
      name:
        `${otherPersonFirstName || ""} ${otherPersonLastName || ""}`.trim() ||
        "Unknown",
      role: otherPersonRole || "",
      // Theirs, not the job's: the profile screen shows it as where they work.
      company: otherPersonCompany || "",
      profileImageUrl: otherPersonPhoto,
      // GET /api/messages/conversations/ doesn't return SKILLS or
      // YEARS_EXPERIENCE — this was reading fields that don't exist on the
      // response, always silently falling through to these defaults.
      // getConversationStarters() and the referral flow's Key Skills
      // section both already degrade gracefully to an empty list.
      skills: [],
      experience: "N/A",
      otherParticipant: {
        id: otherPersonId,
        name:
          `${otherPersonFirstName || ""} ${otherPersonLastName || ""}`.trim() ||
          "Unknown",
        profileImageUrl: otherPersonPhoto,
        role: otherPersonRole || undefined,
        company: otherPersonCompany || undefined,
        lookingFor: isCurrentUserApplicant
          ? undefined
          : parseSkillsField(c.APPLICANT_POSITIONS)[0],
      },
      lastMessage: c.LAST_BODY
        ? {
            content: c.LAST_BODY,
            senderId: "",
            createdAt: c.LAST_AT || new Date().toISOString(),
            isRead: true,
          }
        : undefined,
      unreadCount:
        (isCurrentUserApplicant && c.APPLICANT_HAS_UNREAD) ||
        (!isCurrentUserApplicant && c.SPONSOR_HAS_UNREAD)
          ? 1
          : 0,
      jobContext: {
        jobId: c.JOB_ID,
        jobTitle: listingTitle(c.TITLE),
        company: listingTitle(c.COMPANY),
        // Forward-compat — /api/messages/conversations/ doesn't currently
        // join LOGO_URL onto the row. Pull whichever naming surfaces if
        // backend adds it later; otherwise stays undefined and downstream
        // CompanyLogo components fall back to the company initial.
        logoUrl: c.LOGO_URL || c.logo_url || undefined,
      },
      // "Hidden (30+ days inactive)" — a thread with no activity in 30+
      // days buckets out of Active. Previously this field was declared as
      // a filter target (see activeConversations/hiddenConversations below)
      // but never actually set here, so the Hidden section was permanently
      // empty; typing this transform's output surfaced the gap.
      isHidden: (() => {
        const lastActivityMs = toMs(c.LAST_AT);
        if (!lastActivityMs) return false;
        const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;
        return Date.now() - lastActivityMs > THIRTY_DAYS_MS;
      })(),
    };
  };

  // Re-fetch the conversation list. Used by background refreshers (the inbox
  // socket, returning to the list from a thread). React Query keeps the
  // previous list visible during the refetch and on error, so the update is
  // inherently flash-free and a transient network error never wipes a good
  // list — the `silent` param is kept for call-site compatibility but is no
  // longer needed.
  const refreshConversations = async (_silent = false) => {
    // No id yet: getting one starts the list by itself.
    if (!currentUserId) await refetchUserId();
    else await refetchConversations();
  };

  // Back online: nothing else retries a first load that failed (the socket
  // only refreshes after it has connected once).
  const offline = useIsOffline();
  const wasOfflineRef = useRef(false);
  useEffect(() => {
    if (wasOfflineRef.current && !offline) refreshConversations(true);
    wasOfflineRef.current = offline;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [offline]);

  // Freshness on foreground, independent of the inbox WebSocket's own
  // reconnect logic. That logic only refreshes once ITS onclose/reconnect
  // cycle actually fires — but backgrounding the app can suspend the socket
  // (and the JS timers driving its reconnect backoff) without ever
  // delivering a close event, so returning to the app could otherwise sit
  // on an arbitrarily stale conversations list/unread badges until the
  // socket layer eventually notices on its own. staleTime: Infinity on the
  // query means nothing else would trigger a refetch either. This is a
  // second, independent trigger that doesn't depend on the socket noticing
  // anything at all. (The queryFn above re-fetches at least as many rows as
  // are already cached specifically so THIS firing on every trivial
  // foreground — control center, a permission dialog, a phone call — can't
  // silently truncate anyone who had paginated past the first page.)
  useEffect(() => {
    const sub = AppState.addEventListener("change", (nextState) => {
      if (nextState === "active") {
        refreshConversations(true);
      }
    });
    return () => sub.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUserId]);

  // Set when a "load more" failed or brought nothing new, so the searches
  // below stop instead of asking for the same page forever.
  const loadMoreStalledRef = useRef(false);
  const loadMoreConversations = async () => {
    if (isLoadingMore || !hasMoreConversations) return;
    loadMoreStalledRef.current = false;
    try {
      setIsLoadingMore(true);
      const { rows, hasMore } = await fetchConversationRows(
        conversations.length,
        CONVERSATIONS_PAGE,
      );
      setHasMoreConversations(hasMore);
      // Pages shift when a new message reorders the list: skip repeats.
      const known = new Set(conversationsRef.current.map((c) => c.id));
      const more = rows
        .map((conv) => transformConversation(conv))
        .filter((c) => !known.has(c.id));
      if (more.length === 0) loadMoreStalledRef.current = true;
      setConversations((prev) => [...prev, ...more]);
    } catch (err) {
      loadMoreStalledRef.current = true;
      console.warn("[MessagesView] Failed to load more conversations:", err);
    } finally {
      setIsLoadingMore(false);
    }
  };
  // Per-conversation chat WebSocket, with the same exponential-backoff
  // reconnect the inbox socket below already used — previously a dropped
  // connection mid-thread just went quiet with no retry until the user
  // manually backed out and reopened the conversation. Whenever it opens
  // after a gap, we also pull the latest history and merge it in
  // (mergeHistory) rather than replacing the list, so an optimistic message
  // still in flight survives.
  useEffect(() => {
    if (!selectedConversation) {
      return;
    }

    let ws: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let cancelled = false;
    let attempt = 0;
    // Messages could have been missed: between the first history answer and
    // the first connection, in a drop, or in the background.
    let missedSome = true;
    let foreground =
      AppState.currentState !== "background" &&
      AppState.currentState !== "inactive";

    // A message read live is still unread on the server until it's told so.
    // Only for messages that arrived in this thread while it was on screen,
    // and at most once per READ_DELAY_MS in a busy chat.
    let owesRead = false;
    let readTimer: ReturnType<typeof setTimeout> | null = null;
    const sendRead = () => {
      if (readTimer) clearTimeout(readTimer);
      readTimer = null;
      if (!owesRead || !foreground) return;
      owesRead = false;
      markThreadRead(selectedConversation).catch(() => {
        owesRead = true; // with the next message, or on the way out
      });
    };
    const scheduleRead = () => {
      if (!owesRead || !foreground || readTimer) return;
      readTimer = setTimeout(sendRead, READ_DELAY_MS);
    };

    const catchUpHistory = async () => {
      const owed = owesRead;
      owesRead = false; // loading the history marks it read
      try {
        const history = await loadThreadHistory(
          selectedConversation,
          () => cancelled,
        );
        if (cancelled) return;
        setMessages((prev) => mergeHistory(prev, history));
        setMessagesError(null); // the first load may have failed offline
        onConversationRead?.(selectedConversation);
      } catch (err) {
        owesRead ||= owed;
        missedSome = true;
        console.warn("[MessagesView] Reconnect catch-up fetch failed:", err);
      }
    };

    const connect = () => {
      if (cancelled) return;
      const accessToken = useAuthStore.getState().accessToken;
      if (!accessToken) return;

      let socket: WebSocket;
      try {
        // Connect to WebSocket for real-time messages. Built from the same
        // env-configured API host as every REST call (see WS_BASE_URL) so
        // switching environments doesn't require a second hardcoded URL.
        // The JWT travels in the Sec-WebSocket-Protocol header ("bearer",
        // token), never in the URL, so it can't land in proxy access logs.
        const wsUrl = `${WS_BASE_URL}/ws/chat/${selectedConversation}/`;
        socket = new WebSocket(wsUrl, ["bearer", accessToken]);
        ws = socket;
      } catch (err) {
        console.warn("[MessagesView] Failed to connect to WebSocket:", err);
        missedSome = true;
        scheduleReconnect();
        return;
      }

      socket.onopen = () => {
        attempt = 0;
        console.log("[MessagesView] WebSocket connected");
        if (cancelled || ws !== socket) return;
        if (missedSome) {
          missedSome = false;
          catchUpHistory();
        }
      };

      socket.onmessage = (event) => {
        if (cancelled || ws !== socket) return;
        try {
          const data = JSON.parse(event.data);
          console.log("[MessagesView] WebSocket message received:", data);

          if (data.type === "chat.message") {
            const newMessage = {
              id: data.message_id,
              serverId: data.message_id,
              senderId: data.sender_user_id,
              content: data.body,
              messageType: "text" as const,
              isRead: true,
              createdAt: data.created_at,
            };

            setMessages((prev) => mergeIncomingMessage(prev, newMessage));
            if (
              String(data.sender_user_id) === String(currentUserIdRef.current)
            ) {
              noteDelivered(selectedConversation, data);
            } else {
              owesRead = true;
              scheduleRead();
            }

            // Keep the inbox list's last-message preview in sync so the
            // conversation row updates live instead of going stale until
            // the list is refetched (e.g. on a tab switch).
            setConversations((prev) =>
              prev.map((c) =>
                c.id === selectedConversation
                  ? {
                      ...c,
                      lastMessage: {
                        content: newMessage.content,
                        senderId: newMessage.senderId,
                        createdAt: newMessage.createdAt,
                        isRead: true,
                      },
                    }
                  : c,
              ),
            );

            // Scroll to bottom when new message arrives
            setTimeout(() => scrollToBottom(true), 100);
          } else if (data.type === "error") {
            console.warn("[MessagesView] WebSocket error:", data.message);
          }
        } catch (err) {
          // Backend contract drift, not a transient network issue — the
          // socket stays open and simply drops this message with nothing
          // but a stripped console.warn (see babel.config.js) to show it
          // ever happened.
          console.warn(
            "[MessagesView] Failed to parse WebSocket message:",
            err,
          );
          Sentry.captureException(err, {
            tags: { flow: "chat_ws_bad_payload" },
          });
        }
      };

      socket.onerror = () => {
        // `onclose` fires right after and handles reconnect.
      };

      socket.onclose = (event) => {
        console.log(
          "[MessagesView] WebSocket closed:",
          event.code,
          event.reason,
        );
        // Closed on purpose (left the thread or the app), or already
        // replaced by a newer socket.
        if (cancelled || ws !== socket) return;
        ws = null;
        missedSome = true;
        // 4001 = bad token, 4003 = forbidden — don't hammer reconnect on an
        // auth failure that won't fix itself.
        if (event.code === 4001 || event.code === 4003) {
          console.warn(
            `[MessagesView] WebSocket rejected: ${event.code}`,
          );
          // Reconnect deliberately stops here, so from this point on the
          // thread just looks dead to the user — nothing else in the app
          // surfaces that the socket was rejected, and console.warn alone
          // is stripped in release builds.
          Sentry.captureException(
            new Error(`Chat WebSocket rejected: ${event.code}`),
            { tags: { flow: "chat_ws_auth_reject" } },
          );
          return;
        }
        scheduleReconnect();
      };
    };

    const scheduleReconnect = () => {
      if (cancelled) return;
      attempt += 1;
      // Exponential backoff, capped at 30s.
      const delay = Math.min(30000, 1000 * 2 ** attempt);
      reconnectTimer = setTimeout(connect, delay);
    };

    connect();

    // While this socket is open the server counts the person as reading the
    // thread and sends no push. iOS suspends the app without closing it, so
    // a reply just after locking the phone never notified anyone. Close it
    // on the way out; reconnect and catch up on the way back.
    const appStateSub = AppState.addEventListener("change", (state) => {
      foreground = state === "active";
      if (foreground && ws) scheduleRead();
      if (state === "background") {
        if (reconnectTimer) clearTimeout(reconnectTimer);
        reconnectTimer = null;
        const open = ws;
        ws = null;
        missedSome = true;
        open?.close();
      } else if (state === "active" && !ws) {
        if (reconnectTimer) clearTimeout(reconnectTimer);
        reconnectTimer = null;
        attempt = 0;
        connect();
      }
    });

    return () => {
      // Leaving: say so now, before the list is fetched again.
      sendRead();
      cancelled = true;
      appStateSub.remove();
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (ws) {
        console.log("[MessagesView] Closing WebSocket connection");
        ws.close();
      }
    };
  }, [selectedConversation]);

  // ── Inbox-wide live updates ────────────────────────────────────────────
  // A single per-user WebSocket (ws/inbox/) kept open the whole time the
  // Messages tab is mounted. The backend pushes an `inbox.update` event
  // whenever ANY of this user's conversations gets a new message, so the
  // conversation-list previews stay live — even for threads that aren't
  // open. The per-conversation chat socket above only covers the thread
  // currently being viewed.
  //
  // Until the backend ships the `ws/inbox/` route (see §11 in
  // docs/BACKEND_CHANGES_NEEDED.md) the connection just fails and retries
  // quietly — the inbox still works via the on-mount fetch, the in-thread
  // message mirroring, and the refetch-on-return fallback below.
  useEffect(() => {
    if (!currentUserId) return;

    let ws: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let cancelled = false;
    let attempt = 0;
    let hasConnectedOnce = false;

    // Inbox socket wire format for message events; conversation_id is
    // re-checked below since malformed frames shouldn't touch state.
    const applyInboxUpdate = (data: {
      conversation_id?: string;
      message_id?: string;
      sender_user_id: string;
      body: string;
      created_at: string;
    }) => {
      const convId = data.conversation_id;
      if (!convId) return;
      noteDelivered(convId, data);

      // Message landed in a conversation not in our list yet (e.g. a
      // brand-new match's first message) — pull the fresh list instead.
      if (!conversationsRef.current.some((c) => c.id === convId)) {
        refreshConversations(true);
        return;
      }

      const isFromMe = String(data.sender_user_id) === String(currentUserId);
      const isOpen = selectedConversationRef.current === convId;
      setConversations((prev) =>
        prev.map((c) =>
          c.id === convId
            ? {
                ...c,
                lastMessage: {
                  content: data.body,
                  senderId: data.sender_user_id,
                  createdAt: data.created_at,
                  isRead: true,
                },
                // Flag unread only when it's from the other person and we're
                // not already looking at that thread.
                unreadCount: !isFromMe && !isOpen ? 1 : c.unreadCount,
              }
            : c,
        ),
      );
    };

    const connect = () => {
      if (cancelled) return;
      const accessToken = useAuthStore.getState().accessToken;
      if (!accessToken) return;

      try {
        // Same env-configured host as the per-conversation socket above —
        // see WS_BASE_URL.
        const wsUrl = `${WS_BASE_URL}/ws/inbox/`;
        ws = new WebSocket(wsUrl, ["bearer", accessToken]);
      } catch (err) {
        console.warn("[MessagesView] Inbox WebSocket failed to open:", err);
        scheduleReconnect();
        return;
      }

      ws.onopen = () => {
        attempt = 0;
        // After a reconnect, refetch to catch anything missed while down.
        if (hasConnectedOnce) refreshConversations(true);
        hasConnectedOnce = true;
        console.log("[MessagesView] Inbox WebSocket connected");
      };

      ws.onmessage = (event) => {
        try {
          const data = JSON.parse(event.data);
          if (data.type === "inbox.update") applyInboxUpdate(data);
        } catch (err) {
          console.warn("[MessagesView] Bad inbox WebSocket payload:", err);
          Sentry.captureException(err, {
            tags: { flow: "inbox_ws_bad_payload" },
          });
        }
      };

      ws.onerror = () => {
        // `onclose` fires right after and handles reconnect.
      };

      ws.onclose = (event) => {
        if (cancelled) return;
        // 4001 = bad token, 4003 = forbidden — don't hammer reconnect on
        // an auth failure that won't fix itself.
        if (event.code === 4001 || event.code === 4003) {
          console.warn("[MessagesView] Inbox WebSocket rejected:", event.code);
          // Stops reconnecting here, so unread counts/new-message previews
          // just silently go stale — worth knowing, since nothing else in
          // the app surfaces that this happened.
          Sentry.captureException(
            new Error(`Inbox WebSocket rejected: ${event.code}`),
            { tags: { flow: "inbox_ws_auth_reject" } },
          );
          return;
        }
        scheduleReconnect();
      };
    };

    const scheduleReconnect = () => {
      if (cancelled) return;
      attempt += 1;
      // Exponential backoff, capped at 30s.
      const delay = Math.min(30000, 1000 * 2 ** attempt);
      reconnectTimer = setTimeout(connect, delay);
    };

    connect();

    return () => {
      cancelled = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      if (ws) ws.close();
    };
  }, [currentUserId]);

  // Fetch messages when conversation is selected
  useEffect(() => {
    // Reset immediately on every conversation change (including to null) so
    // a stale count from the previous thread can't briefly apply while the
    // new one's history is still loading.
    initialMessageCountRef.current = 0;

    // Switched to another thread (or left) before this one's history
    // landed: drop it, or it would show up in the wrong conversation.
    let cancelled = false;
    setMessages([]);
    setMessagesError(null);

    const fetchMessages = async () => {
      if (!selectedConversation) {
        setMessagesLoading(false);
        return;
      }

      try {
        setMessagesLoading(true);
        const history = await loadThreadHistory(
          selectedConversation,
          () => cancelled,
        );
        if (cancelled) return;

        // Merged, not replaced: a message sent or received while this was
        // loading is already on screen.
        setMessages((prev) => mergeHistory(prev, history));
        initialMessageCountRef.current = history.length;

        // The history fetch is also the backend's "mark read" — it clears
        // the caller's unread flag on the conversation. Mirror that in the
        // cached list so the list and the tab badge clear the moment the
        // thread is opened.
        setConversations((prev) =>
          prev.map((c) =>
            c.id === selectedConversation && (c.unreadCount ?? 0) > 0
              ? { ...c, unreadCount: 0 }
              : c,
          ),
        );
        onConversationRead?.(selectedConversation);
      } catch (err) {
        if (cancelled) return;
        console.warn("[MessagesView] Failed to fetch messages:", err);
        // A fixed, friendly string — ThreadScreen renders this verbatim as
        // user-facing copy with no length cap, so it must never be the raw
        // backend/network error text (which could be arbitrarily long,
        // technical, or just ugly).
        setMessagesError("We couldn't load this conversation. Please try again.");
      } finally {
        if (!cancelled) setMessagesLoading(false);
      }
    };

    // Initial fetch only; WebSocket handles live updates and removes flicker
    fetchMessages();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedConversation, historyAttempt]);

  const handleConversationSelect = (conversationId: string | null) => {
    setSelectedConversation(conversationId);
    if (onConversationChange) {
      onConversationChange(conversationId ?? null);
    }
    if (conversationId) {
      const conv = conversations.find((c) => c.id === conversationId);
      trackConversationOpened({
        conversationId,
        unreadCount: conv?.unreadCount,
      });
    }
  };

  // Auto-navigate to a conversation thread when coming from Matches tab via
  // pendingJobId. When `pendingUserId` is also supplied (matches list cards
  // pass it now), match on BOTH jobId AND counterpart user id — necessary
  // because a sponsor with multiple matched applicants on the same job has
  // multiple conversations sharing that jobId, and find()-by-jobId-alone
  // would always pick the first one. Falls back to jobId-only when no
  // user hint is provided (older call sites that don't disambiguate).
  //
  // Not in the loaded list yet (a match made seconds ago — the list never
  // auto-refetches — or an older thread past the first page)? Refetch once,
  // then page through what's left, and only then say we couldn't open it.
  // It used to just sit silently, which read as a dead button.
  // Bumped when a search's refetch settles, to take its next step: a refetch
  // that brings back the same list doesn't always render again by itself.
  const [searchTick, setSearchTick] = useState(0);
  const pendingSearchRef = useRef<{ key: string; refetched: boolean } | null>(
    null,
  );
  useEffect(() => {
    if (!pendingJobId) {
      pendingSearchRef.current = null;
      return;
    }
    // Still finding out who we are (an offline start): keep it for later.
    if (!currentUserId || conversationsLoading) return;
    const conv = pendingUserId
      ? conversations.find(
          (c) =>
            c.jobContext?.jobId === pendingJobId &&
            c.otherParticipant?.id === pendingUserId,
        )
      : conversations.find((c) => c.jobContext?.jobId === pendingJobId);
    if (conv) {
      pendingSearchRef.current = null;
      handleConversationSelect(conv.id);
      onPendingJobConsumed?.();
      return;
    }
    if (conversationsFetching || isLoadingMore) return;
    const key = `${pendingJobId}|${pendingUserId ?? ""}`;
    if (pendingSearchRef.current?.key !== key) {
      pendingSearchRef.current = { key, refetched: false };
    }
    const search = pendingSearchRef.current;
    if (!search.refetched) {
      search.refetched = true;
      loadMoreStalledRef.current = false;
      refreshConversations(true).finally(() => setSearchTick((n) => n + 1));
      return;
    }
    if (hasMoreConversations && !loadMoreStalledRef.current) {
      loadMoreConversations();
      return;
    }
    loadMoreStalledRef.current = false;
    pendingSearchRef.current = null;
    onPendingJobConsumed?.();
    showToast(
      "We couldn't open that conversation. Pull down to refresh and try again.",
      "error",
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    pendingJobId,
    pendingUserId,
    currentUserId,
    conversations,
    conversationsLoading,
    conversationsFetching,
    isLoadingMore,
    searchTick,
  ]);

  // Deep-link from a push-notification tap: open the exact conversation the
  // push (or a row in the notifications feed) named, as soon as it's present
  // in the loaded list. Consume-once so returning to Messages later doesn't
  // force this thread back open. Not there yet (the first message on a
  // brand-new match, or an old notification for a thread past the first
  // page)? Same search as above: refetch once, page through the rest, then
  // say so.
  const pendingConvRefetchedRef = useRef<string | null>(null);
  useEffect(() => {
    if (!pendingConversationId) {
      pendingConvRefetchedRef.current = null;
      return;
    }
    // Still finding out who we are (an offline start): keep it for later.
    if (!currentUserId || conversationsLoading) return;
    const conv = conversations.find((c) => c.id === pendingConversationId);
    if (conv) {
      pendingConvRefetchedRef.current = null;
      handleConversationSelect(conv.id);
      onPendingConversationConsumed?.();
      return;
    }
    if (conversationsFetching || isLoadingMore) return;
    if (pendingConvRefetchedRef.current !== pendingConversationId) {
      pendingConvRefetchedRef.current = pendingConversationId;
      loadMoreStalledRef.current = false;
      refreshConversations(true).finally(() => setSearchTick((n) => n + 1));
      return;
    }
    if (hasMoreConversations && !loadMoreStalledRef.current) {
      loadMoreConversations();
      return;
    }
    // Still missing — land on the list rather than holding a dead deep link
    // that would fire on some later visit.
    loadMoreStalledRef.current = false;
    pendingConvRefetchedRef.current = null;
    onPendingConversationConsumed?.();
    showToast(
      "We couldn't open that conversation. Pull down to refresh and try again.",
      "error",
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    pendingConversationId,
    currentUserId,
    conversations,
    conversationsLoading,
    conversationsFetching,
    isLoadingMore,
    searchTick,
  ]);

  // Takes the composer text as a parameter rather than reading it from
  // closure state, since messageText now lives inside ThreadScreen (Stage
  // 3b). Returns whether the send succeeded so the caller can restore the
  // draft text on failure — the same optimistic-then-restore behavior as
  // before, just with ThreadScreen owning the text itself.
  const handleSendMessage = async (text: string): Promise<boolean> => {
    const messageToSend = text.trim();
    const conversationId = selectedConversation;
    if (!messageToSend || !conversationId || sendsRef.current.has(conversationId))
      return false;
    // They can move to another thread before this finishes.
    const stillOpen = () => selectedConversationRef.current === conversationId;

    const tempMessage = {
      id: `temp-${Date.now()}`,
      senderId: currentUserId || "me",
      content: messageToSend,
      messageType: "text" as const,
      isRead: false,
      createdAt: new Date().toISOString(),
    };

    const send: PendingSend = {
      senderId: tempMessage.senderId,
      content: messageToSend,
    };
    sendsRef.current.set(conversationId, send);
    setSendingIn((prev) => new Set(prev).add(conversationId));
    const previousLast = conversationsRef.current.find(
      (c) => c.id === conversationId,
    )?.lastMessage;

    // Optimistically add message to UI
    setMessages((prev) => [...prev, tempMessage]);
    // Mirror it into the inbox list so the conversation row's preview and
    // timestamp update immediately, without waiting for a list refetch.
    setConversations((prev) =>
      prev.map((c) =>
        c.id === conversationId
          ? {
              ...c,
              lastMessage: {
                content: tempMessage.content,
                senderId: tempMessage.senderId,
                createdAt: tempMessage.createdAt,
                isRead: true,
              },
            }
          : c,
      ),
    );

    try {
      console.log("[MessagesView] Sending message:", messageToSend);

      let messageId: string;
      try {
        messageId = (await sendMessage(conversationId, messageToSend))
          .message_id;
      } catch (err) {
        // The reply was lost, not the message.
        if (!send.deliveredId) throw err;
        messageId = send.deliveredId;
      }
      trackMessageSent({
        conversationId,
        messageLength: messageToSend.length,
      });
      onFirstMessageSent?.();

      // Reconcile temp message: stamp serverId, keep stable id to avoid flicker
      const open = stillOpen();
      setMessages((prev) => {
        // Only drop the temp if a DIFFERENT, separate entry already has this server ID.
        // Do NOT treat the temp itself as a reason to remove it — the WebSocket reconciler
        // may have already stamped serverId onto the temp, and we must not delete it.
        const existsAsSeparateEntry = prev.some(
          (m) =>
            m.id !== tempMessage.id &&
            (m.serverId === messageId || m.id === messageId),
        );

        if (existsAsSeparateEntry) {
          // A fully separate entry exists; drop the now-redundant temp
          return prev.filter((m) => m.id !== tempMessage.id);
        }

        // They left the thread and came back meanwhile, so it isn't here.
        if (open && !prev.some((m) => m.id === tempMessage.id)) {
          return [...prev, { ...tempMessage, serverId: messageId }];
        }

        // Keep the temp, just ensure serverId is stamped (WebSocket may have done this already)
        return prev.map((msg) =>
          msg.id === tempMessage.id
            ? { ...msg, serverId: messageId, isRead: true }
            : msg,
        );
      });

      // Scroll to bottom after sending
      if (open) setTimeout(() => scrollToBottom(true), 100);
      return true;
    } catch (err) {
      console.warn("[MessagesView] Failed to send message:", err);
      const failure = describeSendFailure(err);
      // A failed send is the app's most user-visible failure — worth a
      // Sentry issue (the API-client hook reports the HTTP layer; this
      // captures reconciliation/JS failures the status code can't see).
      // Not when the server simply said no.
      if (!failure.expected) {
        Sentry.captureException(err, { tags: { flow: "send_message" } });
      }
      // Remove optimistic message on error
      setMessages((prev) => prev.filter((msg) => msg.id !== tempMessage.id));
      // The list goes back to the message before it, unless something newer
      // has arrived since.
      setConversations((prev) =>
        prev.map((c) =>
          c.id === conversationId &&
          c.lastMessage?.createdAt === tempMessage.createdAt &&
          c.lastMessage.content === tempMessage.content
            ? { ...c, lastMessage: previousLast }
            : c,
        ),
      );
      if (failure.closed) {
        // The other person unmatched or left while this thread was open:
        // show it as closed instead of a composer that can't work.
        setConversations((prev) =>
          prev.map((c) =>
            c.id === conversationId
              ? { ...c, status: "CLOSED" as const }
              : c,
          ),
        );
      }
      showToast(failure.message, "error");
      return false;
    } finally {
      sendsRef.current.delete(conversationId);
      setSendingIn((prev) => {
        const next = new Set(prev);
        next.delete(conversationId);
        return next;
      });
    }
  };

  const scrollToBottom = (animated = true) => {
    requestAnimationFrame(() => {
      scrollViewRef.current?.scrollToEnd({ animated });
    });
  };

  const keyboardSpacerStyle = useAnimatedStyle(() => {
    return {
      paddingBottom: Math.max(0, keyboard.height.value - insets.bottom),
    };
  });

  useEffect(() => {
    // Hides the floating tab bar whenever a thread is open — including in
    // split (master-detail) mode. An earlier version kept it up in split
    // mode on the theory that the inbox is still visible alongside the
    // thread, but the bar floats centered across the WHOLE window, not
    // just the master pane, so on iPad it sat directly on top of the
    // composer's text input with no clearance for it anywhere. Simplest
    // correct fix: match the iPhone behavior exactly on every width.
    onThreadActiveChange?.(Boolean(selectedConversation));
    if (selectedConversation) {
      setTimeout(() => scrollToBottom(false), 100);
    }
    return () => onThreadActiveChange?.(false);
  }, [selectedConversation]);

  // Refetch the list when the user backs out of a thread to the inbox.
  // The inbox socket already keeps previews live; this is a cheap, instant
  // fallback that also clears the unread dot on the thread just exited
  // (the backend marks it read when its messages were fetched).
  useEffect(() => {
    const wasInThread = prevSelectedRef.current;
    prevSelectedRef.current = selectedConversation;
    if (wasInThread && !selectedConversation) {
      refreshConversations(true);
    }
  }, [selectedConversation]);

  useEffect(() => {
    const showSub = Keyboard.addListener("keyboardDidShow", () =>
      scrollToBottom(true),
    );
    return () => showSub.remove();
  }, []);

  // The open-thread element — built once, unconditionally on whether a
  // conversation is selected, and reused by both the non-split (full-screen
  // swap, unchanged from before) and split (side-by-side) render branches
  // below so the props list exists in exactly one place.
  const threadScreenElement = selectedConversation ? (
    <ThreadScreen
      // Keying on the conversation id forces a clean unmount/remount when
      // switching directly between two threads (e.g. a push-notification
      // deep link while another thread is already open) — the same reset
      // that already happens naturally when going back to the list first.
      // This is what makes ThreadScreen's own local state (draft text,
      // tapped-timestamp reveal, referral-flow visibility) start fresh
      // per conversation instead of leaking from the previous one.
      key={selectedConversation}
      conversations={conversations}
      setConversations={setConversations}
      selectedConversation={selectedConversation}
      userType={userType}
      referredSet={referredSet}
      onReferred={(applicantId, jobId) =>
        setJustReferred((prev) => new Set(prev).add(`${applicantId}:${jobId}`))
      }
      onReferralWithdrawn={(applicantId, jobId) => {
        setJustReferred((prev) => {
          const next = new Set(prev);
          next.delete(`${applicantId}:${jobId}`);
          return next;
        });
        queryClient.setQueryData<Referral[]>(
          matchesScreenKeys.referrals(userType),
          (prev) =>
            prev?.map((r) =>
              r.applicantUserId === applicantId && r.jobId === jobId
                ? { ...r, status: "WITHDRAWN" }
                : r,
            ),
        );
      }}
      messages={messages}
      currentUserId={currentUserId}
      conversationsLoading={conversationsLoading}
      handleConversationSelect={handleConversationSelect}
      keyboardSpacerStyle={keyboardSpacerStyle}
      scrollViewRef={scrollViewRef}
      scrollToBottom={scrollToBottom}
      messagesLoading={messagesLoading}
      messagesError={messagesError}
      onRetryMessages={() => setHistoryAttempt((n) => n + 1)}
      initialMessageCountRef={initialMessageCountRef}
      sendingMessage={sendingIn.has(selectedConversation)}
      handleSendMessage={handleSendMessage}
      onShowPublicProfile={onShowPublicProfile}
      showReferralStatus={showReferralStatus}
      onOpenCheckIn={onOpenCheckIn}
    />
  ) : null;

  if (selectedConversation && !isSplit) {
    return threadScreenElement;
  }

  // Split conversations into three buckets:
  //   - Active: open, ongoing threads
  //   - Past Connections: unmatched (status === 'CLOSED') — read-only,
  //     surfaced separately so users see prior matches haven't vanished
  //   - Hidden: inactive 30+ days (existing concept, kept as-is)
  // The backend's GET /api/messages/conversations/ returns CLOSED threads
  // alongside ACTIVE ones with no status filter, so partitioning client-side
  // is correct (and avoids breaking other surfaces that may rely on the
  // unfiltered list).
  // ── Inbox grouping ──────────────────────────────────────────────────
  // A conversation exists per JOB_ID, so matching the same person on N roles
  // yields N threads and the same name repeats down the inbox. We collapse
  // threads by the other participant into a single row. One thread → a normal
  // row (unchanged). Multiple → a person row with a "N roles" pill that
  // expands into per-role sub-threads. Threads stay separate underneath, so
  // per-role context (and referrals) is untouched — only the list collapses.
  const toggleGroup = (key: string) => {
    // Single-open accordion: opening one person's roles collapses any other,
    // so tapping a different group also reads as "tap outside the open one".
    setExpandedGroups((prev) => (prev.has(key) ? new Set() : new Set([key])));
  };


  const activeConversations = conversations.filter(
    (conv) => conv.status !== "CLOSED" && !conv.isHidden,
  );
  const pastConversations = conversations.filter(
    (conv) => conv.status === "CLOSED",
  );
  const hiddenConversations = conversations.filter(
    (conv) => conv.status !== "CLOSED" && conv.isHidden,
  );

  // The inbox list — built once and reused as either the whole screen
  // (non-split) or the master pane (split), same reasoning as
  // threadScreenElement above.
  const inboxBody = (
    <ScrollView
      style={styles.container}
      contentContainerStyle={[styles.scrollContent, { flexGrow: 1 }]}
    >
      {/* flex:1 surface so a tap on any empty inbox space collapses an open
          role group — "tap outside to dismiss". Row touchables win the
          responder, so their taps don't reach this. */}
      <Pressable
        style={{ flex: 1 }}
        // Not accessible: as an accessible parent it hid every inbox row
        // from VoiceOver. The tap-outside collapse is a touch-only nicety.
        accessible={false}
        onPress={() => {
          if (expandedGroups.size) setExpandedGroups(new Set());
        }}
      >
        <Animated.View entering={FadeInDown.duration(350)}>
          <PageHeader lead="Your" em="inbox." subtitle="Direct lines to your connections" />
        </Animated.View>

      {conversationsLoading ? (
        <InboxLoading />
      ) : conversationsError ? (
        <InboxError
          message={conversationsError}
          onRetry={() => refreshConversations()}
        />
      ) : conversations.length === 0 ? (
        <InboxEmpty />
      ) : (
        <>
          <InboxSection
            title="Active"
            count={activeConversations.length}
            hidden={activeConversations.length === 0}
          >
            <InboxList
              conversations={activeConversations}
              variant="active"
              expandedGroups={expandedGroups}
              onToggleGroup={toggleGroup}
              onSelect={handleConversationSelect}
            />
          </InboxSection>

          {/* The archive block — a caps eyebrow introduces the collapsed
              drawers as their own species, so Past/Hidden stop reading as
              a continuation of the Active rows (tester feedback: the
              sections blended / felt crowded). */}
          {(pastConversations.length > 0 ||
            hiddenConversations.length > 0) && (
            <Text style={styles.archiveEyebrow}>ARCHIVE</Text>
          )}

          {/* Past Connections — unmatched conversations (status === 'CLOSED').
              Visually muted so they read as "archived". Still tappable so
              users can review the prior thread, but the send-message input
              below is disabled. */}
          <InboxSection
            title="Past connections"
            count={pastConversations.length}
            hidden={pastConversations.length === 0}
            collapsible
          >
            <InboxList
              conversations={pastConversations}
              variant="past"
              expandedGroups={expandedGroups}
              onToggleGroup={toggleGroup}
              onSelect={handleConversationSelect}
            />
          </InboxSection>

          <InboxSection
            title="Hidden (30+ days inactive)"
            count={hiddenConversations.length}
            hidden={hiddenConversations.length === 0}
            collapsible
          >
            <InboxList
              conversations={hiddenConversations}
              variant="hidden"
              expandedGroups={expandedGroups}
              onToggleGroup={toggleGroup}
              onSelect={handleConversationSelect}
            />
          </InboxSection>

          {/* Load More */}
          {hasMoreConversations && (
            <View style={styles.loadMoreRow}>
              <QuietAction
                label="Load older conversations"
                onPress={loadMoreConversations}
                loading={isLoadingMore}
              />
            </View>
          )}
        </>
      )}
      </Pressable>
    </ScrollView>
  );

  // Referrals tab: the caller's merged list replaces the inbox list — same
  // conversations, same selection, same split view.
  const listBody = renderList ? (
    <View style={styles.container}>
      {renderList({
        conversations,
        conversationsLoading,
        conversationsError,
        selectedConversationId: selectedConversation,
        onSelect: handleConversationSelect,
        refresh: () => refreshConversations(true),
        hasMore: hasMoreConversations,
        loadingMore: isLoadingMore,
        loadMore: loadMoreConversations,
      })}
    </View>
  ) : (
    inboxBody
  );

  if (isSplit) {
    // Master-detail: inbox list capped to Layout.masterPaneWidth (~340pt)
    // on the left, the thread (or a placeholder) filling the rest. Only
    // taken at ≥720pt (Breakpoints.split) — iPad mini portrait and up —
    // where there's genuinely room for both without cramming either.
    return (
      <View style={styles.splitRoot}>
        <View style={styles.splitMasterPane}>{listBody}</View>
        <View style={styles.splitDetailPane}>
          {threadScreenElement ?? (
            <View style={styles.splitEmptyState}>
              <View style={styles.splitEmptyIconTile}>
                <MessageCircle color={Colors.faint} size={26} strokeWidth={2} />
              </View>
              <Text style={styles.splitEmptyTitle}>
                {renderList ? "Select a referral" : "Select a conversation"}
              </Text>
              <Text style={styles.splitEmptySubtitle}>
                {renderList
                  ? "Choose someone from the list to see the conversation and where it stands."
                  : "Choose a thread from the list to read and reply."}
              </Text>
            </View>
          )}
        </View>
      </View>
    );
  }

  return listBody;
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.paper },
  scrollContent: {
    paddingHorizontal: Spacing.xxl,
    paddingTop: 20,
    paddingBottom: 140,
  },
  archiveEyebrow: {
    fontSize: 10,
    fontFamily: Fonts.sansBold,
    letterSpacing: 0.8,
    color: Colors.faint,
    marginTop: 14,
    marginBottom: 8,
  },
  loadMoreRow: {
    alignItems: "center" as const,
    marginVertical: 16,
  },
  loadMoreText: {
    fontSize: 14,
    fontFamily: Fonts.sansSemiBold,
    color: Colors.body,
  },
  // ── Master-detail split (isSplit ≥720pt) ──
  splitRoot: { flex: 1, flexDirection: "row", backgroundColor: Colors.paper },
  splitMasterPane: {
    width: Layout.masterPaneWidth,
    borderRightWidth: 1,
    borderRightColor: Colors.border,
  },
  splitDetailPane: { flex: 1 },
  splitEmptyState: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 32,
  },
  splitEmptyIconTile: {
    width: 56,
    height: 56,
    borderRadius: 18,
    backgroundColor: Colors.surface,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 16,
  },
  splitEmptyTitle: {
    fontSize: 15,
    fontFamily: Fonts.sansBold,
    color: Colors.body,
    marginBottom: 6,
  },
  splitEmptySubtitle: {
    fontFamily: Fonts.sans,
    fontSize: 13,
    color: Colors.faint,
    textAlign: "center",
    lineHeight: 18,
  },
});
