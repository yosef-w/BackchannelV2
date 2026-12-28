import { listingTitle } from "@/utils/listingText";
import {
  trackHomeIntroDismissed,
  trackHomeIntroShown,
  trackJobCardViewed,
  trackJobLiked,
  trackJobSkipped,
  trackJobWaitlistJoined,
  trackHeldLikesSent,
  trackLikeHeld,
  trackMatchCreated,
  trackProfileCardViewed,
  trackProfileLiked,
  trackProfileSkipped,
  trackSponsorRequested,
  trackTesterModeEnabled,
} from "@/lib/analytics/mixpanel";
import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  fetchJobsPack,
  fetchProfilesPack,
  getLikedJobs,
  getMyJobs,
  getPublicProfile,
  getWaitlistedJobs,
  joinWaitlist,
  likeJob,
  likeProfile,
  recordJobFeedAction,
  recordProfileFeedAction,
  reportUser,
  requestSponsorForJob,
} from "@/lib/api";
import {
    transformJobApiResponse,
    type Job,
    type JobApiResponse,
} from "@/types/jobs";
import {
    transformProfilePackRows,
    type EnrichedApplicantProfile,
    type EnrichedSponsorProfile,
    type ProfileDeckCard,
    type PublicProfileUserData,
} from "@/types/profiles";
import { Image as ExpoImage } from "expo-image";
import { useRouter } from "expo-router";
import {
  Briefcase,
  ChevronDown,
  ChevronRight,
  Flag,
  RefreshCcw,
} from "@/components/ui/icons";
import { hitSlopTo44 } from "@/lib/responsive";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AccessibilityInfo,
  AppState,
  Modal,
  Platform,
  SafeAreaView,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import Animated, {
  useReducedMotion,
  FadeInDown,
  FadeInUp,
  useAnimatedScrollHandler,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from "react-native-reanimated";
import { useQueryClient } from "@tanstack/react-query";
import { ApiError } from "@/lib/apiError";
import { useJobsStore } from "@/stores/useJobsStore";
import { transformMyJobRow } from "@/components/jobs/jobTransforms";
import { useToastStore } from "@/stores/useToastStore";
import { useSubscriptionStore } from "@/stores/useSubscriptionStore";
import { useUserProfileStore } from "@/stores/useUserProfileStore";
import { checkProfileCompleteness } from "@/utils/profileCompletion";
import { saveSponsorRequestOutcome } from "@/utils/sponsorRequestCache";
import { AlreadyLikedOverlay } from "./home/AlreadyLikedOverlay";
import { ApplicantProfileCard } from "./home/ApplicantProfileCard";
import { DeckDoneCard, type UpNext } from "./home/DeckDoneCard";
import { FullBioModal } from "./home/FullBioModal";
import { GateLine } from "./home/GateLine";
import {
  dropHeldDecisionFor,
  holdDecision,
  peekHeldDecision,
  takeHeldDecision,
  type HeldDecision,
} from "./home/heldDecision";
import { askedFirst, hasAsked, isDividerAt, roleToOpen, suggestedCount } from "./home/sponsor/deckOrder";
import { SponsorDivider } from "./home/sponsor/SponsorDivider";
import { pendingStops } from "./jobs/pendingStops";
import { JobCardContent } from "./home/JobCardContent";
import { JobBriefCard } from "./home/applicant/JobBriefCard";
import { buildJobFacts } from "./home/applicant/jobFacts";
import { PlateDeck } from "./home/plates/PlateDeck";
import { VerdictBar } from "./home/VerdictBar";
import {
  buildApplicantPlates,
  buildJobPlates,
  deriveAnchor,
} from "./home/plates/plateContent";
import { JobDescriptionModal } from "./home/JobDescriptionModal";
import { JobSwitcherSheet } from "./home/JobSwitcherSheet";
import { LikeLimitGateModal } from "./home/LikeLimitGateModal";
import { PremiumSheet } from "./premium/PremiumSheet";
import { MatchCelebrationModal } from "./home/MatchCelebrationModal";
import { SkeletonCard } from "./home/SkeletonCard";
import { WorkEmailVerificationModal } from "./home/WorkEmailVerificationModal";
import { ProfileCompletionModal } from "./ProfileCompletionModal";
import { CompanyLogo } from "./ui/CompanyLogo";
import { ReportUserSheet } from "./ui/ReportUserSheet";
import { ScreenContainer } from "./ui/ScreenContainer";
import { HOME_INTRO_PENDING_KEY, HomeIntro } from "./ui/HomeIntro";
import { SentNote } from "./home/SentNote";
import {
  enrichedFromPublicProfile,
  sponsorFromPublicProfile,
} from "./home/sponsor/enrichedProfile";
import { PressableScale } from "@/components/ui/PressableScale";
import { QuietAction } from "@/components/matches/JobSheetKit";
import {
  DAILY_LIKE_LIMITS,
  getDeckSize,
  APPLICANT_DECK_V2,
  PLATES_ENABLED,
  PREMIUM_ENABLED,
  SPONSOR_CARD_LAYOUT,
  SPONSOR_DECK_V2,
  getDailyLikeCap,
  REFERRALS_TAB_ENABLED,
} from "@/constants/config";
import {
  DecisionPills,
  SponsorApplicantCard,
  FLOATING_NAV_CLEARANCE,
  floatingActionsBottom,
} from "@/components/home/sponsor";
import {
  buildApplicantFacts,
  buildFitSummary,
  buildRoleContext,
} from "@/components/home/sponsor/facts";
import {
  getDailyLikesUsed,
  incrementDailyLikesUsed,
} from "@/lib/dailyLikeLimit";
import { shareInvite } from "@/lib/invite";
import { maybeRequestReview } from "@/lib/ratingPrompt";
import {
  getHeldLikes,
  holdLike,
  releaseHeldLikes,
  type HeldLike,
} from "@/lib/heldLikes";
import { Colors, Fonts, Spacing, Type } from "@/constants/theme";

interface HomeViewProps {
  userType: "applicant" | "sponsor";
  onNavigateToProfile?: () => void;
  /**
   * Shared value that drives the floating bottom nav bar's translateY in
   * MainApp. HomeView writes to it on scroll so the bar slides off-screen
   * as the user scrolls into a profile (revealing the sticky Pass/Connect
   * action bar) and reappears when they return to the top. Optional so
   * HomeView can still render standalone without breaking.
   */
  navTranslateY?: import("react-native-reanimated").SharedValue<number>;
  /**
   * Companion shared value for the TOP header (progress bar + role
   * switcher). Mirrors `navTranslateY` but moves the header upward
   * off-screen as the user scrolls down, reappearing when they return
   * to the top. HomeView writes to both from the same scroll handler so
   * header (up) and nav (down) move in sync.
   */
  headerTranslateY?: import("react-native-reanimated").SharedValue<number>;
  /**
   * Opens the given conversation (job + counterpart user) on the Messages
   * tab. Used by the match-celebration modal's "Message Now" button so it
   * actually opens the new thread instead of just dismissing the modal.
   */
  onNavigateToMessages?: (jobId: string, userId?: string) => void;
  /**
   * Fired the moment a mutual match happens. MainApp uses this as the
   * trigger to (finally) ask for push-notification permission — a match is
   * the first point in the app where the user has an obvious reason to want
   * to be notified, unlike the previous cold on-mount ask.
   */
  onMatchCreated?: () => void;
  /**
   * Opens the shell's public-profile overlay (ApplicantPublicProfileView on
   * the sponsor side). Sponsor deck v2's "View profile" uses it.
   */
  onShowPublicProfile?: (userData: PublicProfileUserData) => void;
}

// Horizontal padding of the deck page — PlateDeck cancels it so plates run
// edge to edge while the full read below keeps the normal column.
// Matches Matches/Messages tabs' outer horizontal padding — was 24 (off
// the Spacing scale), causing a visible content-margin shift on Home vs
// its sibling tabs.
const PAGE_PADDING = Spacing.xxl;
// How long a cached per-role deck stays "fresh" before a role re-fetches on
// re-entry (so new applicants surface). Keeps rapid role-switching instant
// without serving a stale deck all day.
const DECK_CACHE_TTL_MS = 5 * 60 * 1000;

/** How long a Pass or an Ask can be undone before it's sent. Under the
 * toast's own 5.5s; the toast is taken down when it's sent (hideUndoToast). */
const UNDO_MS = 5000;
type PendingUndo = {
  timer: ReturnType<typeof setTimeout>;
  commit: () => void;
  /** The toast offering Undo, so it can go once the decision is sent. */
  toastSeq: number;
};

/** Takes the Undo toast down once it can no longer undo anything (unless
 * another toast has replaced it). */
function hideUndoToast(toastSeq: number) {
  const toast = useToastStore.getState();
  if (toast.visible && toast.seq === toastSeq) toast.hideToast();
}

function isSameLocalDay(a: Date, b: Date): boolean {
  return a.toDateString() === b.toDateString();
}

/** Set once a sponsor has seen the match celebration — every connect after
 * that is a quiet toast. */
const SPONSOR_FIRST_CONNECT_KEY = "home.sponsorFirstConnectCelebrated";

const NO_PROFILES: ProfileDeckCard[] = [];

/** The list also carries deactivated roles, whose deck can never load, and
 * ones just stopped in My Roles that the server hasn't heard about yet. */
async function getLiveRoles() {
  const { jobs } = await getMyJobs();
  return {
    jobs: (jobs || []).filter(
      (j) => j.IS_ACTIVE !== false && !pendingStops.has(String(j.JOB_ID)),
    ),
  };
}

function firstNameOf(name: unknown): string {
  return typeof name === "string" ? name.trim().split(/\s+/)[0] || "" : "";
}

export function HomeView({
  userType,
  onNavigateToProfile,
  navTranslateY,
  headerTranslateY,
  onNavigateToMessages,
  onMatchCreated,
  onShowPublicProfile,
}: HomeViewProps) {
  const router = useRouter();
  const profileData = useUserProfileStore((state) => state.data);
  const workEmailVerified = useUserProfileStore(
    (state) => state.workEmailVerified,
  );
  const profileSyncedAt = useUserProfileStore((state) => state.lastSyncedAt);

  const showToast = useToastStore((state) => state.showToast);
  const profileStoreUserId = useUserProfileStore((state) => state.userId);

  // Jobs store
  const jobs = useJobsStore((state) => state.jobs);
  const jobsLoading = useJobsStore((state) => state.isLoading);
  const jobsError = useJobsStore((state) => state.error);
  const setJobs = useJobsStore((state) => state.setJobs);
  const setJobsLoading = useJobsStore((state) => state.setLoading);
  const setJobsError = useJobsStore((state) => state.setError);

  // Sponsored jobs (for sponsors)
  const sponsoredJobs = useJobsStore((state) => state.sponsoredJobs);
  // Full job rows for the sponsor's own roles — the active role's skills
  // feed the "why you're seeing them" plate (sponsoredJobs above is the
  // lightweight id/title list).
  const myJobs = useJobsStore((state) => state.myJobs);
  const addSponsoredJob = useJobsStore((state) => state.addSponsoredJob);
  const setMyJobs = useJobsStore((state) => state.setMyJobs);
  const activeSponsoredJobId = useJobsStore(
    (state) => state.activeSponsoredJobId,
  );
  const setActiveSponsoredJobId = useJobsStore(
    (state) => state.setActiveSponsoredJobId,
  );
  // Job-switcher (sponsor-only) — lets a sponsor with multiple sponsored
  // roles pick which one the deck represents. Switching changes
  // activeSponsoredJobId, which both re-fetches the profile pack for that
  // role AND becomes the JOB_ID stamped on every like the sponsor creates.
  const [showJobSwitcher, setShowJobSwitcher] = useState(false);
  // Measured height of the card stage (scroll + floating pills). The
  // sponsor deck's hero opening sizes itself to the space above the pills
  // from this — one measurement that holds on every phone, iPad
  // orientation and Split View width. Same-value updates bail out.
  const [stageHeight, setStageHeight] = useState<number | null>(null);
  // First-run editorial intro. Shown once per role the first time the deck is
  // live (so it lands as a "you've arrived" brand moment, not over a spinner).
  const [showIntro, setShowIntro] = useState(false);
  const introCheckedRef = useRef(false);
  const activeSponsoredJob = sponsoredJobs.find(
    (j) => j.jobId === activeSponsoredJobId,
  );

  // Profiles state (for sponsors)
  const [profiles, setProfiles] = useState<ProfileDeckCard[]>([]);
  const [profilesLoading, setProfilesLoading] = useState(false);
  const [profilesError, setProfilesError] = useState<string | null>(null);
  // Which sponsored-job id the current `profiles` list belongs to.
  // The empty state ("No applicants yet") needs this to distinguish
  // "we genuinely fetched and got zero" from "we haven't fetched for
  // this role yet". Without it, switching roles flashes the empty
  // state for one render between the role change and the effect
  // firing, and a failed fetch leaves the empty state stuck.
  const [profilesJobId, setProfilesJobId] = useState<string | null>(null);
  // The deck on screen, only ever for the role on screen. `profiles` still
  // holds the previous role's people while the new role loads (or if that
  // load fails); showing them would offer Connect for the wrong role.
  const roleProfiles =
    profilesJobId === activeSponsoredJobId ? profiles : NO_PROFILES;
  // Whether the sponsor's own roles are known yet. Until they are, "no
  // roles" isn't true, so don't invite a sponsor with roles to add one.
  const [rolesStatus, setRolesStatus] = useState<"loading" | "ready" | "error">(
    () =>
      userType === "sponsor" && sponsoredJobs.length === 0 ? "loading" : "ready",
  );
  const [rolesAttempt, setRolesAttempt] = useState(0);
  // Per-role deck cache so switching roles is instant + consistent: each
  // entry holds the role's deck plus the sponsor's position in it
  // (index/progress). On switch we snapshot the role we're leaving and
  // restore the one we're entering, instead of re-downloading and resetting
  // the progress bar every time. Entries expire after DECK_CACHE_TTL_MS so a
  // role eventually re-fetches (new applicants show up).
  const deckCacheRef = useRef<
    Map<
      string,
      {
        profiles: ProfileDeckCard[];
        index: number;
        progress: number;
        fetchedAt: number;
      }
    >
  >(new Map());
  // Cache of lazily-fetched full profiles keyed by USER_ID
  const [fullProfileCache, setFullProfileCache] = useState<
    Record<string, EnrichedApplicantProfile>
  >({});
  const [fullProfileLoading, setFullProfileLoading] = useState(false);
  // Full profiles already asked for, so one that fails isn't asked for again
  // in a loop. Cleared whenever a deck loads.
  const requestedProfilesRef = useRef<Set<string>>(new Set());
  // Cache of sponsor public profiles, keyed by sponsor user id. Powers the
  // "Meet your sponsor" back face on applicant job cards — the job payload
  // only carries a thin sponsor object, so we fetch the rest (bio, the
  // sponsor's Q&A insights, referral network, verified status) once per
  // sponsor and reuse it.
  const [sponsorProfileCache, setSponsorProfileCache] = useState<
    Record<string, EnrichedSponsorProfile>
  >({});

  // Navigation state from store
  const currentProfileIndex = useJobsStore((state) => state.currentIndex);
  const setCurrentProfileIndex = useJobsStore((state) => state.setCurrentIndex);
  const progress = useJobsStore((state) => state.progress);
  const setProgress = useJobsStore((state) => state.setProgress);
  const resetNavigation = useJobsStore((state) => state.resetNavigation);
  const lastFetched = useJobsStore((state) => state.lastFetched);
  const sessionLikes = useJobsStore((state) => state.sessionLikes);
  const sessionMatches = useJobsStore((state) => state.sessionMatches);
  const incrementSessionLikes = useJobsStore(
    (state) => state.incrementSessionLikes,
  );
  const incrementSessionMatches = useJobsStore(
    (state) => state.incrementSessionMatches,
  );

  // Premium — the end-of-deck card opens our PremiumSheet (plans + purchase
  // in one sheet); a completed purchase sends the held likes below.
  const isPremium = useSubscriptionStore((state) => state.isPremium);
  // 10 cards a day free, 30 for members (constants/config DAILY_DECK_SIZE).
  const deckSize = getDeckSize(isPremium);
  // Becoming a member mid-day: drop today's (10-card) deck so it's fetched
  // again at the member size. Cards already swiped are never re-served, so
  // the new deck is all fresh. Only on the free → member edge.
  const [deckRefresh, setDeckRefresh] = useState(0);
  const wasPremiumRef = useRef(isPremium);
  useEffect(() => {
    const was = wasPremiumRef.current;
    wasPremiumRef.current = isPremium;
    if (was || !isPremium) return;
    deckCacheRef.current.clear();
    useJobsStore.getState().setJobs([]);
    useJobsStore.getState().resetNavigation();
    setDeckRefresh((n) => n + 1);
  }, [isPremium]);
  const [premiumSheetOpen, setPremiumSheetOpen] = useState(false);

  // Daily like cap — see constants/config.ts's DAILY_LIKE_LIMITS and
  // lib/dailyLikeLimit.ts. The gate check itself lives in handleSwipe and
  // reads live values at the moment of the swipe (useSubscriptionStore's
  // getState() + a fresh AsyncStorage read) rather than trusting component
  // state, specifically so a same-render retry right after a purchase
  // (LikeLimitGateModal's onUnlocked → handleSwipe(true) again) can't see a
  // stale pre-purchase snapshot of isPremium. This state is only for the
  // sheet's visibility, not for the gating decision itself.
  const [likeLimitGateOpen, setLikeLimitGateOpen] = useState(false);
  // Held likes — the cards the cap refused today, kept instead of dropped
  // (lib/heldLikes.ts). The gate shows the card it just held; the
  // end-of-deck card lists them all; a purchase sends them (sendHeldLikes).
  const [heldLikes, setHeldLikes] = useState<HeldLike[]>([]);
  const [likeGateCard, setLikeGateCard] = useState<HeldLike | null>(null);
  // True when today's queue already holds as many as Premium could still
  // send before midnight — the gate then can't promise "this one goes now".
  const [likeGateFull, setLikeGateFull] = useState(false);
  useEffect(() => {
    if (!PREMIUM_ENABLED || userType !== "applicant") return;
    getHeldLikes(userType).then(setHeldLikes).catch(() => {});
  }, [userType]);

  const releaseHeld = (id: string) => {
    if (!PREMIUM_ENABLED || userType !== "applicant") return;
    setHeldLikes((prev) =>
      prev.some((h) => h.id === id) ? prev.filter((h) => h.id !== id) : prev,
    );
    releaseHeldLikes(userType, [id]).catch(() => {});
  };

  // Tapping "Unlock more cards" opens the paywall. On a successful purchase we
  // reset the deck so they can keep swiping immediately — over the SAME
  // already-loaded set of cards, since a genuinely larger/fresh daily card
  // volume for premium needs backend support that doesn't exist yet (see
  // docs/BACKEND_CHANGES_NEEDED.md §Y). What premium actually raises today
  // is the daily LIKE cap (DAILY_LIKE_LIMITS in constants/config.ts) — the
  // paywall copy only promises that, not a bigger deck, so this is honest
  // as-is.
  // The purchase's payoff is the held likes going out — the recap stays
  // put (sessionLikes climbs as they land) rather than rewinding the same
  // deck, which promised more than Premium delivers (§Y).
  const handleUnlockMoreCards = () => setPremiumSheetOpen(true);

  // Referrals and the inbox keep their own copies of what a decision here
  // changes. A sponsor's plain connect only marks them out of date, to reload
  // when next opened: the badge keeps one query per role live, a lot to ask
  // for on every swipe. Anything sent as Home closes reloads at once, since
  // the screen that opened may already have read the old list.
  const queryClient = useQueryClient();
  const homeOpen = useRef(true);
  useEffect(() => {
    homeOpen.current = true;
    return () => {
      homeOpen.current = false;
    };
  }, []);
  const markListsStale = (matched: boolean) => {
    queryClient.invalidateQueries({
      queryKey: ["matchesScreen"],
      refetchType:
        matched || userType === "applicant" || !homeOpen.current ? "active" : "none",
    });
    if (matched) queryClient.invalidateQueries({ queryKey: ["conversations"] });
  };

  const toHeldLike = (job: Job): HeldLike => ({
    id: String(job.id),
    kind: "job",
    title: job.title || "This role",
    sub: job.company || "",
    image: job.logo || job.image || null,
  });

  // Send every held like now that the cap allows it — after a purchase
  // from either gate. Applicants only (sponsors are never capped).
  // Respects the (new, higher) cap: sends as many as fit, leaves the rest
  // held. Matches are counted and toasted rather than opening the match
  // modal, since the Two Doors celebration is already playing on top.
  const sendHeldLikes = async (trigger: "like_limit_gate" | "deck_done") => {
    if (userType !== "applicant") return;
    const queue = heldLikes.filter((h) => !likedIds.has(h.id));
    if (queue.length === 0) return;
    const cap = getDailyLikeCap(useSubscriptionStore.getState().isPremium);
    const usedToday = await getDailyLikesUsed(userType);
    const room = Math.max(0, cap - usedToday);
    const toSend = queue.slice(0, room);
    if (toSend.length === 0) return;

    const sentIds: string[] = [];
    let matches = 0;
    for (const item of toSend) {
      try {
        const response = await likeJob(item.id);
        sentIds.push(item.id);
        setLikedIds((prev) => new Set([...prev, item.id]));
        setAppliedJobIds((prev) => new Set([...prev, item.id]));
        incrementSessionLikes();
        incrementDailyLikesUsed(userType).catch(() => {});
        recordJobFeedAction(item.id, "liked").catch(() => {});
        trackJobLiked({
          jobId: item.id,
          isSponsored: true,
          matched: Boolean(response.matched),
        });
        if (response.matched) {
          matches += 1;
          incrementSessionMatches();
          onMatchCreated?.();
        }
      } catch (err) {
        // A gone/unsponsored card just drops out of the queue, and so does
        // one the server will never accept (a job at the person's own
        // employer, for a sponsor on their job-search side); a network
        // failure leaves it held for a retry from the deck-done card.
        console.warn("[HomeView] Held like failed:", item.id, err);
        const msg = err instanceof Error ? err.message.toLowerCase() : "";
        if (
          (err instanceof ApiError && err.status === 404) ||
          msg.includes("not found") ||
          msg.includes("inactive") ||
          msg.includes("own employer") ||
          msg.includes("already liked")
        ) {
          sentIds.push(item.id);
        }
      }
    }

    if (sentIds.length > 0) {
      const remaining = await releaseHeldLikes(userType, sentIds).catch(
        () => heldLikes.filter((h) => !sentIds.includes(h.id)),
      );
      setHeldLikes(remaining);
    }
    const sentCount = sentIds.length;
    if (sentCount > 0) markListsStale(matches > 0);
    trackHeldLikesSent({ role: userType, count: sentCount, matches, trigger });
    if (sentCount > 0) {
      const lead = `Interest sent to ${sentCount} held ${sentCount === 1 ? "role" : "roles"}`;
      showToast(
        matches > 0
          ? `${lead}. ${matches === 1 ? "One is already a match" : `${matches} are already matches`}. See ${REFERRALS_TAB_ENABLED ? "Referrals" : "Matches"}.`
          : `${lead}.`,
        "success",
      );
    }
  };

  const scrollRef = useRef<ScrollView>(null);
  // Initialize loading based on whether we already have data
  const [isLoading, setIsLoading] = useState(() => {
    return userType === "applicant" ? jobs.length === 0 : false;
  });
  // The quiet "Interest sent to Priya" note (SentNote) that replaced the
  // blocking full-screen "Interest Sent!" modal (2026-12): a like no longer
  // holds the deck for 1.8s — the note floats over the stage while the
  // next card is already arriving. `id` re-keys it so back-to-back sends
  // each animate in.
  const [sentNote, setSentNote] = useState<{ id: number; text: string } | null>(
    null,
  );
  const sentNoteSeq = useRef(0);
  // Which way the decided card leaves: -1 Pass (left), 1 accept (right),
  // 0 while the next card settles in. Read by mainAnimatedStyle.
  const exitDir = useSharedValue(0);
  const reduceMotion = useReducedMotion();
  const [matchedUser, setMatchedUser] = useState<{
    name: string;
    image: string;
    role: string;
    jobTitle?: string;
    /** jobId/userId for the new conversation — lets "Message Now" actually
     * open it instead of just dismissing the modal. */
    jobId?: string;
    userId?: string;
  } | null>(null);
  // 2026-05-26 redesign: the card-flip metaphor was retired in favor of a
  // Hinge-style vertical scroll. All content (front-face hero + former
  // back-face content + former "show more" expanded section) now lives in
  // a single scrollable column, so the flip and show-more toggles are
  // gone — but a few modals (full bio / full job description) are still
  // useful for very long copy, so their visibility state stays.
  const [showDescriptionModal, setShowDescriptionModal] = useState(false);
  const [showFullBio, setShowFullBio] = useState(false);

  // Report — the small flag button floating over the card (see cardStage's
  // render below). Reporting also blocks server-side, so a successful
  // report advances the deck the same way a Pass does (handleSwipe(false))
  // instead of leaving the reported card sitting there.
  const [reportSheetOpen, setReportSheetOpen] = useState(false);
  const [isReporting, setIsReporting] = useState(false);

  // Profile completion state
  const [showProfileCompletionModal, setShowProfileCompletionModal] =
    useState(false);
  const [isTester, setIsTester] = useState(false);

  // Email verification gate (sponsors only)
  const [showEmailVerificationModal, setShowEmailVerificationModal] =
    useState(false);
  const profileCompletion = profileData
    ? checkProfileCompleteness(profileData, userType)
    : { isComplete: false, percentage: 0, missingFields: [] };
  // Sponsors need a first and last name before they connect: it's how the
  // applicant knows who's reaching out. Only once the server profile is in,
  // so a slow launch never reads as "no name".
  const missingName =
    userType === "sponsor" && profileData && profileSyncedAt
      ? profileCompletion.missingFields.filter(
          (f) => f.field === "firstName" || f.field === "lastName",
        )
      : [];
  const nameMissing = missingName.length > 0;

  // "Ask for a sponsor" is one tap now (2026-12): no two-step modal. The
  // request goes out after the Undo window (deferWithUndo below).
  const [waitlistedJobIds, setWaitlistedJobIds] = useState<Set<string>>(
    new Set(),
  );
  const [appliedJobIds, setAppliedJobIds] = useState<Set<string>>(new Set());
  const [requestedSponsorJobIds, setRequestedSponsorJobIds] = useState<
    Set<string>
  >(new Set());
  // Ids (job ids for applicants, applicant user ids for sponsors) already
  // successfully liked this session. "Review again" (see the deck-done
  // state) resets currentIndex/progress to replay the same deck, but this
  // set is untouched by that reset — it's what stops a re-swipe on an
  // already-actioned card from firing a second like API call / a second
  // match celebration for something already matched.
  const [likedIds, setLikedIds] = useState<Set<string>>(new Set());
  // A sponsor connects with someone FOR A ROLE: the same person can ask for
  // two of them, so their key carries the role. Applicants': the job id.
  const likedKey = (itemId: unknown, jobId = activeSponsoredJobId) =>
    userType === "sponsor" ? `${jobId ?? ""}:${itemId}` : String(itemId);
  // Id of the card currently mid-transition away from, set by nextProfile()
  // for the ~220ms it takes the cross-fade to fade out BEFORE currentIndex
  // actually advances. Without this, a card that just got added to
  // likedIds (a fresh like, or the "already liked" overlay's own Continue
  // tap) would briefly re-qualify as "already liked" during that gap —
  // showCelebration/matchedUser only cover the celebration/match-modal
  // window that precedes it, not this trailing fade-out window.
  const [leavingItemId, setLeavingItemId] = useState<string | null>(null);
  // Guards handleSwipe against a second tap landing while the first is
  // still resolving — the like API's network round-trip, or the
  // match-modal window before nextProfile actually fires.
  // Without this, tapping accept then pass on the same still-visible card
  // (well within human reach, not an exotic double-tap) could: show the
  // "Interest sent" note with a name read live off whatever card
  // nextProfile has *already* advanced to by the time it resolves; call
  // nextProfile a second time and silently skip a card the user never
  // actually saw a decision register for; or double-fire the like API and
  // its analytics before likedIds (only set after the first call resolves)
  // is around to de-dupe. A ref backs the actual guard check so a same-tick
  // double-tap is blocked even before React re-renders with the state
  // mirror; the state mirror only drives VerdictBar's visual disabled look.
  const isActionPendingRef = useRef(false);
  const [isActionPending, setIsActionPendingState] = useState(false);
  const setActionPending = (pending: boolean) => {
    isActionPendingRef.current = pending;
    setIsActionPendingState(pending);
  };

  // Takes someone who asked off the role's "N asked" count once they've been
  // decided on. Once each: "Review again" can put the same card up twice.
  const countedAskersRef = useRef<Set<string>>(new Set());
  const countAskerDecided = (jobId: string, applicantId: unknown) => {
    const key = `${jobId}:${applicantId}`;
    if (countedAskersRef.current.has(key)) return;
    countedAskersRef.current.add(key);
    useJobsStore.getState().decrementWaiting(jobId);
  };

  // The decision waiting out its Undo window (deferWithUndo). Sent at once
  // when another decision replaces it, and when Home unmounts.
  const pendingUndoRef = useRef<PendingUndo | null>(null);
  const flushPendingUndo = useCallback(() => {
    const p = pendingUndoRef.current;
    if (!p) return;
    clearTimeout(p.timer);
    pendingUndoRef.current = null;
    p.commit();
    hideUndoToast(p.toastSeq);
  }, []);
  useEffect(() => () => flushPendingUndo(), [flushPendingUndo]);

  // Drives the cross-fade between profiles. The old swipeX horizontal
  // translation + rotateY card-flip shared values were removed with the
  // card UI; only the opacity-driven fade survives the redesign.
  const swipeOpacity = useSharedValue(1);
  // Tracks the previous scroll Y on the worklet thread so the scroll
  // handler can derive direction (scroll-up vs scroll-down) frame-by-
  // frame. Used by the Hinge-style nav-bar hide animation below.
  const prevScrollY = useSharedValue(0);
  // Mirror of the vertical offset for PlateDeck (drives its sticky anchor).
  const plateScrollY = useSharedValue(0);
  // Where the user is inside the current card — ticks the gauge segment.
  const [plateProgress, setPlateProgress] = useState({ index: 0, count: 1 });
  const handlePlateChange = useCallback(
    (index: number, count: number) => setPlateProgress({ index, count }),
    [],
  );
  // Pulsing LIVE dot for the "No Applicants Yet" empty state. Loops
  // a gentle opacity oscillation so the indicator reads as active /
  // running, the way streaming UIs and status dashboards do it.
  const livePulse = useSharedValue(1);
  useEffect(() => {
    livePulse.value = withRepeat(
      withSequence(
        withTiming(0.35, { duration: 900 }),
        withTiming(1, { duration: 900 }),
      ),
      -1,
      false,
    );
  }, [livePulse]);
  const livePulseStyle = useAnimatedStyle(() => ({
    opacity: livePulse.value,
  }));

  // Use profiles for sponsors, jobs for applicants. The wrong-role side is
  // always an empty array — the deck only ever renders real backend data,
  // and the loading/empty/error states below handle a zero-length deck.
  const applicantJobs = userType === "applicant" ? jobs : [];
  const sponsorProfiles = userType === "sponsor" ? roleProfiles : [];
  // Only fire the empty state when we've actually fetched FOR THE CURRENT
  // ROLE and got zero back. Without this gate the state flashes during
  // role transitions (new id is set, effect hasn't yet flipped loading)
  // and sticks permanently if the fetch errors before profiles is
  // written — both of which manifest as "Your sponsored job is live,
  // but no applicants have shown interest yet" appearing on every role.
  const hasNoApplicants =
    userType === "sponsor" &&
    sponsoredJobs.length > 0 &&
    roleProfiles.length === 0 &&
    !profilesLoading &&
    profilesJobId === activeSponsoredJobId &&
    !profilesError;

  const activeDeckLength =
    userType === "sponsor" ? sponsorProfiles.length : applicantJobs.length;
  const currentData =
    userType === "sponsor"
      ? sponsorProfiles[currentProfileIndex % sponsorProfiles.length]
      : applicantJobs[currentProfileIndex % applicantJobs.length];
  // Capped at the deck's ACTUAL length, not just the deck size — a sponsor
  // with a small applicant pool, or an applicant in a thin niche, can
  // easily get fewer than 10 back from the backend. Without the cap,
  // currentData's index-modulo-length wraps around and starts silently
  // re-showing already-passed cards (progress keeps climbing toward 10,
  // dishonestly implying fresh content) long before progress > the deck size
  // would ever trip. activeDeckLength is 0 during initial load — Math.min
  // then evaluates to 0, and progress starts at 0 too, so this doesn't
  // prematurely read as "finished" before a deck has loaded.
  const isDeckFinished =
    activeDeckLength > 0 && progress > Math.min(deckSize, activeDeckLength);
  // Same real-length cap for every place the deck's total is DISPLAYED —
  // isDeckFinished alone being capped left the counter/dots/DeckDoneCard
  // still claiming the full deck size (10), so a 3-card deck showed "1/10 … 3/10"
  // against 10 dots (7 of which could never fill) and then a "you reviewed
  // 10" done card. Falls back to the deck size while activeDeckLength is still
  // 0 (nothing loaded yet), matching isDeckFinished's own load-guard.
  const displayDeckSize =
    activeDeckLength > 0 ? Math.min(deckSize, activeDeckLength) : deckSize;
  // How many cards are still to come after this one: the lifted card
  // draws up to two of them peeking out underneath.
  const cardsBehind = Math.max(0, displayDeckSize - Math.max(progress, 1));

  // True when the current card is one we've already liked this session —
  // most commonly because "Review again" replayed the deck from the top.
  // Drives the "already seen" overlay below instead of silently letting a
  // re-swipe fire a duplicate like.
  //
  // `likedIds` is updated the moment a like API call succeeds — which is
  // BEFORE the match modal (if any) plays for that same still-on-screen
  // card, and that card also stays on screen for a further ~220ms fade-out
  // (nextProfile only swaps currentData once its fade-out finishes — see
  // nextProfile). matchedUser (the modal window) and leavingItemId (the
  // trailing fade-out window) both suppress the overlay, or it would flash
  // in just before the new card swaps in.
  const currentItemId = currentData
    ? userType === "applicant"
      ? (currentData as Job)?.id
      : (currentData as ProfileDeckCard)?.USER_ID ||
        (currentData as ProfileDeckCard)?.id
    : null;
  // Who the floating Report button (cardStage's render below) reports —
  // the applicant behind the card (sponsor viewing) or the job's sponsor
  // (applicant viewing). Nulls out to hide the button entirely rather than
  // rendering one that can't actually report anyone (e.g. a sponsored job
  // whose sponsor id hasn't loaded yet).
  const reportTarget = currentData
    ? userType === "applicant"
      ? {
          userId: (currentData as Job)?.sponsorInfo?.userId,
          name: (currentData as Job)?.sponsorInfo?.name || "this sponsor",
        }
      : {
          userId: (currentData as ProfileDeckCard)?.USER_ID,
          name: (currentData as ProfileDeckCard)?.name || "this person",
        }
    : null;
  // "Skim & Dive" plates for the current card (PLATES_ENABLED) — derived
  // from the same data the full read renders, so skim and dive never disagree.
  // ── Sponsor deck v2 (Tori's redesign, components/home/sponsor) ──────
  // One flag for the whole swap; the applicant-side job deck never sees it.
  const sponsorV2 = userType === "sponsor" && SPONSOR_DECK_V2;
  // ── Applicant deck v2 (the role brief, components/home/applicant) ───
  // The mirror of sponsor v2: same single scroll, ledger and capsule.
  const applicantV2 = userType === "applicant" && APPLICANT_DECK_V2;
  /** Either side on its v2 card — the shared chrome (bleed, capsule, no
   * gauge, no plates) keys off this. */
  const deckV2 = sponsorV2 || applicantV2;
  // The active role, enriched from myJobs (salary, arrangement, level,
  // logo, skills) — falls back to the thin store entry until it hydrates,
  // so the role row never blocks on it.
  const sponsorRole = useMemo(() => {
    if (!sponsorV2 || !activeSponsoredJob) return null;
    const job = myJobs.find(
      (j) => String(j.id) === String(activeSponsoredJob.jobId),
    );
    return buildRoleContext(job, {
      jobId: activeSponsoredJob.jobId,
      title: activeSponsoredJob.title,
      company: activeSponsoredJob.company,
    });
  }, [sponsorV2, activeSponsoredJob, myJobs]);
  const sponsorFacts = useMemo(() => {
    if (!sponsorV2 || !currentData) return null;
    const card = currentData as ProfileDeckCard;
    const uid = card.USER_ID ? String(card.USER_ID) : "";
    return buildApplicantFacts(card, (uid && fullProfileCache[uid]) || null);
  }, [sponsorV2, currentData, fullProfileCache]);
  const sponsorFit = useMemo(
    () => (sponsorFacts ? buildFitSummary(sponsorFacts, sponsorRole) : null),
    [sponsorFacts, sponsorRole],
  );
  const plates = useMemo(() => {
    if (!PLATES_ENABLED || !currentData || deckV2) return [];
    if (userType === "sponsor") {
      const card = currentData as ProfileDeckCard;
      const uid = card.USER_ID ? String(card.USER_ID) : "";
      return buildApplicantPlates(card, (uid && fullProfileCache[uid]) || null, {
        roleTitle: activeSponsoredJob?.title,
        roleSkills: myJobs.find(
          (j) => String(j.id) === String(activeSponsoredJobId ?? ""),
        )?.skills,
      });
    }
    const job = currentData as Job;
    const sid = job.sponsorInfo?.userId ? String(job.sponsorInfo.userId) : "";
    return buildJobPlates(job, (sid && sponsorProfileCache[sid]) || null, {
      mySkills: profileData?.skills,
    });
  }, [
    currentData,
    userType,
    fullProfileCache,
    sponsorProfileCache,
    activeSponsoredJob,
    activeSponsoredJobId,
    myJobs,
    profileData?.skills,
    deckV2,
  ]);
  const plateAnchor = useMemo(() => deriveAnchor(plates), [plates]);
  const jobFacts = useMemo(() => {
    if (!applicantV2 || !currentData) return null;
    const job = currentData as Job;
    const sid = job.sponsorInfo?.userId ? String(job.sponsorInfo.userId) : "";
    return buildJobFacts(
      job,
      (sid && sponsorProfileCache[sid]) || null,
      profileData?.skills,
    );
  }, [applicantV2, currentData, sponsorProfileCache, profileData?.skills]);
  // Already asked for a sponsor on this one: there's nothing left to send.
  const askedForSponsor =
    !!jobFacts?.unsponsored && waitlistedJobIds.has(jobFacts.id);
  const jobStatusLabel = !jobFacts?.id
    ? null
    : waitlistedJobIds.has(jobFacts.id)
      ? "Waitlisted"
      : requestedSponsorJobIds.has(jobFacts.id)
        ? "Sponsor requested"
        : appliedJobIds.has(jobFacts.id)
          ? "Applied"
          : null;

  // The divider between the people who asked and the people we suggest
  // (deckOrder): shown in place of the first suggested card, once per deck
  // position. Not a card — the deck index doesn't move for it.
  const [dividerPassed, setDividerPassed] = useState<string | null>(null);
  const dividerKey = `${profilesJobId ?? ""}:${currentProfileIndex}`;
  const showDivider =
    sponsorV2 &&
    !isDeckFinished &&
    profilesJobId === activeSponsoredJobId &&
    currentProfileIndex < sponsorProfiles.length &&
    isDividerAt(sponsorProfiles, currentProfileIndex) &&
    dividerPassed !== dividerKey;
  const dividerSwitchTo = showDivider
    ? sponsoredJobs
        .filter((j) => j.jobId !== activeSponsoredJobId && (j.likesCount ?? 0) > 0)
        .sort((a, b) => (b.likesCount ?? 0) - (a.likesCount ?? 0))[0] ?? null
    : null;

  // The gate line over the card: what's left before an accept can go out.
  const gateLine =
    isTester
      ? null
      : userType === "applicant" && profileData && !profileCompletion.isComplete
        ? {
            text: `Finish your card to send interest · ${profileCompletion.missingFields.length} left`,
            onPress: () => setShowProfileCompletionModal(true),
          }
        : nameMissing
          ? {
              text: "Add your name to connect",
              onPress: () => setShowProfileCompletionModal(true),
            }
        : // Only once the server profile is in — workEmailVerified starts
          // false until then, which flashed this at verified sponsors.
          userType === "sponsor" && profileSyncedAt && !workEmailVerified
          ? {
              text: "Verify your work email to connect",
              onPress: () => setShowEmailVerificationModal(true),
            }
          : null;

  // Who the held decision is for, named in the gate's sheet ("Finish your
  // card, then Daniel sees it"). Read when a gate sheet opens.
  const held = peekHeldDecision();
  const heldForLabel = !held
    ? null
    : held.kind === "connect"
      ? held.name
      : held.ask
        ? null
        : ((currentData as Job | undefined)?.id != null &&
            String((currentData as Job).id) === held.jobId &&
            (currentData as Job).sponsorInfo?.name
            ? firstNameOf((currentData as Job).sponsorInfo?.name)
            : held.label);

  // The done card's one Up next. Sponsors: another role where people are
  // waiting. Applicants: the card sponsors read when they open the interest.
  const otherWaitingRole =
    userType === "sponsor"
      ? sponsoredJobs
          .filter((j) => j.jobId !== activeSponsoredJobId && (j.likesCount ?? 0) > 0)
          .sort((a, b) => (b.likesCount ?? 0) - (a.likesCount ?? 0))[0] ?? null
      : null;
  const doneUpNext: UpNext | null =
    userType === "sponsor"
      ? otherWaitingRole
        ? {
            eyebrow: "Up next",
            title: `${otherWaitingRole.likesCount} asked for ${otherWaitingRole.title}`,
            detail: "They're waiting on your read.",
            cta: "Switch",
            onPress: () => handleSwitchRole(otherWaitingRole.jobId),
          }
        : null
      : sessionLikes > 0 && onNavigateToProfile
        ? {
            eyebrow: "Up next",
            title: "Sponsors read your card next",
            detail: "A sharper prompt is the best thing you can add today.",
            cta: "Open my card",
            onPress: onNavigateToProfile,
          }
        : null;

  const isAlreadyLiked =
    !!currentItemId &&
    likedIds.has(likedKey(currentItemId)) &&
    !matchedUser &&
    String(currentItemId) !== leavingItemId;

  // True only when real cards are loaded and being displayed.
  // Used to HIDE the deck progress counter when the deck isn't active
  // (empty/error/loading states). It used to dim to 30% instead, but a
  // ghosted "0/10" over the sponsor's "Build your deck" empty state read
  // as an unfinished checklist ("did I not finish something?" — PM
  // feedback), especially right after the 10-step signup questionnaire's
  // own progress header. If there's no deck, deck progress says nothing —
  // so it says nothing. Opacity (not unmount) keeps the flex layout
  // stable so the role-switcher pill doesn't shift.
  // Every state that replaces the deck with something else (done, empty,
  // error) — shared by deckIsActive and showingDeckSkeleton below.
  const deckBlocked =
    isDeckFinished ||
    (userType === "sponsor" &&
      sponsoredJobs.length === 0 &&
      rolesStatus !== "loading") ||
    hasNoApplicants ||
    (userType === "sponsor" && !!profilesError && roleProfiles.length === 0) ||
    (userType === "applicant" && !!jobsError && jobs.length === 0) ||
    (userType === "applicant" && !jobsLoading && jobs.length === 0);
  const deckIsActive =
    !isDeckFinished &&
    !isLoading &&
    !(userType === "sponsor" && sponsoredJobs.length === 0) &&
    !hasNoApplicants &&
    !(
      userType === "sponsor" &&
      profilesError != null &&
      roleProfiles.length === 0
    ) &&
    !(userType === "applicant" && jobsError != null && jobs.length === 0) &&
    !(userType === "applicant" && !jobsLoading && jobs.length === 0);

  // Deck-header pieces (see the header render for why v2 changes them).
  // The hero layout's role row replaces the header pill only while a live
  // card is on screen and the role has resolved; empty/loading/done states
  // keep the pill so the sponsor can always switch roles.
  const showDeckGauge = !deckV2;
  // The loading card is up (same branch order as the render below). On the
  // hero layout it draws the role chip itself, so the header pill stays
  // away too — otherwise it shows while loading and vanishes when the card
  // lands, jolting the card up.
  const showingDeckSkeleton = !deckBlocked && (isLoading || !currentData);
  const showHeaderRolePill =
    userType === "sponsor" &&
    sponsoredJobs.length > 0 &&
    !(sponsorV2 && SPONSOR_CARD_LAYOUT === "hero" && showingDeckSkeleton) &&
    !(
      sponsorV2 &&
      deckIsActive &&
      SPONSOR_CARD_LAYOUT === "hero" &&
      !!sponsorRole &&
      // The role row only exists while the v2 card actually renders, and
      // is untappable under the already-liked overlay (pointerEvents
      // "none") — keep the header pill in both cases.
      !!sponsorFacts &&
      !isAlreadyLiked
    );
  const showDeckHeader = showDeckGauge || showHeaderRolePill;

  // ── Prefetch the hero image for upcoming cards ────────────────────────────
  // The hero photo (applicant avatar / job's sponsor avatar) used to be the
  // one part of a card that visibly lagged behind everything else on swipe —
  // every other field comes from data already sitting in memory, but the
  // image only started fetching once the new card mounted. Warming
  // expo-image's cache for the next couple of cards while the CURRENT one is
  // still on screen means it's already decoded and cached by the time the
  // user swipes to it.
  useEffect(() => {
    const deck =
      userType === "sponsor" ? sponsorProfiles : applicantJobs;
    if (deck.length === 0) return;
    const urls = [1, 2]
      .map((offset) => {
        const item = deck[(currentProfileIndex + offset) % deck.length];
        if (!item) return null;
        return userType === "sponsor"
          ? (item as ProfileDeckCard).image
          : (item as Job).sponsorInfo?.image;
      })
      .filter((url): url is string => !!url);
    if (urls.length > 0) ExpoImage.prefetch(urls);
  }, [currentProfileIndex, userType, sponsorProfiles, applicantJobs]);

  // ── First-run editorial intro ─────────────────────────────────────────────
  // Shown once, ONLY to users who just signed up: signup sets a one-time
  // "pending" flag, which we consume on the first Home view and then clear.
  // Existing users (login) never see it.
  useEffect(() => {
    if (introCheckedRef.current) return;
    introCheckedRef.current = true;
    (async () => {
      try {
        const pending = await AsyncStorage.getItem(HOME_INTRO_PENDING_KEY);
        if (pending === "1") {
          setShowIntro(true);
          trackHomeIntroShown("first_time");
        }
      } catch {
        // Storage unavailable — skip silently.
      }
    })();
  }, []);

  const handleIntroDone = (action: "complete" | "skip") => {
    setShowIntro(false);
    trackHomeIntroDismissed(action);
    AsyncStorage.removeItem(HOME_INTRO_PENDING_KEY).catch(() => {});
  };

  // Hydrate deck-action state (waitlisted / applied / sponsor-requested)
  // from the backend on mount — previously these Sets only ever grew from
  // in-session swipes, so a restart lost the "Waitlisted" / "Applied"
  // banner on every already-actioned card, and a re-swipe on one could
  // re-ask for a sponsor on a job the applicant already asked about. `getWaitlistedJobs` seeds both waitlistedJobIds and
  // requestedSponsorJobIds — the backend doesn't distinguish "waitlisted
  // only" from "waitlisted + requested a sponsor" (commitAsk always
  // does both together), so both banners resolve to the same signal here;
  // that matches how the two are actually always set in tandem.
  useEffect(() => {
    if (userType !== "applicant") return;
    (async () => {
      try {
        const [waitlistRes, likedRes] = await Promise.allSettled([
          getWaitlistedJobs(),
          getLikedJobs(),
        ]);
        if (waitlistRes.status === "fulfilled") {
          const ids = waitlistRes.value.jobs.map((j) => String(j.job_id));
          setWaitlistedJobIds((prev) => new Set([...prev, ...ids]));
          setRequestedSponsorJobIds((prev) => new Set([...prev, ...ids]));
        }
        if (likedRes.status === "fulfilled") {
          const ids = likedRes.value.map((j) => String(j.JOB_ID));
          setAppliedJobIds((prev) => new Set([...prev, ...ids]));
          setLikedIds((prev) => new Set([...prev, ...ids]));
        }
      } catch {
        // Non-fatal — banners just won't reflect prior sessions until the
        // next successful fetch; the deck itself still works.
      }
    })();
  }, [userType]);

  // Roles they already asked about don't need a second card: take the ones
  // still ahead out of the deck once we know. Never the card on screen, or
  // one behind it (the index must keep pointing at the same card).
  useEffect(() => {
    if (userType !== "applicant" || waitlistedJobIds.size === 0) return;
    const at = useJobsStore.getState().currentIndex;
    const kept = jobs.filter(
      (j, i) =>
        i <= at || j.isSponsored !== false || !waitlistedJobIds.has(String(j.id)),
    );
    if (kept.length !== jobs.length) setJobs(kept);
  }, [userType, jobs, waitlistedJobIds, setJobs]);

  // Bootstrap sponsor state on mount — ensures activeSponsoredJobId is set
  // even when the user lands on the dashboard before visiting the jobs tab.
  // Adds every sponsored job to the store (no REFERENCE_JOB_ID filter — that
  // would exclude manually-created jobs and cause the role dropdown to show
  // fewer roles than the "My Sponsored" tab on the Jobs board).
  //
  // SMART DEFAULT: after populating the store, set the active role to the
  // one with the highest PENDING_LIKES_COUNT (most unactioned applicants
  // waiting on the sponsor — PR #56's pending-only signal). The sponsor
  // lands on whatever role has the most work to do, instead of whatever
  // the backend happened to return first. Ties break by response order
  // (CREATED_AT DESC, so the most-recent role wins ties — including the
  // all-zero cold-start case).
  useEffect(() => {
    if (userType !== "sponsor") return;
    if (activeSponsoredJobId) return;
    const bootstrap = async () => {
      if (useJobsStore.getState().sponsoredJobs.length === 0) {
        setRolesStatus("loading");
      }
      try {
        const response = await getLiveRoles();
        setRolesStatus("ready");
        useJobsStore.getState().setRolesLoaded();
        if (!response.jobs.length) return;
        // Full rows for the sponsor deck's role context (salary, remote,
        // level, logo, skills). myJobs is otherwise only filled by
        // JobsView — only seed it if JobsView hasn't already.
        if (SPONSOR_DECK_V2 && useJobsStore.getState().myJobs.length === 0) {
          setMyJobs(response.jobs.map(transformMyJobRow));
        }
        response.jobs.forEach((j) => {
          addSponsoredJob({
            jobId: String(j.JOB_ID),
            // Empty string for manually-created jobs that have no ATS source.
            atsJobId: j.REFERENCE_JOB_ID ? String(j.REFERENCE_JOB_ID) : "",
            title: listingTitle(j.TITLE),
            company: listingTitle(j.COMPANY),
            likesCount: Number(j.PENDING_LIKES_COUNT ?? j.LIKES_COUNT) || 0,
          });
        });
        // Pick the role with the highest PENDING_LIKES_COUNT as the smart
        // default. Fall back to LIKES_COUNT if the new field is absent
        // (older backend, defensive). Reduce-with-strict-greater-than gives
        // "ties go to first seen" → first in the response (most recent)
        // wins ties, including the all-zero case.
        const pending = (j: (typeof response.jobs)[number]) =>
          Number(j.PENDING_LIKES_COUNT ?? j.LIKES_COUNT ?? 0);
        const winner = response.jobs.reduce(
          (best, j) => (pending(j) > pending(best) ? j : best),
          response.jobs[0],
        );
        if (winner) {
          setActiveSponsoredJobId(String(winner.JOB_ID));
        }
      } catch {
        setRolesStatus("error");
      }
    };
    bootstrap();
  }, [userType, rolesAttempt]);

  // The bootstrap above bails when activeSponsoredJobId is already set
  // (persisted from an earlier session), which would leave myJobs empty
  // until the sponsor opens the Jobs tab — and the sponsor deck's role
  // context (comp, remote, level, skills) with it. Hydrate once here in
  // that case. Skips when JobsView is mid-fetch or has already filled it;
  // silent on failure like the bootstrap.
  const myJobsHydrationAttempted = useRef(false);
  useEffect(() => {
    if (!SPONSOR_DECK_V2 || userType !== "sponsor") return;
    if (!activeSponsoredJobId) return; // the bootstrap covers this case
    if (myJobsHydrationAttempted.current) return;
    const store = useJobsStore.getState();
    if (store.myJobs.length > 0 || store.isMyJobsLoading) return;
    myJobsHydrationAttempted.current = true;
    (async () => {
      try {
        const response = await getLiveRoles();
        useJobsStore.getState().setRolesLoaded();
        if (useJobsStore.getState().myJobs.length === 0) {
          setMyJobs((response.jobs || []).map(transformMyJobRow));
        }
        // The remembered role keeps its place unless nobody is waiting on
        // it and someone is waiting on another (deckOrder.roleToOpen) —
        // land where the work is. Only before the first decision.
        const remembered = useJobsStore.getState().activeSponsoredJobId;
        const open = roleToOpen(
          (response.jobs || []).map((j) => ({
            jobId: String(j.JOB_ID),
            waiting: Number(j.PENDING_LIKES_COUNT ?? j.LIKES_COUNT ?? 0),
          })),
          remembered,
        );
        if (
          open &&
          open !== remembered &&
          useJobsStore.getState().progress <= 1 &&
          !isActionPendingRef.current
        ) {
          setActiveSponsoredJobId(open);
        }
      } catch {
        // silent — the card just shows fewer role-side fit rows
      }
    })();
  }, [userType, activeSponsoredJobId]);

  // Fetch jobs/profiles on mount (only if we don't have recent data).
  //
  // 2026-05-27 — Daily-pack cache window.
  // The applicant job deck is treated as STABLE for the rest of the
  // calendar day once fetched. Tab-switching, backgrounding for a few
  // minutes, or remounting HomeView all hit the cache and reuse the
  // existing deck + scroll position. The cache rolls over at midnight
  // local-time so the next morning's first mount fetches a fresh pack.
  //
  // This is forward-compatible with the upcoming backend daily-pack
  // flag (every user gets 10 jobs per day, refreshes at the day
  // boundary). Once that flag is on server-side, this client-side
  // gate becomes redundant but harmless — both will agree.
  //
  // Previously this was a rolling 5-minute TTL, which caused decks to
  // silently swap underneath users whenever they returned to Home
  // after a coffee break.
  useEffect(() => {
    const loadData = async () => {
      if (userType === "applicant") {
        const lastFetchedDate = lastFetched ? new Date(lastFetched) : null;
        const now = new Date();
        const isSameDay =
          !!lastFetchedDate &&
          lastFetchedDate.getFullYear() === now.getFullYear() &&
          lastFetchedDate.getMonth() === now.getMonth() &&
          lastFetchedDate.getDate() === now.getDate();
        const isCacheValid = isSameDay && jobs.length > 0;

        if (isCacheValid) {
          console.log("[HomeView] Reusing today's cached deck — no refetch.");
          return;
        }

        try {
          console.log("[HomeView] Fetching jobs for applicant...");
          setJobsLoading(true);
          const apiJobs = await fetchJobsPack();
          console.log("[HomeView] Fetched", apiJobs.length, "jobs from API");
          const transformedJobs = apiJobs.map((job: JobApiResponse) =>
            transformJobApiResponse(job),
          );
          console.log("[HomeView] Transformed jobs:", transformedJobs.length);
          setJobs(transformedJobs);
          // Fresh deck → start at card 1. Without this, currentIndex
          // would persist from the previous (now-replaced) deck and
          // the user would land mid-pack on an arbitrary card.
          resetNavigation();
          console.log("[HomeView] Job deck URLs:");
          transformedJobs.forEach((job, i) => {
            console.log(
              `  ${i + 1}. ${job.title} @ ${job.company} → ${job.applicationUrl}`,
            );
          });
        } catch (err) {
          console.warn("[HomeView] Failed to fetch jobs:", err);
          setJobsError(
            err instanceof Error ? err.message : "Failed to fetch jobs",
          );
        } finally {
          setJobsLoading(false);
        }
      } else if (userType === "sponsor") {
        // Fetch profiles for sponsors only if they have a sponsored job
        if (!activeSponsoredJobId) {
          console.log(
            "[HomeView] No sponsored jobs yet, skipping profile fetch",
          );
          setProfilesLoading(false);
          return;
        }

        // Per-role cache: if we have a fresh deck for this role, restore it
        // (and the sponsor's exact position) instantly — no spinner, no
        // re-download, no progress reset. This is what makes switching back
        // to a role consistent instead of reshuffling a fresh pack.
        const cached = deckCacheRef.current.get(activeSponsoredJobId);
        if (cached && Date.now() - cached.fetchedAt < DECK_CACHE_TTL_MS) {
          setProfilesError(null);
          setProfiles(cached.profiles);
          setProfilesJobId(activeSponsoredJobId);
          setCurrentProfileIndex(cached.index);
          setProgress(cached.progress);
          setProfilesLoading(false);
          return;
        }

        // No fresh cache → fetch a new deck and start at card 1. Snapshot the
        // id we're fetching for so a response that resolves AFTER the user has
        // already switched roles is discarded instead of overwriting the
        // newer deck (the previous code snapshotted this id but never checked
        // it — the actual cause of the inconsistent reload).
        const fetchingForJobId = activeSponsoredJobId;
        try {
          console.log(
            "[HomeView] Fetching profiles for sponsored job:",
            fetchingForJobId,
          );
          setProfilesLoading(true);
          setProfilesError(null);
          requestedProfilesRef.current.clear();
          // Fresh deck → reset to card 1 (no cached position to restore).
          resetNavigation();
          const response = await fetchProfilesPack(fetchingForJobId);
          // Race guard: if the sponsor switched to a different role while this
          // was in flight, drop the response so it can't overwrite the newer
          // role's deck.
          if (
            useJobsStore.getState().activeSponsoredJobId !== fetchingForJobId
          ) {
            return;
          }
          console.log(
            "[HomeView] Fetched",
            response.profiles.length,
            "profiles from API",
          );
          console.log("[HomeView] First profile sample:", response.profiles[0]);

          // PR #39 (Opt C, 2026-05-05): the pack endpoint now includes
          // ap.INSIGHTS and up.BIO directly, so the back-of-card prompts +
          // the richer "About" text render on first paint. The lazy
          // `fetchFullProfileFor` call below still runs for the deeper
          // sections (experiences / education / certifications / languages
          // / achievements) which the pack does NOT include.
          // People who asked for the sponsor's referral first (deckOrder).
          const transformedProfiles = SPONSOR_DECK_V2
            ? askedFirst(transformProfilePackRows(response.profiles))
            : transformProfilePackRows(response.profiles);

          console.log(
            "[HomeView] Transformed first profile:",
            transformedProfiles[0],
          );
          setProfiles(transformedProfiles);
          // Mark which role this list represents so the empty-state
          // check can tell genuine "no applicants" apart from "still
          // loading after a role switch".
          setProfilesJobId(fetchingForJobId);
          // People who asked are served first, so a pack that runs past them
          // holds everyone still waiting. The server's own count also
          // includes people the sponsor already passed on.
          const askedCount = transformedProfiles.filter(hasAsked).length;
          if (
            askedCount < transformedProfiles.length ||
            transformedProfiles.length < getDeckSize(false)
          ) {
            useJobsStore.getState().setWaitingCount(fetchingForJobId, askedCount);
          }
          // Cache the fresh deck (at the start) so re-entering this role is
          // instant and consistent until the TTL expires.
          deckCacheRef.current.set(fetchingForJobId, {
            profiles: transformedProfiles,
            index: 0,
            progress: 1,
            fetchedAt: Date.now(),
          });
        } catch (err) {
          console.warn("[HomeView] Failed to fetch profiles:", err);
          // Don't clobber a newer role's error state with a stale failure.
          if (
            useJobsStore.getState().activeSponsoredJobId === fetchingForJobId
          ) {
            setProfilesError(
              err instanceof Error ? err.message : "Failed to fetch profiles",
            );
          }
          // profilesError drives the error state — deck stays empty
        } finally {
          // Only flip loading off if we're still on the role we fetched for.
          if (
            useJobsStore.getState().activeSponsoredJobId === fetchingForJobId
          ) {
            setProfilesLoading(false);
          }
        }
      }
    };

    loadData();
    // deckRefresh: bumped to load again in place: a new day (below), Try
    // again / Refresh, or becoming a member mid-day (the bigger deck).
  }, [userType, activeSponsoredJobId, deckRefresh]); // Re-fetch when sponsored job changes

  // Load this role's deck again from the server, ignoring the cached one.
  const reloadRoleDeck = () => {
    if (activeSponsoredJobId) deckCacheRef.current.delete(activeSponsoredJobId);
    setProfiles([]);
    setProfilesJobId(null);
    setProfilesError(null);
    setDeckRefresh((n) => n + 1);
  };

  // Back in the app on a new day: Feed stays mounted in the background, so
  // yesterday's deck (or its "all caught up" card) would still be up, even
  // after tapping the morning "new roles are ready" reminder.
  const refreshForNewDay = () => {
    // A card mid-decision, or the match moment, finishes first; the next
    // return to the app checks again.
    if (isActionPendingRef.current || matchedUser) return;
    const loadedAt =
      userType === "applicant"
        ? useJobsStore.getState().lastFetched
        : activeSponsoredJobId &&
            deckCacheRef.current.get(activeSponsoredJobId)?.fetchedAt;
    if (!loadedAt || isSameLocalDay(new Date(loadedAt), new Date())) return;
    flushPendingUndo();
    if (userType === "applicant") {
      setDeckRefresh((n) => n + 1);
    } else {
      deckCacheRef.current.clear();
      reloadRoleDeck();
    }
  };
  const refreshForNewDayRef = useRef(refreshForNewDay);
  useEffect(() => {
    refreshForNewDayRef.current = refreshForNewDay;
  });
  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") refreshForNewDayRef.current();
      // Timers don't run in the background: a pass or an ask still inside
      // its Undo window would be lost if iOS then ends the app.
      else if (state === "background") flushPendingUndo();
    });
    return () => sub.remove();
  }, [flushPendingUndo]);

  // The unfinished-deck reminder (usePushSetup) counts the sponsor's cards.
  const roleDeckLength = roleProfiles.length;
  useEffect(() => {
    if (userType !== "sponsor") return;
    useJobsStore.getState().setSponsorDeckLength(roleDeckLength);
  }, [userType, roleDeckLength]);


  // Update local loading state based on store loading and whether we have data
  useEffect(() => {
    if (userType === "applicant") {
      // Show skeleton only while the fetch is actually in flight and we
      // have no data yet. Previously this was `|| jobs.length === 0`
      // which kept isLoading=true permanently when the API returned an
      // empty deck, making the skeleton spin forever.
      const shouldLoad = jobsLoading && jobs.length === 0;
      setIsLoading(shouldLoad);
    } else {
      // For sponsors, show loading while fetching profiles
      const shouldLoad = profilesLoading && roleProfiles.length === 0;
      setIsLoading(shouldLoad);
    }
  }, [userType, jobsLoading, jobs.length, profilesLoading, roleProfiles.length]);

  // Lazy-load the deeper applicant profile (experiences, education,
  // certifications, languages, achievements) on demand. As of PR #39 (Opt C,
  // 2026-05-05) the pack endpoint already includes BIO + INSIGHTS so the
  // back-of-card prompts and richer About text are populated upfront — this
  // lazy fetch only fills in the heavier sections that the pack still omits.
  const fetchFullProfileFor = useCallback(
    async (userId: string) => {
      if (
        !userId ||
        fullProfileCache[userId] ||
        fullProfileLoading ||
        requestedProfilesRef.current.has(userId)
      )
        return;
      requestedProfilesRef.current.add(userId);
      setFullProfileLoading(true);
      try {
        const pub = await getPublicProfile(String(userId));
        // One mapping, shared with the Profile tab's Preview.
        setFullProfileCache((prev) => ({
          ...prev,
          [userId]: enrichedFromPublicProfile(pub),
        }));
      } catch {
        // silent — feature degrades gracefully if backend call fails
      } finally {
        setFullProfileLoading(false);
      }
    },
    [fullProfileCache, fullProfileLoading],
  );

  // Eager-fetch the full applicant profile when a sponsor advances to a
  // new card so the back-of-card insights + richer front-of-card bio are
  // ready before the user flips.
  useEffect(() => {
    if (userType !== "sponsor") return;
    const userId = (currentData as ProfileDeckCard)?.USER_ID;
    if (userId) fetchFullProfileFor(String(userId));
  }, [userType, currentData, fetchFullProfileFor]);

  // Fetch the sponsor's public profile for the "Meet your sponsor" back
  // face. The job's `sponsorInfo` only has name/photo/role/years — bio,
  // the sponsor's personal Q&A insights, and referral network come from
  // GET /api/profiles/<id>/public/.
  const fetchSponsorProfileFor = useCallback(
    async (userId: string) => {
      if (!userId || sponsorProfileCache[userId]) return;
      try {
        const pub = await getPublicProfile(String(userId));
        setSponsorProfileCache((prev) => ({
          ...prev,
          [userId]: sponsorFromPublicProfile(pub),
        }));
      } catch {
        // silent — the back face degrades to the thin sponsorInfo data
      }
    },
    [sponsorProfileCache],
  );

  // Eager-fetch the sponsor profile when an applicant advances to a new
  // sponsored job card, so the back face is ready before they flip.
  useEffect(() => {
    if (userType === "sponsor") return;
    const sponsorId = (currentData as Job)?.sponsorInfo?.userId;
    if (sponsorId) fetchSponsorProfileFor(String(sponsorId));
  }, [userType, currentData, fetchSponsorProfileFor]);

  // Track the card impression in Mixpanel whenever the active card changes.
  // The server-side feed history is NOT written here: the backend hides a
  // "viewed" card for 14 days, so recording it on becoming current meant a
  // card the user never swiped vanished on the next open. Pass/like/waitlist
  // each record their own action at swipe time, which is what "seen" means.
  useEffect(() => {
    if (!currentData) return;
    useJobsStore.getState().markDeckOpened();
    if (userType === "applicant") {
      const jobId = currentData?.id;
      if (jobId) {
        const isSponsored =
          "isSponsored" in currentData
            ? Boolean(currentData.isSponsored)
            : false;
        trackJobCardViewed({ jobId: String(jobId), isSponsored });
      }
    } else {
      const card = currentData as ProfileDeckCard;
      const applicantUserId = card?.USER_ID || card?.id;
      if (applicantUserId && activeSponsoredJobId) {
        trackProfileCardViewed({
          applicantUserId: String(applicantUserId),
          jobId: activeSponsoredJobId,
        });
      }
    }
  }, [currentData, userType, activeSponsoredJobId]);

  // Hinge-style redesign — when a profile becomes current, kick off the
  // deep-profile fetch (experiences/education/certs/languages) eagerly
  // since they're inline in the scroll now instead of behind a Show More
  // toggle. Idempotent on the cache side so this is a no-op once loaded.
  const currentUserId =
    currentData && "USER_ID" in currentData ? currentData.USER_ID : undefined;
  useEffect(() => {
    if (userType !== "sponsor") return;
    if (currentUserId) fetchFullProfileFor(String(currentUserId));
    // fetchFullProfileFor is stable enough for our use; we re-fire only on
    // profile change, not when the function identity churns.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUserId, userType]);

  // Take everything from the reported person out of the deck, not just
  // advance past the card: an applicant's deck can hold several roles from
  // the same sponsor, and a sponsor's other role decks can hold the same
  // applicant. We just promised they won't be shown to each other again, and
  // "Review again" replays the same array.
  // No nextProfile: once the card is gone, the next one is already at this
  // index, and advancing too would skip it unseen.
  const removeReportedFromDeck = (reportedId: string) => {
    flushPendingUndo();
    const without = <T,>(
      deck: T[],
      index: number,
      isReported: (item: T) => boolean,
    ) => ({
      deck: deck.filter((item) => !isReported(item)),
      // Cards gone from behind this one pull the position back with them.
      index: index - deck.slice(0, index).filter(isReported).length,
    });
    const isReportedCard = (p: ProfileDeckCard) =>
      String(p.USER_ID || p.id) === reportedId;

    if (currentItemId) {
      dropHeldDecisionFor(String(currentItemId));
      setLeavingItemId(String(currentItemId));
    }
    setActionPending(true);
    exitDir.value = 0;
    swipeOpacity.value = withTiming(0, { duration: 220 });
    setTimeout(() => {
      let next: number;
      if (userType === "applicant") {
        const r = without(
          jobs,
          currentProfileIndex,
          (j) => String(j.sponsorInfo?.userId ?? "") === reportedId,
        );
        setJobs(r.deck);
        next = r.index;
      } else {
        for (const [jobId, entry] of deckCacheRef.current) {
          const r = without(entry.profiles, entry.index, isReportedCard);
          deckCacheRef.current.set(jobId, {
            ...entry,
            profiles: r.deck,
            index: r.index,
            progress: entry.progress - (entry.index - r.index),
          });
        }
        const r = without(profiles, currentProfileIndex, isReportedCard);
        setProfiles(r.deck);
        next = r.index;
      }
      setCurrentProfileIndex(next);
      setProgress(progress - (currentProfileIndex - next));
      scrollRef.current?.scrollTo({ y: 0, animated: false });
      swipeOpacity.value = withTiming(1, { duration: 280 });
      setLeavingItemId(null);
      setActionPending(false);
    }, 220);
  };

  const handleSubmitReport = async (
    reason: Parameters<typeof reportUser>[0]["reason"],
    detail: string,
  ) => {
    if (!reportTarget?.userId) return;
    setIsReporting(true);
    const ok = await reportUser({
      reportedUserId: String(reportTarget.userId),
      reason,
      detail,
    });
    setIsReporting(false);
    setReportSheetOpen(false);
    if (ok) {
      showToast("Reported and blocked. You won't be shown to each other again.", "success");
      removeReportedFromDeck(String(reportTarget.userId));
      // They're blocked: gone from Referrals and the inbox too.
      markListsStale(true);
    } else {
      showToast(
        "Couldn't record your report. Please try again later.",
        "error",
      );
    }
  };

  const handleSwipe = async (isAccept: boolean) => {
    // Gates that remember (2026-12, docs/HOME_DECK.md). Only an ACCEPT is
    // gated — passing tells nobody anything, so it never needed a finished
    // profile. The accept they made is held (heldDecision) and sent the
    // moment the gate clears, instead of being dropped.
    // Applicants: isComplete (every required field present), not a
    // percentage, so no single required field — photo, bio — is skippable.
    if (
      isAccept &&
      userType === "applicant" &&
      !profileCompletion.isComplete &&
      !isTester &&
      !askedForSponsor
    ) {
      const job = currentData as Job;
      if (job?.id) {
        holdDecision({
          kind: "interest",
          jobId: String(job.id),
          label: job.company || job.title || "this role",
          ask: job.isSponsored === false,
          sponsorUserId: job.sponsorInfo?.userId ? String(job.sponsorInfo.userId) : undefined,
        });
      }
      setShowProfileCompletionModal(true);
      return;
    }

    // Sponsors connect once they have a name and a verified work email.
    if (
      isAccept &&
      userType === "sponsor" &&
      (nameMissing || !workEmailVerified) &&
      !isTester
    ) {
      const card = currentData as ProfileDeckCard;
      const uid = card?.USER_ID || card?.id;
      if (uid) {
        holdDecision({
          kind: "connect",
          applicantUserId: String(uid),
          jobId: activeSponsoredJobId || null,
          name: firstNameOf(card?.name) || "this applicant",
        });
      }
      if (nameMissing) setShowProfileCompletionModal(true);
      else setShowEmailVerificationModal(true);
      return;
    }

    // Every path from here either commits to advancing the deck (eventually
    // calling nextProfile, which releases this) or explicitly releases it
    // itself (the apiError branch below) — a second tap landing anywhere in
    // between is exactly the rapid accept-then-pass race this guards
    // against. Checked via the ref, not the state mirror, so a same-tick
    // double-tap can't sneak in before React re-renders.
    if (isActionPendingRef.current) return;

    // If applicant tries to apply to Non-Sponsored Job, intercept
    if (
      userType === "applicant" &&
      isAccept &&
      "isSponsored" in currentData &&
      currentData.isSponsored === false
    ) {
      // Already waitlisted — skip silently and advance the deck.
      // Route through nextProfile so progress (and the dots/number) bumps
      // in lock-step with currentIndex, like every other action.
      if (waitlistedJobIds.has(String(currentData.id))) {
        setActionPending(true);
        recordJobFeedAction(String(currentData.id), "viewed").catch(() => {});
        nextProfile(true);
        return;
      }
      // One tap (2026-12): the deck moves on at once and the ask goes out
      // after the Undo window. It used to open a two-step modal.
      const job = currentData as Job;
      const jobId = String(job.id);
      const label = job.company || job.title || "this role";
      const at = { index: currentProfileIndex, progress };
      setActionPending(true);
      nextProfile(true);
      deferWithUndo(
        `Asked for a sponsor at ${label}.`,
        () => {
          void commitAsk(jobId, label);
        },
        at,
      );
      return;
    }

    // Already liked this item earlier in the session — most likely because
    // "Review again" replayed the deck from the top. Skip the API call
    // entirely (no duplicate like, no duplicate match celebration) and just
    // advance, the same way a fresh like would.
    if (isAccept && currentItemId && likedIds.has(likedKey(currentItemId))) {
      setActionPending(true);
      nextProfile(true);
      return;
    }

    // Daily like cap (constants/config.ts's DAILY_LIKE_LIMITS). Checked
    // here, not via VerdictBar's `disabled`, so Pass keeps working and the
    // rest of today's deck stays browsable — only the accept verb stops,
    // same precedent as the completeness/work-email gates above (open a
    // sheet, don't disable the whole bar). Inert while PREMIUM_ENABLED is
    // false, so beta/dev behavior is unchanged. Reads live state
    // (getState(), a fresh AsyncStorage read) instead of a memoized
    // component value — this same check re-runs on LikeLimitGateModal's
    // post-purchase retry (onUnlocked → handleSwipe(true) again), and a
    // stale pre-purchase isPremium snapshot there would just reopen the
    // gate it was supposed to have cleared.
    // Applicants only: the cap exists to keep them from expressing
    // interest in everything they see. Sponsors connect with as many of
    // their daily candidates as they like — they aren't the ones we're
    // asking to subscribe.
    if (isAccept && PREMIUM_ENABLED && userType === "applicant") {
      const currentIsPremium = useSubscriptionStore.getState().isPremium;
      const likeCap = getDailyLikeCap(currentIsPremium);
      const usedToday = await getDailyLikesUsed(userType);
      if (usedToday >= likeCap) {
        // Hold the refused card (free users only) — up to what Premium
        // could still send today, so "join and they all go now" is
        // literally true. Past that, the gate still opens but is honest
        // that this one waits.
        if (!currentIsPremium && currentData) {
          const card = toHeldLike(currentData as Job);
          const capacity = Math.max(
            0,
            DAILY_LIKE_LIMITS.premium - usedToday,
          );
          const alreadyHeld = heldLikes.some((h) => h.id === card.id);
          const full = !alreadyHeld && heldLikes.length >= capacity;
          setLikeGateCard(card);
          setLikeGateFull(full);
          if (!full && !alreadyHeld) {
            const next = [...heldLikes, card];
            setHeldLikes(next);
            holdLike(userType, card).catch(() => {});
            trackLikeHeld({ role: userType, heldCount: next.length });
          }
        } else {
          setLikeGateCard(null);
          setLikeGateFull(false);
        }
        setLikeLimitGateOpen(true);
        return;
      }
    }

    setActionPending(true);
    if (isAccept) {
      // Call like API when accepting
      let didMatch = false;
      // A sponsor's connect that matched, after their first: a toast with
      // "Say hi" instead of the full-screen celebration (quiet connect).
      let quietMatch: { name: string; jobId?: string; userId: string } | null = null;
      let jobGone = false;
      let roleGone = false;
      let alreadyLiked = false;
      let apiError = false;
      try {
        if (userType === "applicant") {
          // Applicant liking a job — currentData is a Job here (deck
          // invariant: applicant deck holds jobs).
          const job = currentData as Job;
          const jobId = job?.id;
          if (jobId) {
            console.log("[HomeView] Applicant liking job:", jobId);
            const response = await likeJob(jobId);
            console.log("[HomeView] Like job response:", response);
            markListsStale(Boolean(response.matched));

            // Mark sponsored job as applied
            setAppliedJobIds((prev) => new Set([...prev, String(jobId)]));
            setLikedIds((prev) => new Set([...prev, String(jobId)]));
            releaseHeld(String(jobId));
            incrementSessionLikes();
            // Persistent daily cap counter — separate from sessionLikes
            // above, which resets on "review again"/premium-unlock and so
            // can't be what a real cap is built on. Fire-and-forget: a
            // missed write here just means one extra like slips through
            // before the day-boundary check catches up, not a hard bug.
            if (PREMIUM_ENABLED) {
              incrementDailyLikesUsed(userType).catch(() => {});
            }

            // Record "liked" in the feed history (fire-and-forget)
            recordJobFeedAction(String(jobId), "liked").catch(() => {});

            const isSponsoredJob = Boolean(job.isSponsored);
            trackJobLiked({
              jobId: String(jobId),
              isSponsored: isSponsoredJob,
              matched: Boolean(response.matched),
            });

            // Show match celebration modal on mutual like
            if (response.matched) {
              console.log("[HomeView] 🎉 It's a match!");
              didMatch = true;
              onMatchCreated?.();
              incrementSessionMatches();
              const matchName =
                job.sponsorInfo?.name || job.company || "Your sponsor";
              setMatchedUser({
                name: matchName,
                image: job.sponsorInfo?.image || "",
                role: job.sponsorInfo?.role || "",
                jobTitle: job.title,
                jobId: String(jobId),
                userId: job.sponsorInfo?.userId
                  ? String(job.sponsorInfo.userId)
                  : undefined,
              });
              trackMatchCreated({
                jobId: String(jobId),
                origin: "applicant_swipe",
              });
            }
          } else {
            console.warn("[HomeView] No job ID found for current data");
          }
        } else {
          // Sponsor liking a profile — currentData is a ProfileDeckCard here
          // (deck invariant: sponsor deck holds transformed pack rows).
          const card = currentData as ProfileDeckCard;
          const applicantUserId = card?.USER_ID || card?.id;
          if (applicantUserId) {
            console.log("[HomeView] Sponsor liking profile:", applicantUserId);
            console.log(
              "[HomeView] Active sponsored job:",
              activeSponsoredJobId,
            );
            const response = await likeProfile(
              String(applicantUserId),
              activeSponsoredJobId || undefined,
            );
            console.log("[HomeView] Like profile response:", response);
            markListsStale(Boolean(response.matched));
            setLikedIds((prev) => new Set([...prev, likedKey(applicantUserId)]));
            incrementSessionLikes();
            if (activeSponsoredJobId && hasAsked(card)) {
              countAskerDecided(activeSponsoredJobId, applicantUserId);
            }

            trackProfileLiked({
              applicantUserId: String(applicantUserId),
              jobId: activeSponsoredJobId || undefined,
              matched: Boolean(response.matched),
            });

            // Record "liked" in the feed history (fire-and-forget)
            if (activeSponsoredJobId) {
              recordProfileFeedAction(
                activeSponsoredJobId,
                String(applicantUserId),
                "liked",
              ).catch(() => {});
            }

            // On a mutual like: the celebration once, on a sponsor's
            // first connect ever; after that a quiet toast with "Say hi"
            // (2026-12) — a sponsor connecting with their tenth person
            // doesn't need a full-screen moment, and it held the deck.
            if (response.matched) {
              console.log("[HomeView] 🎉 It's a match!");
              onMatchCreated?.();
              incrementSessionMatches();
              const matchName =
                card.name ||
                `${(card.FIRST_NAME as string) || ""} ${(card.LAST_NAME as string) || ""}`.trim() ||
                "Applicant";
              const celebrated = await AsyncStorage.getItem(SPONSOR_FIRST_CONNECT_KEY).catch(
                () => null,
              );
              if (celebrated) {
                quietMatch = {
                  name: firstNameOf(matchName) || matchName,
                  jobId: activeSponsoredJobId || undefined,
                  userId: String(applicantUserId),
                };
              } else {
                didMatch = true;
                AsyncStorage.setItem(SPONSOR_FIRST_CONNECT_KEY, "1").catch(() => {});
                setMatchedUser({
                  name: matchName,
                  image: card.image || (card.PHOTO_URL as string) || "",
                  role: card.desiredRole || (card.role as string) || "",
                  jobId: activeSponsoredJobId || undefined,
                  userId: String(applicantUserId),
                });
              }
              trackMatchCreated({
                jobId: activeSponsoredJobId || undefined,
                origin: "sponsor_swipe",
              });
            }
          } else {
            console.warn(
              "[HomeView] No applicant user ID found for current data",
            );
          }
        }
      } catch (err) {
        console.warn("[HomeView] Failed to record like:", err);
        const msg = err instanceof Error ? err.message.toLowerCase() : "";
        if (userType === "sponsor" && msg.includes("not owned")) {
          // Their own role is gone (stopped on another device), not the person.
          roleGone = true;
        } else if (
          (err instanceof ApiError && err.status === 404) ||
          msg.includes("not found") ||
          msg.includes("inactive")
        ) {
          // Job was unsponsored/deleted since the deck was fetched.
          jobGone = true;
        } else if (userType === "applicant" && msg.includes("already liked")) {
          // Sent on an earlier visit (or from Referrals): what they wanted is
          // already true, so mark it and keep it out of tomorrow's deck.
          alreadyLiked = true;
          const id = String((currentData as Job).id);
          setAppliedJobIds((prev) => new Set([...prev, id]));
          setLikedIds((prev) => new Set([...prev, id]));
          recordJobFeedAction(id, "liked").catch(() => {});
        } else {
          // Server error (5xx) or network failure — the like was not recorded.
          // Do not show "Request Sent!" which would falsely imply success.
          apiError = true;
        }
      }

      if (roleGone) {
        showToast("You're no longer sponsoring this role.", "info");
        setActionPending(false);
        // Moves Home to another of their roles, or to "add a role".
        if (activeSponsoredJobId) {
          useJobsStore.getState().removeMyJob(activeSponsoredJobId);
        }
      } else if (jobGone) {
        showToast(
          userType === "sponsor"
            ? "This person is no longer available."
            : "This job is no longer available.",
          "info",
        );
        nextProfile(true);
      } else if (alreadyLiked) {
        showToast("You already showed interest in this role.", "info");
        nextProfile(true);
      } else if (apiError) {
        showToast("Couldn't connect right now. Please try again.", "error");
        // Keep the card in place so the user can retry the swipe — release
        // the guard explicitly since this is the one path that doesn't
        // eventually call nextProfile (which releases it for every other
        // outcome).
        setActionPending(false);
      } else if (quietMatch) {
        const m = quietMatch;
        showToast(`Connected with ${m.name}.`, "success", {
          label: "Say hi",
          onPress: () => {
            if (m.jobId) onNavigateToMessages?.(m.jobId, m.userId);
          },
        });
        nextProfile(true);
      } else if (!didMatch) {
        // No mutual match: a quiet note, and the deck moves on at once.
        const subject =
          userType === "sponsor"
            ? "name" in currentData && currentData.name
              ? String(currentData.name).trim().split(/\s+/)[0]
              : "this applicant"
            : "company" in currentData && currentData.company
              ? String(currentData.company)
              : "title" in currentData && currentData.title
                ? String(currentData.title)
                : "this role";
        const text = `Interest sent to ${subject}`;
        sentNoteSeq.current += 1;
        setSentNote({ id: sentNoteSeq.current, text });
        AccessibilityInfo.announceForAccessibility(text);
        nextProfile(true);
      }
      // When didMatch=true, nextProfile is called when the match modal is dismissed
    } else {
      // Pass, with Undo (2026-12): the deck moves on at once, but nothing
      // is recorded (feed history, analytics) until the Undo window closes.
      const at = { index: currentProfileIndex, progress };
      let label = "this one";
      let commit: () => void = () => {};
      if (userType === "applicant") {
        const job = currentData as Job;
        const skippedJobId = job?.id;
        label = job?.company || job?.title || "this role";
        if (skippedJobId) {
          dropHeldDecisionFor(String(skippedJobId));
          const isSponsored = "isSponsored" in currentData ? Boolean(currentData.isSponsored) : false;
          commit = () => {
            trackJobSkipped({ jobId: String(skippedJobId), isSponsored });
            recordJobFeedAction(String(skippedJobId), "passed").catch(() => {});
          };
        }
      } else {
        // Sponsor skipping — currentData is a ProfileDeckCard (deck invariant).
        const card = currentData as ProfileDeckCard;
        const skippedApplicantId = card?.USER_ID || card?.id;
        label = firstNameOf(card?.name) || "this applicant";
        const jobId = activeSponsoredJobId;
        const asked = hasAsked(card);
        if (skippedApplicantId) {
          dropHeldDecisionFor(String(skippedApplicantId), jobId || null);
          commit = () => {
            if (jobId && asked) countAskerDecided(jobId, skippedApplicantId);
            trackProfileSkipped({
              applicantUserId: String(skippedApplicantId),
              jobId: jobId || undefined,
            });
            if (jobId) {
              recordProfileFeedAction(jobId, String(skippedApplicantId), "passed").catch(() => {});
            }
          };
        }
      }
      nextProfile(false);
      deferWithUndo(`Passed on ${label}.`, commit, at);
    }
  };

  // ── Undo (2026-12) ────────────────────────────────────────────────────
  // A Pass or an Ask goes out UNDO_MS after the tap, not at the tap; the
  // toast's Undo cancels it and steps the deck back to the card. One at a
  // time — a new decision sends the previous one straight away — and
  // leaving Home sends whatever's waiting.
  const deferWithUndo = (
    message: string,
    commit: () => void,
    at: { index: number; progress: number },
  ) => {
    flushPendingUndo();
    const entry: PendingUndo = {
      commit,
      timer: setTimeout(() => {
        if (pendingUndoRef.current === entry) pendingUndoRef.current = null;
        commit();
        hideUndoToast(entry.toastSeq);
      }, UNDO_MS),
      toastSeq: -1,
    };
    pendingUndoRef.current = entry;
    showToast(message, "info", {
      label: "Undo",
      onPress: () => {
        if (pendingUndoRef.current !== entry) return;
        clearTimeout(entry.timer);
        pendingUndoRef.current = null;
        // If the leaving card is still fading out, let that finish first
        // or its index bump would land after ours.
        const stepBack = () => {
          scrollRef.current?.scrollTo({ y: 0, animated: false });
          setCurrentProfileIndex(at.index);
          setProgress(at.progress);
          AccessibilityInfo.announceForAccessibility("Undone");
        };
        if (isActionPendingRef.current) setTimeout(stepBack, 260);
        else stepBack();
      },
    });
    entry.toastSeq = useToastStore.getState().seq;
  };

  // The ask itself (was handleGetSponsor + the two-step modal). Both calls
  // in parallel: request-sponsor notifies people at the company;
  // join-waitlist queues the applicant for when ANYONE sponsors the role.
  // allSettled so one failing doesn't lose the other half, and only the
  // half that succeeded is tracked or marked.
  const commitAsk = async (jobId: string, label: string) => {
    const [requestRes, waitlistRes] = await Promise.allSettled([
      requestSponsorForJob(jobId),
      joinWaitlist(jobId),
    ]);
    if (requestRes.status === "fulfilled") {
      trackSponsorRequested({ jobId });
      // The backend's context-aware copy isn't persisted server-side —
      // mirror it for the Matches screen's Waitlisted detail
      // (utils/sponsorRequestCache.ts).
      if (requestRes.value.message) {
        saveSponsorRequestOutcome(jobId, requestRes.value.message);
      }
      setRequestedSponsorJobIds((prev) => new Set([...prev, jobId]));
    } else {
      console.warn("[HomeView] request-sponsor failed:", requestRes.reason);
    }
    if (waitlistRes.status === "fulfilled") {
      trackJobWaitlistJoined({ jobId });
    } else {
      console.warn("[HomeView] join-waitlist failed:", waitlistRes.reason);
    }
    const onWaitlist =
      waitlistRes.status === "fulfilled" ||
      /already on the waitlist/i.test(String(waitlistRes.reason?.message));
    if (onWaitlist) {
      setWaitlistedJobIds((prev) => new Set([...prev, jobId]));
      // The server's deck doesn't leave out waitlisted roles, so mark it
      // seen or it comes back tomorrow asking them to ask again.
      recordJobFeedAction(jobId, "viewed").catch(() => {});
    }
    if (requestRes.status !== "fulfilled" && !onWaitlist) {
      showToast(`Couldn't ask for a sponsor at ${label}. Try again from its card.`, "error");
      return false;
    }
    markListsStale(false);
    return true;
  };

  // Sends a decision a gate held, once the gate clears (heldDecision.ts).
  const sendHeldDecision = async (d: HeldDecision) => {
    const stillShowing = currentItemId != null && (
      (d.kind === "interest" && String(currentItemId) === d.jobId) ||
      (d.kind === "connect" && String(currentItemId) === d.applicantUserId)
    );
    try {
      if (d.kind === "interest") {
        if (d.ask) {
          if (await commitAsk(d.jobId, d.label)) {
            showToast(`Your ask for a sponsor at ${d.label} went out.`, "success");
          }
        } else {
          let response: { matched: boolean };
          try {
            response = await likeJob(d.jobId);
          } catch (err) {
            // Already sent some other way: that's what they wanted.
            const msg = err instanceof Error ? err.message.toLowerCase() : "";
            if (!msg.includes("already liked")) throw err;
            response = { matched: false };
          }
          markListsStale(Boolean(response.matched));
          setAppliedJobIds((prev) => new Set([...prev, d.jobId]));
          setLikedIds((prev) => new Set([...prev, d.jobId]));
          incrementSessionLikes();
          recordJobFeedAction(d.jobId, "liked").catch(() => {});
          trackJobLiked({ jobId: d.jobId, isSponsored: true, matched: Boolean(response.matched) });
          if (response.matched) {
            onMatchCreated?.();
            incrementSessionMatches();
            trackMatchCreated({ jobId: d.jobId, origin: "applicant_swipe" });
            showToast(`Your interest in ${d.label} went out, and it's a match.`, "success", {
              label: "Say hi",
              onPress: () => onNavigateToMessages?.(d.jobId, d.sponsorUserId),
            });
          } else {
            showToast(`Your interest in ${d.label} went out.`, "success");
          }
        }
      } else {
        const response = await likeProfile(d.applicantUserId, d.jobId || undefined);
        markListsStale(Boolean(response.matched));
        setLikedIds((prev) => new Set([...prev, likedKey(d.applicantUserId, d.jobId)]));
        if (
          d.jobId &&
          d.jobId === profilesJobId &&
          profiles.some((p) => String(p.USER_ID) === d.applicantUserId && hasAsked(p))
        ) {
          countAskerDecided(d.jobId, d.applicantUserId);
        }
        incrementSessionLikes();
        trackProfileLiked({
          applicantUserId: d.applicantUserId,
          jobId: d.jobId || undefined,
          matched: Boolean(response.matched),
        });
        if (d.jobId) {
          recordProfileFeedAction(d.jobId, d.applicantUserId, "liked").catch(() => {});
        }
        if (response.matched) {
          onMatchCreated?.();
          incrementSessionMatches();
          trackMatchCreated({ jobId: d.jobId || undefined, origin: "sponsor_swipe" });
          showToast(`Connected with ${d.name}.`, "success", {
            label: "Say hi",
            onPress: () => {
              if (d.jobId) onNavigateToMessages?.(d.jobId, d.applicantUserId);
            },
          });
        } else {
          showToast(`Your connect with ${d.name} went out.`, "success");
        }
      }
      if (stillShowing && !isActionPendingRef.current) {
        setActionPending(true);
        nextProfile(true);
      }
    } catch (err) {
      console.warn("[HomeView] Held decision failed:", err);
      const who = d.kind === "interest" ? d.label : d.name;
      showToast(`Couldn't send that to ${who}. Try again from the card.`, "error");
    }
  };

  // Gate cleared → send what it held. Applicants: the profile is complete
  // (profileData loaded, so a cold "incomplete" never counts as a change).
  // Sponsors: they have a name and the work email is verified.
  const profileReady = !!profileData && profileCompletion.isComplete;
  useEffect(() => {
    if (userType !== "applicant" || !(profileReady || isTester)) return;
    const d = takeHeldDecision("interest");
    if (d) void sendHeldDecision(d);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userType, profileReady, isTester]);
  useEffect(() => {
    if (userType !== "sponsor" || !((workEmailVerified && !nameMissing) || isTester)) return;
    const d = takeHeldDecision("connect");
    if (d) void sendHeldDecision(d);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userType, workEmailVerified, nameMissing, isTester]);

  // Profile transition: the decided card leaves the way the user chose —
  // a short drift and tilt left for Pass, right for an accept — as it
  // fades, and the next one settles in from a slight scale. Reduce Motion
  // gets the plain cross-fade.
  const nextProfile = (isAccept: boolean) => {
    // Mark the card we're leaving so the "already liked" overlay can
    // suppress itself for it specifically during the fade-out below, even
    // after showCelebration/matchedUser have already cleared.
    if (currentItemId) setLeavingItemId(String(currentItemId));

    // If every card in this deck is already liked, advancing would just
    // wrap around (currentData indexes modulo deck length) and replay the
    // "Already connected" overlay for each card until progress crawls past
    // DECK_SIZE — with a one-applicant deck that's the same modal up to
    // nine Continue-taps in a row, which testers read as an inescapable
    // loop. There's nothing left to act on, so finish the deck instead.
    const deck = userType === "sponsor" ? sponsorProfiles : applicantJobs;
    const everyCardLiked =
      deck.length > 0 &&
      deck.every((item) => {
        const id =
          userType === "applicant"
            ? (item as Job).id
            : (item as ProfileDeckCard).USER_ID ||
              (item as ProfileDeckCard).id;
        return !!id && likedIds.has(likedKey(id));
      });

    // Scroll back to the top so the next profile starts at its hero, not
    // mid-bio. Snap (not animated) — the cross-fade hides the jump.
    scrollRef.current?.scrollTo({ y: 0, animated: false });

    exitDir.value = reduceMotion ? 0 : isAccept ? 1 : -1;
    swipeOpacity.value = withTiming(0, { duration: 220 });

    setTimeout(() => {
      exitDir.value = 0;
      if (everyCardLiked) {
        setProgress(deckSize + 1); // → isDeckFinished: the "all done" state
      } else {
        setProgress(progress + 1);
        setCurrentProfileIndex(currentProfileIndex + 1);
      }
      swipeOpacity.value = withTiming(1, { duration: 280 });
      setLeavingItemId(null);
      // The transition this action was waiting on has now actually
      // happened — safe to accept another swipe. Every handleSwipe outcome
      // that isn't the immediate-retry apiError path (which releases this
      // itself) eventually reaches nextProfile, directly or via
      // handleMatchModalDismiss/handleMatchModalMessage.
      setActionPending(false);
    }, 220);
  };

  // Switch the active sponsored role from the pill's job switcher. Snapshots
  // the role we're leaving (deck + the sponsor's exact position) so we can
  // restore it on return; the load effect then restores the target role from
  // cache or fetches it fresh. Progress is no longer blindly reset here — that
  // was the "switching resets the progress bar" complaint.
  const handleSwitchRole = (newJobId: string) => {
    setShowJobSwitcher(false);
    // Defense in depth alongside the pill's own guard above — the switcher
    // sheet shouldn't be reachable while pending, but never let an actual
    // switch land mid-action regardless of how it was triggered.
    if (isActionPendingRef.current) return;
    if (!newJobId || newJobId === activeSponsoredJobId) return;
    // A Pass waiting out its Undo belongs to the role we're leaving — send
    // it now, so Undo can't step the NEW role's deck back.
    flushPendingUndo();
    if (
      activeSponsoredJobId &&
      profilesJobId === activeSponsoredJobId &&
      profiles.length > 0
    ) {
      const prev = deckCacheRef.current.get(activeSponsoredJobId);
      deckCacheRef.current.set(activeSponsoredJobId, {
        profiles,
        index: currentProfileIndex,
        progress,
        // Keep the original fetch time so the TTL is based on when the deck
        // was downloaded, not when it was last viewed.
        fetchedAt: prev?.fetchedAt ?? Date.now(),
      });
    }
    setProfilesError(null);
    setActiveSponsoredJobId(newJobId);
  };

  const handleMatchModalDismiss = () => {
    setMatchedUser(null);
    nextProfile(true);
    // A match is the clearest "just got value" moment in the app — the
    // right time to spend one of iOS's few review prompts (lib/ratingPrompt
    // throttles it, and skips brand-new installs). Only on "Continue
    // Exploring": the Message Now path opens a chat, and a system dialog
    // over the conversation they just chose would be the wrong moment.
    // Delayed so the modal's fade-out finishes first.
    setTimeout(() => {
      maybeRequestReview("match").catch(() => {});
    }, 1200);
  };

  // "Message Now" — actually opens the new conversation instead of just
  // dismissing the modal like "Continue Exploring" does.
  const handleMatchModalMessage = () => {
    const jobId = matchedUser?.jobId;
    const userId = matchedUser?.userId;
    setMatchedUser(null);
    nextProfile(true);
    if (jobId && onNavigateToMessages) {
      onNavigateToMessages(jobId, userId);
    }
  };

  // The card transition (see nextProfile): while exitDir is set the card
  // drifts 140pt and tilts 5° toward the decision as it fades — short
  // enough that it reads as direction, not as a swipe deck; the incoming
  // card settles up from a 3% scale.
  //
  // The dimmed-background look for an "already liked" card is computed
  // HERE rather than via a separate plain style layered on top in the
  // style array — Reanimated applies an animated style's props directly on
  // the UI thread, which wins over a later plain-object opacity in the
  // array regardless of ordering, so bolting a static { opacity: 0.35 }
  // onto the array silently had no visual effect. Folding isAlreadyLiked
  // into the worklet (with it listed as a dependency, since it's a plain
  // JS/React value, not a shared value) is what actually applies it.
  const mainAnimatedStyle = useAnimatedStyle(
    () => {
      const out = 1 - swipeOpacity.value; // 0 at rest → 1 fully faded
      const dir = exitDir.value;
      return {
        opacity: isAlreadyLiked ? 0.35 : swipeOpacity.value,
        transform:
          dir !== 0
            ? [
                { translateX: out * dir * 140 },
                { rotate: `${out * dir * 5}deg` },
              ]
            : [{ translateY: out * 10 }, { scale: 1 - out * 0.03 }],
      };
    },
    [isAlreadyLiked],
  );

  // Hinge-style hide-on-scroll for BOTH chrome elements: the bottom nav
  // bar (slides down) and the top header (slides up). The handler runs
  // on the worklet thread (no JS bridge), so it stays buttery even on
  // long profiles. Direction is derived from the frame-to-frame delta of
  // contentOffset.y; small deltas under DEAD_ZONE are ignored to keep
  // the bars from juddering during fingertip-jitter.
  //
  // The thresholds:
  //   • Y <= TOP_PIN          → always pin both visible (covers top bounce)
  //   • Y >= maxY - BOTTOM_PIN → freeze state (covers bottom rubber-band)
  //   • dy > DEAD_ZONE        → scrolling down → hide both
  //   • dy < -DEAD_ZONE       → scrolling up   → reveal both
  //
  // Why the bottom freeze: when the user reaches the end of the scroll
  // and keeps pulling, iOS rubber-bands — contentOffset.y overshoots
  // past maxY, then snaps back. The snap-back fires a burst of frames
  // with dy < 0 (looks like "scrolling up" to a naive handler), which
  // would re-reveal the nav and cause it to vibrate against the user's
  // finger. Freezing the chrome state inside the overscroll zone
  // kills the jitter completely.
  //
  // navTranslateY + headerTranslateY are owned by MainApp; HomeView is
  // the sole writer to both. Different HIDE_OFFSETs because the header
  // is shorter than the nav pill — 80 is enough to clear it.
  const TOP_PIN = 4;
  const BOTTOM_PIN = 4;
  const DEAD_ZONE = 3;
  const NAV_HIDE_OFFSET = 120;
  const HEADER_HIDE_OFFSET = 80;
  const scrollHandler = useAnimatedScrollHandler({
    onScroll: (e) => {
      "worklet";
      const y = e.contentOffset.y;
      plateScrollY.value = y;
      const dy = y - prevScrollY.value;
      const maxY = e.contentSize.height - e.layoutMeasurement.height;
      // Guard `maxY > 0` so we don't accidentally treat a short
      // profile (no scroll possible) as "always at the bottom".
      const atBottom = maxY > 0 && y >= maxY - BOTTOM_PIN;

      if (y <= TOP_PIN) {
        // At (or above) the top — always reveal. Covers the iOS
        // overscroll bounce, which can briefly report negative Y.
        if (navTranslateY && navTranslateY.value !== 0) {
          navTranslateY.value = withTiming(0, { duration: 220 });
        }
        if (headerTranslateY && headerTranslateY.value !== 0) {
          headerTranslateY.value = withTiming(0, { duration: 220 });
        }
      } else if (atBottom) {
        // At (or past) the bottom — hold the current chrome state.
        // The rubber-band snap-back generates a flurry of negative
        // dy frames that would otherwise re-reveal the nav and make
        // it vibrate against the user's finger. By doing nothing
        // here, the bar stays exactly where it was when the user
        // hit the end. As soon as they scroll BACK up past the
        // bottom zone, the regular dy logic takes over again.
      } else if (dy > DEAD_ZONE) {
        if (navTranslateY && navTranslateY.value !== NAV_HIDE_OFFSET) {
          navTranslateY.value = withTiming(NAV_HIDE_OFFSET, { duration: 220 });
        }
        if (headerTranslateY && headerTranslateY.value !== HEADER_HIDE_OFFSET) {
          headerTranslateY.value = withTiming(HEADER_HIDE_OFFSET, {
            duration: 220,
          });
        }
      } else if (dy < -DEAD_ZONE) {
        if (navTranslateY && navTranslateY.value !== 0) {
          navTranslateY.value = withTiming(0, { duration: 220 });
        }
        if (headerTranslateY && headerTranslateY.value !== 0) {
          headerTranslateY.value = withTiming(0, { duration: 220 });
        }
      }
      prevScrollY.value = y;
    },
  });

  // Animated style consumed by the header element itself. Translates
  // upward (negative Y) and fades as the shared value grows toward
  // HEADER_HIDE_OFFSET. Reading the shared value here is what makes
  // the header tween in lock-step with the nav bar.
  // headerHeight is captured once via onLayout so we can interpolate the
  // layout height to 0 as the header hides, collapsing the dead white band.
  const headerHeight = useSharedValue(0);
  const headerAnimatedStyle = useAnimatedStyle(() => {
    const progress = Math.min(1, (headerTranslateY?.value ?? 0) / 80);
    const collapsing = progress > 0 && headerHeight.value > 0;
    return {
      transform: [{ translateY: -(headerTranslateY?.value ?? 0) }],
      opacity: 1 - progress,
      // Only constrain height while actively collapsing. When fully
      // visible, let natural height through so taller content (e.g. the
      // sponsor's role-switcher pill that mounts later, once sponsoredJobs
      // loads) isn't clipped by a stale onLayout capture against
      // overflow:"hidden".
      height: collapsing
        ? Math.max(0, headerHeight.value * (1 - progress))
        : undefined,
      marginBottom: collapsing ? (1 - progress) * 28 : undefined,
      overflow: "hidden",
    };
  });

  // Floating Pass/Connect buttons ride in lock-step with the bottom nav
  // pill. At the top of the scroll the nav is visible (navTranslateY = 0)
  // and would otherwise sit directly on top of the buttons — so we lift
  // them FLOATING_NAV_CLEARANCE px clear of the pill. As the user scrolls
  // down the nav slides off-screen (navTranslateY → NAV_HIDE_OFFSET) and
  // the buttons drop in unison into the space it vacates, landing at their
  // natural bottom position. Scrolling back up reverses it. Reading the
  // same shared value the nav uses keeps the two glued together frame-for-
  // frame, and the nav's withTiming tween carries the buttons along.
  const floatingActionsAnimatedStyle = useAnimatedStyle(() => {
    const navHidden = Math.min(
      1,
      Math.max(0, (navTranslateY?.value ?? 0) / NAV_HIDE_OFFSET),
    );
    return {
      transform: [{ translateY: -FLOATING_NAV_CLEARANCE * (1 - navHidden) }],
    };
  });

  // Reset both chrome shared values whenever HomeView unmounts (user
  // switches tab away from Home) so the bar AND header are visible on
  // the next screen, even if HomeView happened to leave them hidden.
  useEffect(() => {
    return () => {
      if (navTranslateY) navTranslateY.value = 0;
      if (headerTranslateY) headerTranslateY.value = 0;
    };
  }, [navTranslateY, headerTranslateY]);

  return (
    <View style={styles.container}>
      <StatusBar barStyle="dark-content" />
      <SafeAreaView style={styles.safeArea}>
        {/* Hinge-style page layout: sticky header at top, full-bleed
            scrollable profile in the middle, sticky action bar at the
            bottom. The old page-wide ScrollView wrapped EVERYTHING
            (header + card + nav) which forced the action buttons to
            scroll with the content. That metaphor's gone — the bar is
            now persistent so swipe decisions are always one tap away,
            no matter where you are in a long profile. */}
        <View style={styles.pageContainer}>
          {/* Sticky header — outside the scroll so the progress and
              role-switcher never leave the viewport. Sponsor deck v2
              (Tori's redesign) drops the gauge, and while a card is live
              in the hero layout its role row IS the switcher — so the
              header only renders when it has something to show. */}
          {showDeckHeader && (
          <Animated.View
            entering={FadeInDown}
            onLayout={(e) => {
              // Re-capture natural height whenever the header isn't mid-
              // hide animation. Capturing only once was wrong: the first
              // onLayout fires before sponsoredJobs loads (no role pill),
              // so the captured height was too small and the pill got
              // clipped by overflow:"hidden" once it mounted.
              if ((headerTranslateY?.value ?? 0) === 0) {
                headerHeight.value = e.nativeEvent.layout.height;
              }
            }}
            style={[styles.headerRow, headerAnimatedStyle]}
          >
            {/* Progress indicator — hidden entirely (opacity 0, layout
                preserved) when the deck isn't active; see deckIsActive. */}
            {showDeckGauge && (
            <View
              style={[
                styles.progressHeaderContainer,
                !deckIsActive && styles.progressHeaderHidden,
              ]}
            >
              <View style={styles.progressLabelRow}>
                <Text style={styles.progressCurrent}>
                  {deckIsActive ? Math.min(progress, displayDeckSize) : 0}
                </Text>
                <Text style={styles.progressTotal}>/{displayDeckSize}</Text>
              </View>
              <View style={styles.progressDotsRow}>
                {Array.from({ length: displayDeckSize }).map((_, i) => {
                  const cardNumber = i + 1;
                  const isPast = cardNumber < progress;
                  const isCurrent = cardNumber === progress;
                  if (PLATES_ENABLED && isCurrent && deckIsActive) {
                    // The merged gauge: the current card's segment ticks in
                    // plate-sized steps, so one bar answers "which card"
                    // AND "where in it" — no second progress bar anywhere.
                    return (
                      <View
                        key={i}
                        style={[styles.progressDot, styles.progressDotTicks]}
                      >
                        {Array.from({ length: plateProgress.count }).map(
                          (__, t) => (
                            <View
                              key={t}
                              style={[
                                styles.progressTick,
                                t <= plateProgress.index &&
                                  styles.progressDotFilled,
                              ]}
                            />
                          ),
                        )}
                      </View>
                    );
                  }
                  return (
                    <View
                      key={i}
                      style={[
                        styles.progressDot,
                        (isPast || isCurrent) && styles.progressDotFilled,
                      ]}
                    />
                  );
                })}
              </View>
            </View>
            )}
            {/* Role switcher — sponsor-only. Hidden when the sponsor has
                no sponsored jobs (deck shows the empty state). Always
                tappable so the sponsor can change roles whenever, even
                with just one job currently sponsored.
                Redesigned as a high-contrast black pill (matches the
                primary CTA language elsewhere in the app). Shows a
                pending-applicants count badge inline when the active
                role has unactioned interest, so the most important
                signal lives right in the header. */}
            {showHeaderRolePill && (
              <PressableScale
                pressedScale={0.96}
                onPress={() => {
                  // A swipe action still in flight for the CURRENT role
                  // closes over this render's deck position (nextProfile/
                  // the match-modal handlers aren't functional updates) — if a
                  // role switch resets the deck position for a NEW role
                  // while that stale completion is still pending, it lands
                  // on the new role's fresh state and silently advances (or
                  // mis-skips) cards the user never saw a decision on.
                  // Blocking entry to the switcher while pending closes
                  // this at its one entry point, same as isActionPending
                  // already does for the swipe buttons themselves.
                  if (isActionPending) return;
                  setShowJobSwitcher(true);
                }}
                style={styles.roleSwitcherPill}
                hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              >
                <Text
                  style={styles.roleSwitcherTitle}
                  numberOfLines={1}
                  ellipsizeMode="tail"
                >
                  {activeSponsoredJob?.title || "Pick a role"}
                </Text>
                {!!activeSponsoredJob?.likesCount &&
                  activeSponsoredJob.likesCount > 0 && (
                    <View style={styles.roleSwitcherBadge}>
                      <Text style={styles.roleSwitcherBadgeText}>
                        {activeSponsoredJob.likesCount > 99
                          ? "99+"
                          : activeSponsoredJob.likesCount}
                      </Text>
                    </View>
                  )}
                <ChevronDown color={Colors.body} size={14} strokeWidth={2.5} />
              </PressableScale>
            )}

          </Animated.View>
          )}

          {isDeckFinished ? (
            <ScrollView
              style={styles.fullEmptyScroll}
              contentContainerStyle={styles.fullEmptyScrollContent}
              alwaysBounceVertical={false}
              showsVerticalScrollIndicator={false}
            >
              <DeckDoneCard
                userType={userType}
                deckSize={displayDeckSize}
                sessionLikes={sessionLikes}
                sessionMatches={sessionMatches}
                isPremium={isPremium}
                heldLikes={heldLikes}
                onUnlockMore={handleUnlockMoreCards}
                onReviewAgain={resetNavigation}
                onInvite={() => {
                  shareInvite(userType, profileStoreUserId, "deck_done").catch(
                    () => {},
                  );
                }}
                onViewMatches={() =>
                  router.navigate(
                    REFERRALS_TAB_ENABLED
                      ? "/(tabs)/messages"
                      : "/(tabs)/matches",
                  )
                }
                upNext={doneUpNext}
              />
            </ScrollView>
          ) : userType === "sponsor" &&
            sponsoredJobs.length === 0 &&
            rolesStatus === "loading" ? (
            <View style={styles.cardStage}>
              <SkeletonCard variant="sponsor" />
            </View>
          ) : userType === "sponsor" &&
            sponsoredJobs.length === 0 &&
            rolesStatus === "error" ? (
            <View style={styles.fullEmptyContainer}>
              <Animated.View entering={FadeInUp} style={styles.emptyState}>
                <View style={styles.emptyIconCircle}>
                  <RefreshCcw color={Colors.ink} size={32} />
                </View>
                <Text style={styles.emptyTitle}>Couldn&apos;t load your roles</Text>
                <Text style={styles.emptySub}>
                  Something went wrong loading your roles. Check your connection
                  and try again.
                </Text>
                <TouchableOpacity
                  style={styles.primaryBtn}
                  onPress={() => setRolesAttempt((n) => n + 1)}
                >
                  <RefreshCcw color={Colors.paper} size={18} />
                  <Text style={styles.primaryBtnText}>Try again</Text>
                </TouchableOpacity>
              </Animated.View>
            </View>
          ) : userType === "sponsor" && sponsoredJobs.length === 0 ? (
            /* "Start Your Journey" — sponsor has no sponsored jobs yet.
               Redesigned: instead of a flat icon-circle, render a
               stacked-deck illustration that visually represents "your
               applicant deck is empty, waiting to be filled". Clean
               monochrome, generous spacing, single primary CTA. */
            <View style={styles.fullEmptyContainer}>
              <Animated.View
                entering={FadeInUp}
                style={styles.sponsorEmptyState}
              >
                <View style={styles.emptyDeckIllustration}>
                  <View
                    style={[styles.emptyDeckCard, styles.emptyDeckCardBack]}
                  />
                  <View
                    style={[styles.emptyDeckCard, styles.emptyDeckCardMid]}
                  />
                  <View
                    style={[styles.emptyDeckCard, styles.emptyDeckCardFront]}
                  >
                    <Briefcase color={Colors.ink} size={28} strokeWidth={1.8} />
                  </View>
                </View>

                <Text style={styles.sponsorEmptyTitle}>Start seeing applicants</Text>
                <Text style={styles.sponsorEmptySubtitle}>
                  Sponsor a role to see the applicants who match it. Pick one
                  that&apos;s open at your company, or add your own.
                </Text>

                <TouchableOpacity
                  style={styles.sponsorEmptyPrimary}
                  onPress={() => {
                    router.navigate("/(tabs)/jobs");
                  }}
                  activeOpacity={0.85}
                >
                  <Text style={styles.sponsorEmptyPrimaryText}>
                    Browse roles
                  </Text>
                  <ChevronRight color={Colors.paper} size={18} strokeWidth={2.5} />
                </TouchableOpacity>
              </Animated.View>
            </View>
          ) : hasNoApplicants ? (
            /* "No Applicants Yet" — sponsor has a sponsored role but no
               one's shown interest yet. Redesigned to feel less "empty"
               and more "in flight": a pulsing LIVE indicator at the
               top, a preview card of the role itself (so the user
               knows exactly which sponsored job they're waiting on),
               and momentum-positive copy. */
            <View style={styles.fullEmptyContainer}>
              <Animated.View
                entering={FadeInUp}
                style={styles.sponsorEmptyState}
              >
                <View style={styles.livePill}>
                  <Animated.View style={[styles.liveDot, livePulseStyle]} />
                  <Text style={styles.livePillText}>Live</Text>
                </View>

                {activeSponsoredJob && (
                  <View style={styles.sponsorWaitingJobCard}>
                    <CompanyLogo
                      logoUrl={undefined}
                      name={activeSponsoredJob.company}
                      size={48}
                      borderRadius={24}
                      initialFontSize={20}
                    />
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text
                        style={styles.sponsorWaitingJobTitle}
                        numberOfLines={1}
                      >
                        {activeSponsoredJob.title || "Untitled role"}
                      </Text>
                      {!!activeSponsoredJob.company && (
                        <Text
                          style={styles.sponsorWaitingJobCompany}
                          numberOfLines={1}
                        >
                          {activeSponsoredJob.company}
                        </Text>
                      )}
                    </View>
                  </View>
                )}

                <Text style={styles.sponsorEmptyTitle}>Out in the wild</Text>
                <Text style={styles.sponsorEmptySubtitle}>
                  Applicants can see your role. When someone shows interest,
                  you&apos;ll find them here.
                </Text>

                <View style={styles.sponsorEmptyActions}>
                  <TouchableOpacity
                    style={styles.sponsorEmptyPrimary}
                    onPress={() => {
                      router.navigate("/(tabs)/jobs");
                    }}
                    activeOpacity={0.85}
                  >
                    <Text style={styles.sponsorEmptyPrimaryText}>
                      Sponsor another role
                    </Text>
                    <ChevronRight color={Colors.paper} size={18} strokeWidth={2.5} />
                  </TouchableOpacity>
                  <QuietAction
                    label="Refresh"
                    onPress={() => {
                      reloadRoleDeck();
                    }}
                  />
                </View>
              </Animated.View>
            </View>
          ) : userType === "sponsor" &&
            profilesError &&
            roleProfiles.length === 0 ? (
            <View style={styles.fullEmptyContainer}>
              <Animated.View entering={FadeInUp} style={styles.emptyState}>
                <View style={styles.emptyIconCircle}>
                  <RefreshCcw color={Colors.ink} size={32} />
                </View>
                <Text style={styles.emptyTitle}>Couldn&apos;t load applicants</Text>
                <Text style={styles.emptySub}>
                  Something went wrong loading people for this role. Check your
                  connection and try again.
                </Text>
                <TouchableOpacity
                  style={styles.primaryBtn}
                  onPress={() => {
                    reloadRoleDeck();
                  }}
                >
                  <RefreshCcw color={Colors.paper} size={18} />
                  <Text style={styles.primaryBtnText}>Try again</Text>
                </TouchableOpacity>
              </Animated.View>
            </View>
          ) : userType === "applicant" && jobsError && jobs.length === 0 ? (
            /* Applicant error state — fetch threw or returned an error.
               Mirrors the sponsor error state visually (icon circle +
               RefreshCcw + Try Again) so the design language is
               consistent regardless of which side of the market you're on. */
            <View style={styles.fullEmptyContainer}>
              <Animated.View entering={FadeInUp} style={styles.emptyState}>
                <View style={styles.emptyIconCircle}>
                  <RefreshCcw color={Colors.ink} size={32} />
                </View>
                <Text style={styles.emptyTitle}>Couldn&apos;t load roles</Text>
                <Text style={styles.emptySub}>
                  Something went wrong loading your roles. Check your connection
                  and try again.
                </Text>
                <TouchableOpacity
                  style={styles.primaryBtn}
                  onPress={() => {
                    (async () => {
                      try {
                        setJobsLoading(true);
                        setJobsError(null);
                        const apiJobs = await fetchJobsPack();
                        const transformedJobs = apiJobs.map(
                          (job: JobApiResponse) => transformJobApiResponse(job),
                        );
                        setJobs(transformedJobs);
                        resetNavigation();
                      } catch (err) {
                        setJobsError(
                          err instanceof Error
                            ? err.message
                            : "Failed to fetch jobs",
                        );
                      } finally {
                        setJobsLoading(false);
                      }
                    })();
                  }}
                >
                  <RefreshCcw color={Colors.paper} size={18} />
                  <Text style={styles.primaryBtnText}>Try again</Text>
                </TouchableOpacity>
              </Animated.View>
            </View>
          ) : userType === "applicant" && !jobsLoading && jobs.length === 0 ? (
            /* Applicant no-jobs state — fetch completed successfully but
               the API returned an empty deck. Uses the same stacked-deck
               illustration as the sponsor "Build your deck" state to keep
               visual language consistent; copy is applicant-appropriate. */
            <View style={styles.fullEmptyContainer}>
              <Animated.View
                entering={FadeInUp}
                style={styles.sponsorEmptyState}
              >
                <View style={styles.emptyDeckIllustration}>
                  <View
                    style={[styles.emptyDeckCard, styles.emptyDeckCardBack]}
                  />
                  <View
                    style={[styles.emptyDeckCard, styles.emptyDeckCardMid]}
                  />
                  <View
                    style={[styles.emptyDeckCard, styles.emptyDeckCardFront]}
                  >
                    <Briefcase color={Colors.ink} size={28} strokeWidth={1.8} />
                  </View>
                </View>

                <Text style={styles.sponsorEmptyTitle}>You&apos;re early</Text>
                <Text style={styles.sponsorEmptySubtitle}>
                  We&apos;re finding roles matched to your profile.
                  Check back tomorrow for a fresh batch.
                </Text>

                <View style={styles.sponsorEmptyActions}>
                  <QuietAction
                    label="Refresh"
                    onPress={() => {
                      (async () => {
                        try {
                          setJobsLoading(true);
                          const apiJobs = await fetchJobsPack();
                          const transformedJobs = apiJobs.map(
                            (job: JobApiResponse) =>
                              transformJobApiResponse(job),
                          );
                          setJobs(transformedJobs);
                          resetNavigation();
                        } catch (err) {
                          setJobsError(
                            err instanceof Error
                              ? err.message
                              : "Failed to fetch jobs",
                          );
                        } finally {
                          setJobsLoading(false);
                        }
                      })();
                    }}
                  />
                </View>
              </Animated.View>
            </View>
          ) : isLoading || !currentData ? (
            /* The loading card, drawn as the card about to land, in the
               same flex box the real card gets (cardStage). */
            <View style={styles.cardStage}>
              <SkeletonCard variant={userType === "sponsor" ? "sponsor" : "applicant"} />
            </View>
          ) : showDivider ? (
            <View style={styles.fullEmptyContainer}>
              <SponsorDivider
                roleTitle={activeSponsoredJob?.title || "this role"}
                suggested={suggestedCount(sponsorProfiles)}
                onSeeMore={() => setDividerPassed(dividerKey)}
                switchTo={
                  dividerSwitchTo
                    ? { title: dividerSwitchTo.title, waiting: dividerSwitchTo.likesCount ?? 0 }
                    : null
                }
                onSwitch={
                  dividerSwitchTo
                    ? () => handleSwitchRole(dividerSwitchTo.jobId)
                    : undefined
                }
              />
            </View>
          ) : (
            <>
              {gateLine ? <GateLine text={gateLine.text} onPress={gateLine.onPress} /> : null}
              {/* Wraps the scrollable card AND whatever sits on top of it
                  (the floating Pass/Connect buttons, or — when the card is
                  one we've already liked, most commonly because "Review
                  again" replayed the deck — the "already seen" overlay
                  below). Giving this its own flex:1 box means an
                  absoluteFill overlay covers exactly the card area,
                  not the header above it. */}
              <View
                style={styles.cardStage}
                onLayout={(e) => {
                  const h = Math.round(e.nativeEvent.layout.height);
                  setStageHeight((prev) => (prev === h ? prev : h));
                }}
              >
                {/* Hinge-style: one big vertically-scrolling profile with a
                    cross-fade transition between deck entries. The card
                    metaphor — front face / back face / flip / "show more"
                    toggle — is gone. Everything that used to be split across
                    those surfaces now lives inline below the hero, so the
                    user scrolls through one continuous, well-paced read. */}
                <Animated.View
                  style={[styles.profileFader, mainAnimatedStyle]}
                  // Already-seen cards are look-but-don't-touch — the
                  // overlay's Continue button is the only way forward, so
                  // scrolling/tapping into the dimmed content underneath is
                  // disabled rather than just visually suggested.
                  pointerEvents={isAlreadyLiked ? "none" : "auto"}
                >
                {PLATES_ENABLED && plates.length > 0 ? (
                  /* "Skim & Dive" (components/home/plates): a slide-through
                     row of full-bleed plates above the full read. Keyed
                     by card so every entry opens on plate one. */
                  <PlateDeck
                    key={String(currentItemId ?? "card")}
                    plates={plates}
                    anchor={plateAnchor}
                    scrollRef={scrollRef}
                    onScroll={scrollHandler}
                    scrollY={plateScrollY}
                    bleed={PAGE_PADDING}
                    onPlateChange={handlePlateChange}
                  >
                    {userType === "sponsor" ? (
                      <ApplicantProfileCard
                        currentData={currentData as ProfileDeckCard}
                        fullProfileCache={fullProfileCache}
                        fullProfileLoading={fullProfileLoading}
                        presentation="read"
                      />
                    ) : (
                      <JobCardContent
                        currentData={currentData as Job}
                        waitlistedJobIds={waitlistedJobIds}
                        requestedSponsorJobIds={requestedSponsorJobIds}
                        appliedJobIds={appliedJobIds}
                        sponsorProfileCache={sponsorProfileCache}
                        presentation="read"
                      />
                    )}
                  </PlateDeck>
                ) : (
                  <Animated.ScrollView
                    ref={scrollRef as any}
                    // v2's card owns its 16pt gutters (the Figma's), so its
                    // scroll bleeds through the page padding like PlateDeck.
                    style={deckV2 ? styles.sponsorV2Bleed : undefined}
                    contentContainerStyle={
                      deckV2
                        ? styles.sponsorV2ScrollContent
                        : styles.profileScrollContent
                    }
                    showsVerticalScrollIndicator={false}
                    onScroll={scrollHandler}
                    scrollEventThrottle={16}
                  >
                    {/* PLATES_ENABLED's fallback path — same edge-to-edge-
                        on-iPad issue as PlateDeck's read section, capped
                        the same way. */}
                    <ScreenContainer variant="content">
                      {sponsorV2 && sponsorFacts && sponsorFit ? (
                        <SponsorApplicantCard
                          key={String(currentItemId ?? "card")}
                          behind={cardsBehind}
                          facts={sponsorFacts}
                          role={sponsorRole}
                          fit={sponsorFit}
                          layout={SPONSOR_CARD_LAYOUT}
                          stageHeight={stageHeight}
                          scrollY={plateScrollY}
                          onOpenRoleSwitcher={() => {
                            // Same in-flight guard as the header pill.
                            if (isActionPending) return;
                            setShowJobSwitcher(true);
                          }}
                          onViewProfile={
                            onShowPublicProfile
                              ? () =>
                                  onShowPublicProfile({
                                    USER_ID: sponsorFacts.userId,
                                    name: sponsorFacts.name,
                                    profileImageUrl: sponsorFacts.photoUrl,
                                    appliedRole: sponsorRole?.title,
                                  })
                              : undefined
                          }
                          onReport={
                            reportTarget?.userId
                              ? () => setReportSheetOpen(true)
                              : undefined
                          }
                        />
                      ) : applicantV2 && jobFacts ? (
                        <JobBriefCard
                          key={String(currentItemId ?? "card")}
                          behind={cardsBehind}
                          facts={jobFacts}
                          statusLabel={jobStatusLabel}
                          asked={askedForSponsor}
                          stageHeight={stageHeight}
                          onOpenSponsor={(() => {
                            const sp = (currentData as Job).sponsorInfo;
                            return onShowPublicProfile && sp?.userId
                              ? () =>
                                  onShowPublicProfile({
                                    USER_ID: String(sp.userId),
                                    name: sp.name || "",
                                    profileImageUrl: sp.image || null,
                                  })
                              : undefined;
                          })()}
                          scrollY={plateScrollY}
                          onReport={
                            reportTarget?.userId
                              ? () => setReportSheetOpen(true)
                              : undefined
                          }
                        />
                      ) : userType === "sponsor" ? (
                        <ApplicantProfileCard
                          currentData={currentData as ProfileDeckCard}
                          fullProfileCache={fullProfileCache}
                          fullProfileLoading={fullProfileLoading}
                        />
                      ) : (
                        <JobCardContent
                          currentData={currentData as Job}
                          waitlistedJobIds={waitlistedJobIds}
                          requestedSponsorJobIds={requestedSponsorJobIds}
                          appliedJobIds={appliedJobIds}
                          sponsorProfileCache={sponsorProfileCache}
                        />
                      )}
                    </ScreenContainer>
                  </Animated.ScrollView>
                )}
              </Animated.View>

              {/* Report — floats above the card as its own layer (a later
                  sibling in cardStage, so it paints on top) rather than
                  living inside PlateDeck/PlateView's tap-zone Pressables.
                  Deliberately NOT touching that gesture code: the plate row
                  advances on a right-two-thirds tap and reverses on a
                  left-third tap, and a small fixed-position button here
                  intercepts its own taps before they ever reach that
                  Pressable underneath, with zero risk of shifting the
                  advance/reverse boundary. Hidden during the "already
                  liked" dimmed state — that overlay's own Continue button
                  is the only interactive thing then. */}
              {/* v2's card carries its own report affordances (a flag on
                  the hero photo, a "Report <name>" link closing every
                  layout), so the floating flag stays with the old card. */}
              {!!reportTarget?.userId &&
                !isAlreadyLiked &&
                !(sponsorV2 && sponsorFacts) &&
                !(applicantV2 && jobFacts) && (
                <TouchableOpacity
                  style={styles.reportFlagBtn}
                  onPress={() => setReportSheetOpen(true)}
                  activeOpacity={0.75}
                  hitSlop={hitSlopTo44(32, 32)}
                  accessibilityRole="button"
                  accessibilityLabel={`Report ${reportTarget.name}`}
                >
                  <Flag size={14} color={Colors.paper} strokeWidth={2.25} />
                </TouchableOpacity>
              )}


              {isAlreadyLiked ? (
                /* "Already seen" overlay — replaces the floating Pass/
                   Connect buttons when the current card is one we've
                   already liked this session (almost always because
                   "Review again" replayed the deck from the top). The
                   dimmed card underneath is deliberately non-interactive
                   (see pointerEvents on profileFader above) so the only
                   way forward is a conscious tap on Continue — no
                   duplicate like call, no silent no-op that looks like a
                   bug. */
                <AlreadyLikedOverlay
                  userType={userType}
                  jobTitle={
                    "title" in currentData && currentData.title
                      ? String(currentData.title)
                      : undefined
                  }
                  company={
                    "company" in currentData && currentData.company
                      ? String(currentData.company)
                      : undefined
                  }
                  name={
                    "name" in currentData && currentData.name
                      ? String(currentData.name)
                      : undefined
                  }
                  onContinue={() => nextProfile(true)}
                />
              ) : (
                /* Floating action buttons — Hinge-style. Two circular
                    buttons sit on top of the scroll content with no tray
                    background, drop-shadowed against whatever's behind
                    them. The wrapper uses pointerEvents="box-none" so taps
                    on empty space between the buttons fall through to the
                    scroll, while the buttons themselves still receive
                    touches. The scroll content has bottom padding that
                    matches the button stack so the last section isn't
                    hidden under them. */
                <Animated.View
                  style={[
                    styles.floatingActionsRow,
                    deckV2 && styles.floatingActionsRowV2,
                    floatingActionsAnimatedStyle,
                  ]}
                  pointerEvents="box-none"
                >
                  {/* The decide control — a glass Pass circle and the
                      accept verb as one ink pill (DecisionPills). Verbs
                      know the role and the card: Connect (sponsor),
                      Interested (applicant), Ask for a sponsor (a role
                      with no sponsor yet).
                      Capped and centered (styles.verdictBarWrap) — on
                      iPad this control row would otherwise stretch to
                      ~1000pt+, same phone-only oversight ScreenContainer
                      fixes for reading columns elsewhere. */}
                  <View style={styles.verdictBarWrap}>
                    {applicantV2 ? (
                      /* The same control the sponsor decides with — the
                         accept verb knows the card: Interested, or Ask for
                         a sponsor on a role with no sponsor yet. */
                      <DecisionPills
                        passLabel="Pass"
                        acceptLabel={
                          askedForSponsor
                            ? "Next role"
                            : jobFacts?.unsponsored
                              ? "Ask for a sponsor"
                              : "Interested"
                        }
                        onPass={() => handleSwipe(false)}
                        onAccept={() => handleSwipe(true)}
                        disabled={isActionPending}
                        passAccessibilityLabel="Pass on this role"
                        acceptAccessibilityLabel={
                          askedForSponsor
                            ? "Next role"
                            : jobFacts?.unsponsored
                              ? "Ask for a sponsor for this role"
                              : "Show interest in this role"
                        }
                      />
                    ) : sponsorV2 ? (
                      /* Glass Pass circle, Connect in ink. */
                      <DecisionPills
                        passLabel="Pass"
                        acceptLabel="Connect"
                        onPass={() => handleSwipe(false)}
                        onAccept={() => handleSwipe(true)}
                        disabled={isActionPending}
                        passAccessibilityLabel={`Pass on ${sponsorFacts?.firstName || "this applicant"}`}
                        acceptAccessibilityLabel={`Connect with ${sponsorFacts?.firstName || "this applicant"}`}
                      />
                    ) : (
                    <VerdictBar
                      onPass={() => handleSwipe(false)}
                      onAccept={() => handleSwipe(true)}
                      disabled={isActionPending}
                      acceptLabel={
                        userType === "sponsor"
                          ? "CONNECT"
                          : "isSponsored" in currentData &&
                              currentData.isSponsored === false
                            ? "WAITLIST"
                            : "INTERESTED"
                      }
                      passAccessibilityLabel={
                        userType === "applicant" ? "Pass on this role" : "Pass"
                      }
                      acceptAccessibilityLabel={
                        userType === "applicant"
                          ? "Show interest in this role"
                          : "Connect with this applicant"
                      }
                    />
                    )}
                  </View>
                </Animated.View>
              )}
              {/* The quiet "Interest sent" note — last child of the stage
                  so it paints over the card. */}
              <SentNote note={sentNote} onDone={() => setSentNote(null)} />
              </View>
            </>
          )}
        </View>
      </SafeAreaView>

      <MatchCelebrationModal
        matchedUser={matchedUser}
        userType={userType}
        onDismiss={handleMatchModalDismiss}
        onMessage={handleMatchModalMessage}
      />

      {/* Profile Completion Modal */}
      <ProfileCompletionModal
        visible={showProfileCompletionModal}
        onClose={() => setShowProfileCompletionModal(false)}
        profileCompletion={
          userType === "sponsor"
            ? { ...profileCompletion, missingFields: missingName }
            : profileCompletion
        }
        forName={userType === "sponsor"}
        heldFor={heldForLabel}
        onGoToProfile={() => {
          setShowProfileCompletionModal(false);
          onNavigateToProfile?.();
        }}
        onTesterMode={() => {
          trackTesterModeEnabled({ source: "profile_completion_modal" });
          setIsTester(true);
          setShowProfileCompletionModal(false);
        }}
      />

      {/* Job Switcher Modal — sponsor picks which sponsored role the deck
          represents. Selection updates activeSponsoredJobId (re-fetches the
          profile pack relevant to that role) and resets the deck index so
          they start from card 1 of the new pack. */}
      <JobSwitcherSheet
        visible={showJobSwitcher}
        jobs={sponsoredJobs}
        activeJobId={activeSponsoredJobId}
        onSwitch={handleSwitchRole}
        onClose={() => setShowJobSwitcher(false)}
      />

      {/* Email Verification Modal — sponsors must verify work email before
          swiping. Soft gate: closing the modal just blocks swiping; the user
          can still navigate to other tabs (Profile etc.) to fix things. */}
      <Modal
        visible={showEmailVerificationModal}
        transparent
        animationType="none"
        onRequestClose={() => setShowEmailVerificationModal(false)}
      >
        <WorkEmailVerificationModal
          visible={showEmailVerificationModal}
          heldFor={heldForLabel}
          onClose={() => setShowEmailVerificationModal(false)}
          onTesterBypass={() => {
            setIsTester(true);
            setShowEmailVerificationModal(false);
          }}
        />
      </Modal>

      <JobDescriptionModal
        visible={showDescriptionModal}
        onClose={() => setShowDescriptionModal(false)}
        company={
          currentData && "company" in currentData
            ? String(currentData.company ?? "")
            : ""
        }
        description={
          currentData && "description" in currentData
            ? String(currentData.description ?? "")
            : ""
        }
      />

      <FullBioModal
        visible={showFullBio}
        onClose={() => setShowFullBio(false)}
        name={
          currentData && "name" in currentData
            ? String(currentData.name ?? "")
            : ""
        }
        bio={(() => {
          if (!currentData) return "";
          const uid =
            "USER_ID" in currentData ? currentData.USER_ID : undefined;
          const cachedBio = uid && fullProfileCache[String(uid)]?.bio;
          if (cachedBio) return cachedBio;
          return "bio" in currentData ? currentData.bio : "";
        })()}
      />

      {/* First-run editorial intro — full-screen, one-time per role,
          replayable via the header "?". */}
      <HomeIntro
        visible={showIntro}
        userType={userType}
        onDone={handleIntroDone}
      />

      <ReportUserSheet
        visible={reportSheetOpen}
        reportedName={reportTarget?.name || "this person"}
        isSubmitting={isReporting}
        onSubmit={handleSubmitReport}
        onClose={() => setReportSheetOpen(false)}
      />

      <LikeLimitGateModal
        visible={likeLimitGateOpen}
        onClose={() => setLikeLimitGateOpen(false)}
        isPremium={isPremium}
        userType={userType}
        card={likeGateCard}
        held={heldLikes}
        heldFull={likeGateFull}
        // The card is already held (or the queue is full) — either way
        // move on without recording a Pass against something they wanted.
        onHold={() => {
          setLikeLimitGateOpen(false);
          setActionPending(true);
          nextProfile(false);
        }}
        // Purchase already justifies proceeding — re-running the same
        // handleSwipe(true) re-checks the cap with fresh (post-purchase)
        // state rather than replaying a stale pre-purchase decision (see
        // the comment on the gate check itself). The current card sends
        // first (with its celebration); everything else held follows.
        onUnlocked={async () => {
          await handleSwipe(true);
          await sendHeldLikes("like_limit_gate");
        }}
      />

      <PremiumSheet
        visible={premiumSheetOpen}
        trigger="deck_done"
        heldLikes={heldLikes}
        onClose={() => setPremiumSheetOpen(false)}
        onUnlocked={() => sendHeldLikes("deck_done")}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.paper },
  safeArea: { flex: 1 },
  // 2026-05-26 Hinge-style redesign — layout primitives.
  // `pageContainer` is the flex-column that holds the sticky header,
  // the active profile scroll, and the sticky bottom action bar.
  pageContainer: { flex: 1, paddingHorizontal: PAGE_PADDING },
  // Each non-active deck state (empty / loading / no-applicants etc.)
  // fills the page beneath the header with its centered illustration.
  fullEmptyContainer: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingBottom: 80,
  },
  // The same, for content that can be taller than a small phone.
  fullEmptyScroll: { flex: 1 },
  fullEmptyScrollContent: {
    flexGrow: 1,
    alignItems: "center",
    justifyContent: "center",
    // Clears the floating tab bar.
    paddingBottom: 110,
  },
  // Wraps the profile scroll + whatever floats on top of it (the normal
  // Pass/Connect buttons, or the "already liked" overlay). Its bounds are
  // exactly the card area below the header, so an absoluteFill
  // overlay inside it never bleeds over the header/progress bar.
  cardStage: { flex: 1 },
  // Small dark scrim circle so a white Flag icon reads against ANY plate
  // background (photo, dark plate, light plate) — same reasoning as a
  // video player's overlay controls, not the app's usual light-glass
  // chrome, since this has to sit on top of unpredictable card content
  // rather than the page background.
  reportFlagBtn: {
    position: "absolute",
    top: 16,
    right: 16,
    zIndex: 3,
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: "rgba(10,10,10,0.4)",
    alignItems: "center",
    justifyContent: "center",
  },
  // The fade/translate wrapper around the active profile scroll. Drives
  // the cross-fade between deck entries via `mainAnimatedStyle` — which
  // also folds in the "already liked" dimmed-opacity look (see the comment
  // on mainAnimatedStyle for why that can't be a separate plain style).
  profileFader: { flex: 1 },
  // Vertical scroll for the active profile. Bottom padding leaves room
  // for the sticky action bar so the last section isn't covered.
  profileScrollContent: { paddingBottom: 120, paddingTop: 4 },
  // Sponsor deck v2: cancel the page padding (the card pads itself at the
  // Figma's 16pt gutter) and drop the bottom pad — the card's own tail
  // spacer already clears the floating pills.
  sponsorV2Bleed: { marginHorizontal: -PAGE_PADDING },
  sponsorV2ScrollContent: { paddingTop: 0, paddingBottom: 0 },

  // ── "Already liked" overlay (Review-again replay guard) ────────────


  // ── Floating action buttons (Hinge-style) ────────────────────────
  // Two free-standing circular buttons that sit on top of the scroll
  // content. The row is absolute so it stays pinned to the bottom of
  // the page while the scroll content flows freely behind it.
  // `pointerEvents="box-none"` on this wrapper (set on the JSX) means
  // taps in the gap between buttons fall through to the underlying
  // scroll, while the circles themselves still catch their own taps.
  floatingActionsRow: {
    position: "absolute",
    left: 0,
    right: 0,
    // Shared with the sponsor hero's stage math (it reserves this much
    // above the stage's bottom edge) — one number, one source.
    bottom: floatingActionsBottom(Platform.OS),
    paddingHorizontal: 24,
  },
  // Sponsor deck v2: the pills span the Figma's 16pt gutters (370 wide on
  // a 402 phone), so cancel the page padding the same way the card does.
  floatingActionsRowV2: {
    marginHorizontal: -PAGE_PADDING,
    paddingHorizontal: 16,
  },
  // Caps the verdict bar to a control's width instead of the full page —
  // ~984pt in portrait, ~1328pt landscape on a 13" iPad otherwise. Same
  // treatment a phone already gets (the row's own width there is well
  // under this), just enforced on iPad too.
  verdictBarWrap: {
    width: "100%",
    maxWidth: 480,
    alignSelf: "center",
  },


  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginBottom: Spacing.xxl,
    gap: 12,
  },
  progressHeaderContainer: { flex: 1 },
  progressHeaderHidden: { opacity: 0 },
  // 2026-05-27 redesign — progress indicator typography + segmented dots.
  //
  // The label row stacks a large bold current-card number against a thin
  // gray "/N" suffix (e.g. "3" + "/10"), matching the modern app pattern
  // used by Hinge / Bumble / similar swipe-decks. Below it, a row of 10
  // equal-width pill segments (one per card in DECK_SIZE) lights up
  // as the user advances — past cards filled black, current card filled
  // black, future cards a soft gray. Reads as a "deck remaining" gauge
  // rather than a generic loading bar, which fits the rest of the
  // deck-of-cards branding language in the app.
  progressLabelRow: {
    flexDirection: "row",
    alignItems: "baseline",
    gap: 2,
    marginBottom: 8,
  },
  // Matches the site's .stat-num (serif for stat/count displays) —
  // sized up so the counter reads as a stat, not a caption.
  progressCurrent: {
    fontFamily: Fonts.serif,
    fontSize: 20,
    color: Colors.ink,
  },
  progressTotal: {
    fontSize: 13,
    fontFamily: Fonts.sansSemiBold,
    color: Colors.muted,
    letterSpacing: -0.1,
  },
  progressDotsRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
  },
  progressDot: {
    flex: 1,
    height: 3,
    borderRadius: 2,
    backgroundColor: Colors.border,
  },
  progressDotFilled: {
    backgroundColor: Colors.ink,
  },
  // The current segment as plate ticks (PLATES_ENABLED) — same 3pt bar,
  // subdivided; hairline gaps so it still reads as one segment.
  progressDotTicks: {
    flexDirection: "row",
    gap: 2,
    backgroundColor: "transparent",
  },
  progressTick: {
    flex: 1,
    height: 3,
    borderRadius: 2,
    backgroundColor: Colors.border,
  },

  // 2026-05-27 redesign — Role switcher pill (sponsor-only).
  //
  // Replaces the prior low-contrast outlined chip with a filled black
  // pill that reads as a primary affordance (same language as the
  // floating Connect button + sponsor empty-state CTAs). When the
  // active role has pending applicants, a compact white-on-darker
  // count badge appears inline — the most important signal lives
  // directly in the header. Long titles still truncate gracefully
  // because the title text wraps in a flex-shrink wrapper.
  roleSwitcherPill: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: Colors.paper,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingVertical: 9,
    paddingLeft: 14,
    paddingRight: 12,
    borderRadius: 999,
    maxWidth: 200,
    gap: 8,
  },
  roleSwitcherTitle: {
    flexShrink: 1,
    fontSize: 13,
    fontFamily: Fonts.sansBold,
    color: Colors.ink,
    letterSpacing: -0.1,
  },
  roleSwitcherBadge: {
    minWidth: 22,
    height: 18,
    paddingHorizontal: 6,
    borderRadius: 9,
    backgroundColor: Colors.ink,
    alignItems: "center",
    justifyContent: "center",
  },
  roleSwitcherBadgeText: {
    fontSize: 10,
    fontFamily: Fonts.sansBold,
    color: Colors.paper,
    letterSpacing: 0.2,
  },
  // Modal: bottom sheet, content-sized, listing all sponsored jobs.
  // Matches the matches-screen modal aesthetic (40px top radius, 28px
  // padding) for visual consistency with the other DismissibleSheets.
  // Subtle active state — black border (no fill) so the row reads as
  // "currently selected" without competing with content underneath.
  // Count badge — pending applicants for a sponsored role. Same shape
  // regardless of count so the eye finds the high numbers fast; zero
  // counts use the muted variant below.

  // Modal Styles

  // Waitlisted overlay
  // Layout: Image on Left + Details on Right

  // Name Header - Full Width Below Image Section

  // Content Section

  // "Meet your sponsor" back face — centered sponsor identity block.
  // The sponsor's own-words Q&A section beneath the trust strip.

  // Back Card Insights
  // Section header on the back of the card (JOB SPONSOR, INSIGHTS) —
  // matches the front card's "ABOUT" label (sectionLabelSmall) so the
  // two faces share one type system.

  // Legacy styles (keep for backward compatibility)

  // Company & Location Badges

  // Summary Content

  // Detail Sections (for back of card)
  // Flat block — no shadow. The expanded-details list reads as a clean
  // stack of bordered sections rather than a pile of floating cards.

  // Legacy styles (keep for backward compatibility)


  // Legacy styles (keep for backward compatibility with other parts)
  // Back-face content padding. Bottom is trimmed so the insights preview
  // (up to 4 subsections + the expand hint) fits the fixed card height.

  // New Experience Card Styles

  // Education Card Styles

  // Certifications Grid

  // Languages Grid

  // Achievements Text

  // Job Detail Card (for expanded job details)

  // Primary CTA — a gentle, diffuse lift rather than a hard drop shadow,
  // so it reads as "the main action" without clashing with the now-flat
  // detail sections.

  // BACK OF CARD (INSIGHTS)

  // Redesigned Prompt Cards

  // Redesigned applicant back-of-card




  // Insight (prompt) cards — quote-bar style

  // Experience timeline

  // Education (back-of-card)

  // Achievements (back-of-card)

  // Languages

  // Centered "chapter" header for the INSIGHTS block on the back of the
  // card — uppercase label flanked by hairline rules.
  // Expand affordance under the insights preview — mirrors the front
  // card's "Read more" so the down-chevron's purpose is discoverable.
  // Sub-label inside the INSIGHTS section (DAY-TO-DAY, TEAM CULTURE…) —
  // matches the app's small uppercase label convention.
  // Body copy — aligned to the app's standard body text (descriptionText /
  // ProfileDetailSheet body): 14px / 500 / #333. Was 16/600/#000, which
  // ran heavier and larger than the rest of the app.

  // PROMPTS (Legacy)

  overlayCenter: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 36,
    zIndex: 10000,
  },
  emptyState: {
    alignItems: "center",
    justifyContent: "center",
    paddingVertical: 60,
  },
  emptyIconCircle: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: Colors.surface,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 20,
  },
  emptyTitle: { ...Type.heading, color: Colors.ink, marginBottom: 8 },
  emptySub: {
    fontFamily: Fonts.sansLight,
    fontSize: 16,
    color: Colors.body,
    textAlign: "center",
    marginBottom: 30,
  },

  // ── End-of-deck "You're all caught up" state ───────────────────────────────
  // When premium hides the primary CTA, the "Review again" button is the only
  // action — drop the top margin that otherwise spaces it under the primary.
  primaryBtn: {
    backgroundColor: Colors.ink,
    paddingVertical: 16,
    paddingHorizontal: 24,
    borderRadius: 30,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    justifyContent: "center",
  },
  primaryBtnText: {
    color: Colors.paper,
    fontFamily: Fonts.sansBold,
    fontSize: 15,
  },

  // ── Sponsor empty states (modern redesign) ────────────────────────
  // Container is similar to `emptyState` but with more breathing room,
  // wider max content area, and styling primitives shared across both
  // sponsor empty states ("Build your deck" + "Out in the wild").
  sponsorEmptyState: {
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 8,
    width: "100%",
    maxWidth: 380,
  },

  // Stacked-deck illustration — three nested rounded squares offset
  // like a deck of cards, the front one carrying an icon. Replaces
  // the generic gray icon circle for the "Build your deck" empty
  // state to visually evoke the missing roles.
  emptyDeckIllustration: {
    width: 132,
    height: 132,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 28,
  },
  emptyDeckCard: {
    width: 96,
    height: 116,
    borderRadius: 18,
    position: "absolute",
    backgroundColor: Colors.paper,
    borderWidth: 1.5,
    borderColor: Colors.border,
  },
  emptyDeckCardBack: {
    transform: [{ translateX: 18 }, { translateY: 10 }, { rotate: "8deg" }],
    opacity: 0.55,
  },
  emptyDeckCardMid: {
    transform: [{ translateX: -14 }, { translateY: 4 }, { rotate: "-5deg" }],
    opacity: 0.8,
  },
  emptyDeckCardFront: {
    backgroundColor: Colors.surface,
    borderColor: Colors.borderStrong,
    alignItems: "center",
    justifyContent: "center",
  },

  // Hero typography shared by both sponsor empty states.
  sponsorEmptyTitle: {
    ...Type.title,
    fontSize: 26,
    lineHeight: 30,
    color: Colors.ink,
    textAlign: "center",
    marginBottom: 10,
  },
  sponsorEmptySubtitle: {
    fontSize: 15,
    fontFamily: Fonts.sansMedium,
    color: Colors.body,
    textAlign: "center",
    lineHeight: 22,
    marginBottom: 26,
    paddingHorizontal: 8,
  },

  // Primary CTA — black pill with a trailing chevron, modeled after
  // the floating Connect button so the brand reads consistently.
  sponsorEmptyPrimary: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingHorizontal: 22,
    paddingVertical: 14,
    borderRadius: 999,
    backgroundColor: Colors.ink,
  },
  sponsorEmptyPrimaryText: {
    color: Colors.paper,
    fontSize: 15,
    fontFamily: Fonts.sansBold,
    letterSpacing: 0.2,
  },
  // Secondary action — outlined, lower visual weight.
  sponsorEmptyActions: {
    alignItems: "center",
    gap: 14,
    width: "100%",
  },

  // ── "LIVE" status pill (pulsing dot) ──────────────────────────────
  // Anchored above the "Out in the wild" state so the user reads
  // "your job is up and running" before "no applicants yet". The
  // dot animates between full opacity and 35% via `livePulseStyle`.
  livePill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 7,
    backgroundColor: Colors.ink,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 999,
    marginBottom: 20,
  },
  liveDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: Colors.paper,
  },
  livePillText: {
    color: Colors.paper,
    fontSize: 12,
    fontFamily: Fonts.sansSemiBold,
  },

  // Compact preview of the active sponsored job, anchored under the
  // LIVE pill in the "Out in the wild" state so the sponsor sees
  // exactly which role is being shopped around.
  sponsorWaitingJobCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    width: "100%",
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderRadius: 16,
    backgroundColor: Colors.paper,
    borderWidth: 1,
    borderColor: Colors.border,
    marginBottom: 24,
  },
  sponsorWaitingJobTitle: {
    fontSize: 16,
    fontFamily: Fonts.sansBold,
    color: Colors.ink,
    letterSpacing: -0.2,
  },
  sponsorWaitingJobCompany: {
    fontSize: 13,
    fontFamily: Fonts.sansMedium,
    color: Colors.body,
    marginTop: 3,
  },

});
