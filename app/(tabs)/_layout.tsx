// (tabs)/_layout — the authenticated app shell. Replaces MainApp.tsx's
// hand-rolled activeView state machine with real expo-router tabs.
//
// ── Behavior contract carried over from MainApp (Phase 0 checklist) ────────
//  1. Five tabs: home / matches / jobs (sponsor-only) / messages / profile.
//     Screens unmount on tab switch (route files guard on useIsFocused),
//     matching the old conditional-render semantics — views refetch on every
//     visit and deck position survives via useJobsStore, exactly as before.
//  2. Shared top bar: wordmark + contextual check-in icon (stale-count
//     badge) + notifications bell (unread badge, 60s poll).
//  3. Floating pill tab bar: hidden while a message thread is open;
//     translates off-screen with HomeView scroll via shared values.
//  4. Notifications + public-profile are full-screen overlays above the
//     current tab (not routes yet) — closing one reveals the tab untouched,
//     which retires MainApp's previousView bookkeeping. The messages tab
//     stays mounted (still focused) under the public-profile overlay,
//     preserving the reanimated ghost-overlay fix.
//  5. Push notification taps (live + cold-start, deduped) route to the
//     right tab / conversation / check-in sheet via the router.
//  6. Foreground pushes refresh the bell badge and invalidate the Matches
//     query cache for relationship-changing types.
//  7. Screen-view analytics fire on every effective screen change,
//     including overlays and the return to the underlying tab.
//  8. Auth gate: unauthenticated → black bridge screen + debounced redirect
//     to /splash (the 800ms grace lets in-flight cleanup callbacks run).
//  9. Push permission is only ever cold-asked after a contextual trigger
//     (first match / first message) — never on plain mount.

import {
  trackCheckInModalOpened,
  trackPushNotificationTapped,
  trackScreenViewed,
} from "@/lib/analytics/mixpanel";
import { Colors } from "@/constants/theme";
import { DUAL_SIDES_ENABLED, REFERRALS_TAB_ENABLED } from "@/constants/config";
import { useReferralsActionCount } from "@/components/referrals/useReferralsActionCount";
import { SideSwitchCover } from "@/components/sides/SideSwitchCover";
import { SideSwitcherSheet } from "@/components/sides/SideSwitcherSheet";
import {
  holdsBoth,
  otherRole,
  parseSidesSummary,
  roleForNotification,
  sideLabel,
  waitingTotal,
  type Role,
} from "@/lib/sides";
import { authApi } from "@/lib/auth-api";
import {
  switchSide,
  useSideSwitchStore,
  type SideSwitchSource,
} from "@/lib/switchSide";
import { getUnreadNotificationCount, markNotificationAsRead } from "@/lib/api";
import { useAuthStore } from "@/stores/useAuthStore";
import { useUserProfileStore } from "@/stores/useUserProfileStore";
import { clearPerUserDeviceState } from "@/lib/sessionTeardown";
import { useRouteFocused } from "@/lib/useRouteFocused";
import type { PublicProfileUserData } from "@/types/profiles";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  interestedApplicantsQuery,
  interestedSponsorsQuery,
} from "@/components/matches/matchesQueries";
import { markConversationNotificationsRead } from "@/components/messages/conversationNotifications";
import { useUnreadThreadCount } from "@/components/messages/unreadThreads";
import * as Haptics from "expo-haptics";
import * as Notifications from "expo-notifications";
import {
  Tabs,
  useGlobalSearchParams,
  usePathname,
  useRouter,
} from "expo-router";
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  SafeAreaView,
  StatusBar,
  StyleSheet,
  View,
} from "react-native";
import { useSharedValue, withTiming } from "react-native-reanimated";
import { ApplicantPublicProfileView } from "@/components/ApplicantPublicProfileView";
import {
  ApplicantCheckInModal,
  type CheckInReferral,
} from "@/components/checkin/ApplicantCheckInModal";
import {
  SponsorCheckInModal,
  type SponsorCheckInReferral,
} from "@/components/checkin/SponsorCheckInModal";
import { NotificationsFeedView } from "@/components/NotificationsFeedView";
import { ScreenContainer } from "@/components/ui/ScreenContainer";
import { FloatingTabBar } from "@/components/shell/FloatingTabBar";
import {
  ShellContext,
  type ShellContextValue,
  type UserType,
} from "@/components/shell/ShellContext";
import { pushDestination, pushTapKey } from "@/components/shell/pushRouting";
import { TopBar } from "@/components/shell/TopBar";
import { useCheckInReferrals } from "@/components/shell/useCheckInReferrals";
import { usePushSetup } from "@/components/shell/usePushSetup";
import { SponsorPublicProfileView } from "@/components/SponsorPublicProfileView";

// ── Foreground push display ──────────────────────────────────────────────
// When a push arrives while the app is open, iOS hands the notification to
// this handler — and the default with no handler is to show NOTHING.
// Registered at module scope so it's set once before any UI mounts.
Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: true,
  }),
});

const TAB_NAMES = ["home", "matches", "jobs", "messages", "profile"] as const;
type TabName = (typeof TAB_NAMES)[number];

export default function TabsLayout() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useGlobalSearchParams<{ mode?: string }>();
  const queryClient = useQueryClient();

  // ── Auth gate + role (moved from the old dashboard screen) ──────────────
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const role = useAuthStore((state) => state.role);
  const roles = useAuthStore((state) => state.roles);
  const profileData = useUserProfileStore((state) => state.data);

  const userType: UserType = useMemo(() => {
    // 1. Role stored at login time — fastest, no async dependency.
    if (role) return role === "Sponsor" ? "sponsor" : "applicant";
    // 2. IS_SPONSOR flag on the loaded profile.
    if (profileData && "IS_SPONSOR" in profileData) {
      return (profileData as { IS_SPONSOR?: boolean }).IS_SPONSOR
        ? "sponsor"
        : "applicant";
    }
    // 3. Last resort: URL param set by the onboarding flow.
    return params.mode === "sponsor" ? "sponsor" : "applicant";
  }, [role, params.mode, profileData]);

  // Redirect to splash when the session ends. The 800ms debounce gives any
  // open WebView (or other component) time to run its onSessionExpired
  // cleanup before navigation fires.
  const hadSessionRef = useRef(isAuthenticated);
  useEffect(() => {
    if (isAuthenticated) {
      hadSessionRef.current = true;
      return;
    }
    const timer = setTimeout(() => {
      console.log("[Shell] Not authenticated, redirecting to splash...");
      // dismissAll() first — replace() acts on the FOCUSED screen, not
      // necessarily this (tabs) shell. A deep link reachable while
      // already authenticated (verify-email, reset-password) can be
      // pushed on top of (tabs); if the session ends while one of those
      // is focused, a plain replace() would swap just that pushed screen
      // for splash and leave the entire authenticated shell — the Tabs
      // navigator, its notification listeners, the unread-count poll —
      // mounted underneath, running, instead of torn down. Same bug
      // class already fixed at every pre-auth exit point, just in the
      // auth-loss direction instead of the auth-gain direction.
      if (router.canDismiss()) router.dismissAll();
      router.replace("/splash");
    }, 800);
    // Single place every "session ended" path funnels through — manual
    // logout, account deletion, AND a reactive 401 session expiry all
    // flip isAuthenticated false and land here. Manual logout/delete
    // used to clear these themselves (see ProfileView.tsx's old
    // confirmLogout/handleAccountDeleted), which fixed the cross-
    // account cache leak for those two paths but left the reactive-
    // expiry path — arguably the MORE common way a device changes
    // hands, since it needs no explicit action from the outgoing user
    // — still leaking the previous account's cached matches, check-in
    // stages, and sponsor-request state to whoever logs in next.
    //
    // Straight away, not after the delay: someone else can sign in within
    // those 800ms, and clearing then would wipe THEIR state. Safe to do
    // now because the screens are already gone (this render is the bridge
    // below) and the shell's own queries are off while signed out, so
    // nothing refetches. Only when there was a session: a cold start that
    // lands here before the tokens load has nothing to clear.
    if (hadSessionRef.current) {
      hadSessionRef.current = false;
      queryClient.clear();
      clearPerUserDeviceState().catch(() => {});
      // Once more for anything a request still in flight wrote back,
      // unless a new session has started. Deliberately NOT cancelled by
      // the cleanup below: manual logout and deletion navigate to splash
      // themselves a few ms after clearAuth(), which unmounts this shell.
      // The cache is global, so the timer outliving the shell is fine.
      setTimeout(() => {
        if (!useAuthStore.getState().isAuthenticated) queryClient.clear();
      }, 800);
    }
    return () => clearTimeout(timer);
  }, [isAuthenticated, router, queryClient]);

  // ── Scroll-aware chrome shared values (HomeView writes, chrome reads) ───
  const navTranslateY = useSharedValue(0);
  const headerTranslateY = useSharedValue(0);
  const currentTab = (pathname.replace(/^\//, "") || "home") as TabName;
  // Snap the tab bar AND HomeView's header back the moment the user leaves
  // Home — HomeView's scroll handler is the only writer and it unmounts.
  useEffect(() => {
    if (currentTab !== "home") {
      navTranslateY.value = withTiming(0, { duration: 200 });
      headerTranslateY.value = withTiming(0, { duration: 200 });
    }
  }, [currentTab, navTranslateY, headerTranslateY]);

  // ── Cross-tab messaging handoffs ─────────────────────────────────────────
  const [selectedConversationId, setSelectedConversationId] = useState<
    string | null
  >(null);
  const [pendingMessageJobId, setPendingMessageJobId] = useState<string | null>(
    null,
  );
  const [pendingMessageUserId, setPendingMessageUserId] = useState<
    string | null
  >(null);
  const [pendingMessageConversationId, setPendingMessageConversationId] =
    useState<string | null>(null);
  const [isThreadActive, setIsThreadActive] = useState(false);

  // MessagesView follows selectedConversationId while it's on screen, so
  // each of these also closes whatever thread is open there.
  const navigateToMessages = useCallback(
    (jobId: string, userId?: string) => {
      setSelectedConversationId(null);
      setPendingMessageConversationId(null);
      setPendingMessageJobId(jobId || null);
      setPendingMessageUserId(userId || null);
      router.navigate("/(tabs)/messages");
    },
    [router],
  );

  /** Open one conversation; MessagesView fetches it if it isn't loaded. */
  const openConversation = useCallback(
    (conversationId: string) => {
      setSelectedConversationId((open) =>
        open === conversationId ? open : null,
      );
      setPendingMessageJobId(null);
      setPendingMessageUserId(null);
      setPendingMessageConversationId(conversationId);
      router.navigate("/(tabs)/messages");
    },
    [router],
  );
  /** Land on the Referrals list itself, not a thread left open on it. */
  const openReferralsList = useCallback(() => {
    setSelectedConversationId(null);
    router.navigate(
      REFERRALS_TAB_ENABLED ? "/(tabs)/messages" : "/(tabs)/matches",
    );
  }, [router]);

  // ── Overlays (notifications / public profile) ────────────────────────────
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [publicProfileData, setPublicProfileData] =
    useState<PublicProfileUserData | null>(null);

  // ── Dual sides (docs/DUAL_SIDES.md) ──────────────────────────────────────
  // An account that holds both a sponsor side and a job search gets a
  // switcher pill in the top bar. Everyone else: nothing here renders.
  const hasBothSides = DUAL_SIDES_ENABLED && holdsBoth(roles);
  const [sideSwitcherOpen, setSideSwitcherOpen] = useState(false);
  const switchingTo = useSideSwitchStore((state) => state.switchingTo);
  // What's waiting on each side, for the switcher's counts and the pill's
  // dot. Only asked of a backend that supports dual sides; any failure
  // leaves it empty and the switcher simply shows no counts. Refreshed
  // each minute while the shell is on screen, and whenever the sheet opens.
  const serverSupportsSides = useSideSwitchStore(
    (state) => state.serverSupportsSides,
  );
  const { data: sidesSummary = {}, refetch: refetchSidesSummary } = useQuery({
    queryKey: ["sidesSummary"],
    queryFn: async () => parseSidesSummary(await authApi.getSidesSummary()),
    enabled: hasBothSides && serverSupportsSides && isAuthenticated,
    staleTime: 60_000,
    refetchInterval: 60_000,
    retry: false,
  });
  const otherSideWaiting =
    hasBothSides && role ? waitingTotal(sidesSummary[otherRole(role)]) : 0;
  // Safety net: the active side can also change WITHOUT lib/switchSide —
  // the server reports the account no longer holds the side it was on
  // (removed on another device) and the auth store falls back to the
  // other. Nothing cleared the caches for that, so do it here; an
  // orchestrated switch has already cleared them and is skipped.
  const lastUserTypeRef = useRef(userType);
  useEffect(() => {
    if (lastUserTypeRef.current === userType) return;
    lastUserTypeRef.current = userType;
    if (useSideSwitchStore.getState().switchingTo) return;
    // Signing out also changes it (the role clears) — leave that to the
    // session-ended effect above.
    if (!useAuthStore.getState().isAuthenticated) return;
    queryClient.clear();
    router.navigate("/(tabs)/home");
  }, [userType, queryClient, router]);
  const handleSwitchSide = useCallback(
    async (to: Role, source: SideSwitchSource = "switcher") => {
      setSideSwitcherOpen(false);
      // Overlays and thread state belong to the side being left.
      setNotificationsOpen(false);
      setPublicProfileData(null);
      setSelectedConversationId(null);
      setPendingMessageJobId(null);
      setPendingMessageUserId(null);
      setPendingMessageConversationId(null);
      setIsThreadActive(false);
      router.navigate("/(tabs)/home");
      await switchSide(to, queryClient, source);
    },
    [router, queryClient],
  );

  // ── Unread notification count for the bell badge ─────────────────────────
  const [unreadNotificationCount, setUnreadNotificationCount] = useState(0);
  const fetchUnreadCount = useCallback(async () => {
    try {
      const { unread_count } = await getUnreadNotificationCount();
      setUnreadNotificationCount(unread_count);
    } catch {
      // non-fatal — badge just won't update
    }
  }, []);

  // Reading a conversation reads its "New Message" notifications too. Not
  // gated on the bell's count: that's polled, so it can still say zero when a
  // push has just been tapped.
  const onConversationRead = useCallback(
    (conversationId: string) => {
      markConversationNotificationsRead(conversationId)
        .then((marked) => {
          if (!marked) return;
          fetchUnreadCount();
          queryClient.invalidateQueries({ queryKey: ["notifications"] });
        })
        .catch(() => {
          // Non-fatal: they stay unread until opened from the bell.
        });
    },
    [fetchUnreadCount, queryClient],
  );

  // Only while this shell is the screen on top — a deep link (verify-email,
  // reset-password) pushed over it otherwise keeps the poll running from
  // underneath. App-background is already covered by react-query's
  // focusManager for the other polls; this one is a bare interval.
  const shellFocused = useRouteFocused();
  useEffect(() => {
    if (!isAuthenticated || !shellFocused) return;
    fetchUnreadCount();
    // Poll every 60s so the badge stays reasonably fresh.
    const interval = setInterval(fetchUnreadCount, 60_000);
    return () => clearInterval(interval);
  }, [isAuthenticated, shellFocused, fetchUnreadCount]);
  // The count is per side (dual sides): this shell outlives a switch, so
  // drop the old side's number and fetch the new one straight away rather
  // than showing it until the next poll.
  const countedSideRef = useRef(userType);
  useEffect(() => {
    if (countedSideRef.current === userType) return;
    countedSideRef.current = userType;
    setUnreadNotificationCount(0);
    if (isAuthenticated) fetchUnreadCount();
  }, [userType, isAuthenticated, fetchUnreadCount]);

  // ── Referral check-in system ─────────────────────────────────────────────
  const [showApplicantCheckIn, setShowApplicantCheckIn] = useState(false);
  const [showSponsorCheckIn, setShowSponsorCheckIn] = useState(false);
  // ── Tab badges — "someone is waiting for you" ────────────────────────────
  // Matches: unactioned interest in the Your Move group — sponsors who liked
  // the applicant, or applicants who liked the sponsor's roles. Reads the
  // same React Query entries MatchesView populates (the queries gate
  // themselves by role), so the badge is exactly what Matches shows on
  // arrival. Replaced the old in-deck "sponsors are interested" strip.
  const { data: interestedSponsors = [] } = useQuery({
    ...interestedSponsorsQuery(userType),
    enabled: isAuthenticated && userType === "applicant",
  });
  const { data: interestedApplicants = [] } = useQuery({
    ...interestedApplicantsQuery(userType),
    enabled: isAuthenticated && userType === "sponsor",
  });
  const matchesBadge =
    userType === "applicant"
      ? interestedSponsors.length
      : interestedApplicants.length;
  // Inbox: threads with something unread — live from the inbox's own cache
  // once it's been opened (clears the instant a thread is read), a light
  // poll before that.
  const unreadThreads = useUnreadThreadCount(
    userType,
    isAuthenticated && !REFERRALS_TAB_ENABLED,
  );
  // Referrals tab: one badge — the rows under "Your move", computed by
  // the same builder as the list itself (useReferralsActionCount).
  const referralsBadge = useReferralsActionCount(
    userType,
    isAuthenticated && REFERRALS_TAB_ENABLED,
  );
  const tabBadges = REFERRALS_TAB_ENABLED
    ? { messages: referralsBadge }
    : { matches: matchesBadge, messages: unreadThreads };

  const {
    referrals,
    referralsLoading,
    fetchReferralsForCheckIn,
    activeReferralCount,
    staleReferralCount,
  } = useCheckInReferrals(userType, showApplicantCheckIn || showSponsorCheckIn);

  // A referral's own "Update" (list row, thread status strip) opens the
  // sheet on just that referral; the header icon opens all of them.
  const [checkInFocusId, setCheckInFocusId] = useState<string | null>(null);
  const openCheckIn = useCallback((referralId?: string) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setCheckInFocusId(typeof referralId === "string" ? referralId : null);
    if (userType === "applicant") setShowApplicantCheckIn(true);
    else setShowSponsorCheckIn(true);
    trackCheckInModalOpened({
      role: userType,
      referralCount: referrals.length,
    });
    // Fire fetch in the background — the modal renders its own loading state.
    fetchReferralsForCheckIn();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userType, referrals.length]);

  // ── Push registration + deck reminders ───────────────────────────────────
  const { requestPushPermission } = usePushSetup(userType);

  // ── Push notification tap routing (live + cold start, deduped) ───────────
  const lastHandledPushIdRef = useRef<string | null>(null);
  // Lets the handler re-enter itself after switching sides.
  const handlePushResponseRef = useRef<
    ((response: Notifications.NotificationResponse | null) => void) | null
  >(null);
  const handlePushResponse = useCallback(
    (response: Notifications.NotificationResponse | null) => {
      if (!response) return;
      const id = pushTapKey(response.notification);
      if (lastHandledPushIdRef.current === id) return;
      lastHandledPushIdRef.current = id;

      const data = response.notification.request.content.data as
        | Record<string, string>
        | undefined;
      if (!data) return;

      const type = data.type as string | undefined;
      trackPushNotificationTapped({ pushType: type });
      // A notification for the account's OTHER side: switch first, then
      // route it — otherwise it would open the wrong side's matches or
      // inbox (docs/DUAL_SIDES.md).
      if (DUAL_SIDES_ENABLED) {
        const target = roleForNotification(data);
        const auth = useAuthStore.getState();
        if (target && target !== auth.role && auth.roles.includes(target)) {
          // Re-enter only once the switch actually happened: if it was
          // refused (offline, unsaved profile edits) the active side is
          // unchanged and re-entering would land right back here.
          switchSide(target, queryClient, "notification")
            .then((switched) => {
              if (!switched) return;
              lastHandledPushIdRef.current = null;
              handlePushResponseRef.current?.(response);
            })
            .catch(() => {});
          return;
        }
      }
      // The notifications feed and the public-profile viewer are layout
      // state, not routes: router.navigate() below switches the tab
      // underneath them but leaves them covering it (tab bar hidden, the
      // tap looks like it did nothing). Close both first; the generic
      // fallback re-opens the feed deliberately.
      setNotificationsOpen(false);
      setPublicProfileData(null);
      const dest = pushDestination(data);
      switch (dest.to) {
        case "relationship":
          navigateToMessages(dest.jobId, dest.userId);
          break;
        case "conversation":
          openConversation(dest.conversationId);
          break;
        case "referrals":
          openReferralsList();
          break;
        case "feed":
          router.navigate("/(tabs)/home");
          break;
        case "checkIn":
          setCheckInFocusId(null);
          fetchReferralsForCheckIn();
          if (dest.role === "sponsor") setShowSponsorCheckIn(true);
          else setShowApplicantCheckIn(true);
          break;
        case "notifications":
          setNotificationsOpen(true);
          break;
      }
      // Tapping the push is reading it; the bell shouldn't still count it.
      if (data.notification_id) {
        markNotificationAsRead(data.notification_id)
          .catch(() => {})
          .finally(fetchUnreadCount);
      } else {
        fetchUnreadCount();
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      router,
      fetchUnreadCount,
      navigateToMessages,
      openConversation,
      openReferralsList,
    ],
  );

  useEffect(() => {
    if (!isAuthenticated) return;
    // Taps while the app is foreground/background. Does NOT fire for a tap
    // that launched the app from killed — that's the cold-start path below.
    const subscription =
      Notifications.addNotificationResponseReceivedListener(
        handlePushResponse,
      );
    return () => subscription.remove();
  }, [isAuthenticated, handlePushResponse]);
  useEffect(() => {
    handlePushResponseRef.current = handlePushResponse;
  }, [handlePushResponse]);

  // Cold start: when the app is killed and launched from a push tap, the OS
  // delivers the tap BEFORE the listener above mounts. This surfaces the
  // launching tap once auth is ready; the dedupe ref stops the live listener
  // from acting on the same tap twice.
  const lastNotificationResponse = Notifications.useLastNotificationResponse();
  useEffect(() => {
    if (!isAuthenticated || !lastNotificationResponse) return;
    handlePushResponse(lastNotificationResponse);
    // getLastNotificationResponse() is backed by a value the native side
    // persists and keeps returning until explicitly cleared — it survives
    // an app restart, not just this session. Without this, a cold start
    // from the home-screen icon (not from tapping any notification) still
    // gets this same old response handed to it: lastHandledPushIdRef
    // starts fresh at null on a new process, so it isn't deduped, and the
    // app silently re-runs whatever routing the ORIGINAL push triggered —
    // e.g. jumping straight to Matches or a stale conversation — on what
    // the user experiences as an ordinary app open. Repeats on every
    // subsequent cold start until a genuinely new push arrives.
    Notifications.clearLastNotificationResponseAsync().catch(() => {});
  }, [isAuthenticated, lastNotificationResponse, handlePushResponse]);

  // Foreground pushes: refresh the bell badge immediately and invalidate the
  // Referrals tab's cached lists for the types that change them.
  // ("matchesScreen" is MatchesView's MATCHES_SCREEN_ROOT query key.)
  useEffect(() => {
    if (!isAuthenticated) return;
    const received = Notifications.addNotificationReceivedListener(
      (notification) => {
        fetchUnreadCount();
        const data = notification.request.content.data as
          | Record<string, string>
          | undefined;
        const type = data?.type;
        // A push for the account's OTHER side (dual sides): this side's
        // lists didn't change, but the switcher's "waiting" count did.
        // Refresh it now rather than on the next minute's poll.
        const target = roleForNotification(data);
        const auth = useAuthStore.getState();
        if (target && target !== auth.role && auth.roles.includes(target)) {
          if (useSideSwitchStore.getState().serverSupportsSides) {
            refetchSidesSummary();
          }
          return;
        }
        if (
          type === "match" ||
          type === "referral" ||
          type === "job_like" ||
          type === "waitlist" ||
          type === "profile_like" ||
          type === "sponsor_request"
        ) {
          queryClient.invalidateQueries({ queryKey: ["matchesScreen"] });
        }
        // The Referrals list and its badge, on any tab. A match opens a new
        // conversation.
        if (type === "message" || type === "match") {
          queryClient.invalidateQueries({ queryKey: ["conversations"] });
        }
      },
    );
    return () => received.remove();
  }, [isAuthenticated, queryClient, fetchUnreadCount, refetchSidesSummary]);

  // ── Screen-view analytics ────────────────────────────────────────────────
  // The effective screen is the overlay when one is up, else the tab. This
  // fires on every effective change — including the initial screen, overlay
  // opens, AND the return to the underlying tab when an overlay closes —
  // mirroring the old activeView semantics exactly.
  const effectiveScreen = notificationsOpen
    ? "notifications"
    : publicProfileData
      ? "publicProfile"
      : currentTab;
  useEffect(() => {
    trackScreenViewed(effectiveScreen);
  }, [effectiveScreen]);

  const shellValue: ShellContextValue = useMemo(
    () => ({
      userType,
      navTranslateY,
      headerTranslateY,
      setThreadActive: setIsThreadActive,
      navigateToMessages,
      requestPushPermission,
      openCheckIn,
      showPublicProfile: setPublicProfileData,
      selectedConversationId,
      setSelectedConversationId,
      pendingMessageJobId,
      pendingMessageUserId,
      consumePendingJob: () => {
        setPendingMessageJobId(null);
        setPendingMessageUserId(null);
      },
      pendingMessageConversationId,
      consumePendingConversation: () => setPendingMessageConversationId(null),
      onConversationRead,
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      userType,
      navigateToMessages,
      requestPushPermission,
      openCheckIn,
      onConversationRead,
      selectedConversationId,
      pendingMessageJobId,
      pendingMessageUserId,
      pendingMessageConversationId,
    ],
  );

  // Once the session is cleared, stop rendering the shell immediately —
  // during the 800ms redirect debounce, userType recomputes to its
  // "applicant" default and would flash the wrong UI. Black matches the
  // splash background so logout reads as a seamless fade.
  if (!isAuthenticated) {
    return <View style={styles.loggedOutBridge} />;
  }

  const overlayOpen = notificationsOpen || publicProfileData !== null;

  return (
    <ShellContext.Provider value={shellValue}>
      <View style={styles.container}>
        <StatusBar barStyle="dark-content" />
        <SafeAreaView style={styles.safeArea}>
          <TopBar
            activeReferralCount={activeReferralCount}
            staleReferralCount={staleReferralCount}
            unreadNotificationCount={unreadNotificationCount}
            onOpenCheckIn={() => openCheckIn()}
            onOpenNotifications={() => setNotificationsOpen(true)}
            sideLabel={hasBothSides && role ? sideLabel(role) : null}
            onOpenSideSwitcher={() => {
              setSideSwitcherOpen(true);
              if (serverSupportsSides) refetchSidesSummary();
            }}
            otherSideWaiting={otherSideWaiting}
          />

          <View style={styles.mainContent}>
            <Tabs
              // Keyed on the side: switching sides remounts every tab, so
              // no screen carries the other side's local state across.
              key={userType}
              initialRouteName="home"
              screenOptions={{
                headerShown: false,
                sceneStyle: styles.scene,
              }}
              tabBar={(props) =>
                // The pill disappears entirely (not just visually) while a
                // thread or an overlay is up — same as MainApp's
                // conditional render.
                isThreadActive || overlayOpen ? null : (
                  <FloatingTabBar
                    {...props}
                    badges={tabBadges}
                  />
                )
              }
            >
              <Tabs.Screen name="home" options={{ title: "Feed" }} />
              <Tabs.Screen name="matches" options={{ title: "Matches" }} />
              <Tabs.Screen
                name="jobs"
                options={{ title: userType === "sponsor" ? "My Roles" : "Jobs" }}
              />
              <Tabs.Screen
                name="messages"
                options={{ title: REFERRALS_TAB_ENABLED ? "Referrals" : "Inbox" }}
              />
              <Tabs.Screen name="profile" options={{ title: "Account" }} />
            </Tabs>

            {/* Notifications overlay — above the tab content, below nothing.
                Closing reveals the current tab untouched (previousView
                bookkeeping is gone: the router state never changed). */}
            {notificationsOpen && (
              <View style={StyleSheet.absoluteFill}>
                <ScreenContainer variant="content" style={styles.overlayColumn}>
                  <NotificationsFeedView
                    onBack={() => {
                      setNotificationsOpen(false);
                      // Refresh the real unread count now that the user has
                      // seen (and possibly acted on) the list.
                      fetchUnreadCount();
                    }}
                    onOpenConversation={(conversationId) => {
                      setNotificationsOpen(false);
                      openConversation(conversationId);
                    }}
                    onOpenTab={(tab) => {
                      setNotificationsOpen(false);
                      if (tab === "matches" || tab === "messages") {
                        openReferralsList();
                      } else {
                        router.navigate(`/(tabs)/${tab}`);
                      }
                    }}
                    onOpenRelationship={
                      REFERRALS_TAB_ENABLED
                        ? (jobId, userId) => {
                            setNotificationsOpen(false);
                            navigateToMessages(jobId, userId);
                          }
                        : undefined
                    }
                  />
                </ScreenContainer>
              </View>
            )}

            {/* Public profile overlay — rendered above the (still-mounted,
                still-focused) messages tab so reanimated worklets in
                MessagesView keep a live host view. */}
            {publicProfileData &&
              (userType === "sponsor" ? (
                <View style={StyleSheet.absoluteFill}>
                  <ScreenContainer variant="content" style={styles.overlayColumn}>
                    <ApplicantPublicProfileView
                      userData={publicProfileData}
                      onClose={() => setPublicProfileData(null)}
                    />
                  </ScreenContainer>
                </View>
              ) : (
                <View style={StyleSheet.absoluteFill}>
                  <ScreenContainer variant="content" style={styles.overlayColumn}>
                    <SponsorPublicProfileView
                      userData={publicProfileData}
                      onClose={() => setPublicProfileData(null)}
                    />
                  </ScreenContainer>
                </View>
              ))}
          </View>
        </SafeAreaView>

        {/* ── Dual sides: the switcher sheet and the switch cover ───────── */}
        {hasBothSides && role ? (
          <SideSwitcherSheet
            visible={sideSwitcherOpen}
            roles={roles}
            activeRole={role}
            company={profileData?.professional?.company}
            summaries={sidesSummary}
            onSwitch={(to) => handleSwitchSide(to, "switcher")}
            onClose={() => setSideSwitcherOpen(false)}
          />
        ) : null}
        <SideSwitchCover to={switchingTo} />

        {/* ── Referral check-in modals ──────────────────────────────────── */}
        <ApplicantCheckInModal
          visible={showApplicantCheckIn}
          onDismiss={() => setShowApplicantCheckIn(false)}
          focusReferralId={checkInFocusId}
          referrals={referrals as CheckInReferral[]}
          loading={referralsLoading}
          onSubmitted={() =>
            queryClient.invalidateQueries({ queryKey: ["matchesScreen"] })
          }
        />
        <SponsorCheckInModal
          visible={showSponsorCheckIn}
          onDismiss={() => setShowSponsorCheckIn(false)}
          focusReferralId={checkInFocusId}
          referrals={referrals as SponsorCheckInReferral[]}
          loading={referralsLoading}
          onSubmitted={() =>
            queryClient.invalidateQueries({ queryKey: ["matchesScreen"] })
          }
        />
      </View>
    </ShellContext.Provider>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.paper,
  },
  safeArea: {
    flex: 1,
  },
  mainContent: {
    flex: 1,
  },
  scene: {
    backgroundColor: Colors.paper,
  },
  loggedOutBridge: {
    flex: 1,
    backgroundColor: Colors.ink,
  },
  // Overlays are StyleSheet.absoluteFill (full-bleed) — cap their
  // inner content at the reading-column width on iPad instead of letting
  // NotificationsFeedView / the public-profile views stretch edge to edge.
  // flex:1 makes the cap fill the overlay's height too, since ScreenContainer
  // itself is a plain (non-flex) View.
  overlayColumn: {
    flex: 1,
  },
});
