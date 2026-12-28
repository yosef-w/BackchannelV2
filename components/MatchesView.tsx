import { toMs } from "@/utils/serverTime";
import { DoorRefreshControl, DoorRefreshIndicator, useDoorRefresh } from "@/components/brand/DoorRefresh";
import { HeaderPill, PageHeader } from "@/components/ui/PageHeader";
import {
    trackApplicantLikedBack,
    trackJobLiked,
    trackMatchCreated,
    trackMatchMessageTapped,
    trackReferralWithdrawn,
    trackSponsorLikedBack,
} from "@/lib/analytics/mixpanel";
import { Colors, Fonts, Spacing } from "@/constants/theme";
import {
    getJobDetail,
    getMyJobs,
    type SilverJobDetail,
    likeBackSponsor,
    likeJob,
    likeProfile,
    recordJobFeedAction,
    sponsorJob,
    withdrawReferral,
} from "@/lib/api";
import { useJobsStore } from "@/stores/useJobsStore";
import { useToastStore } from "@/stores/useToastStore";
import { useUserProfileStore } from "@/stores/useUserProfileStore";
import { useBrandMoments } from "@/lib/brandMoments";
import { markSponsorRequestAccepted } from "@/utils/sponsorRequestCache";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
    ChevronRight,
    Clock,
    Handshake,
    Info,
    MessageCircle,
    Zap,
} from "@/components/ui/icons";
import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  MatchCelebrationModal,
  type MatchedUser,
} from "@/components/home/MatchCelebrationModal";
import {
    AppState,
    Modal,
    ScrollView,
    StyleSheet,
    Text,
    TouchableOpacity,
    View,
} from "react-native";
import Animated, {
    FadeInDown,
    FadeOut,
} from "react-native-reanimated";
import { getRelativeTime } from "@/utils/relativeTime";
import {
    InterestedApplicant,
    InterestedSponsor,
    JobOpportunity,
    Match,
    Referral,
    SponsorRequest,
    WaitlistedJob,
    fetchSponsoredJobEnrichment,
    interestedApplicantsQuery,
    interestedSponsorsQuery,
    likedJobsQuery,
    matchesQuery,
    matchesScreenKeys,
    ownPostingsByListing,
    pendingWithdrawals,
    referralsQuery,
    sponsorRequestsQuery,
    waitlistedJobsQuery,
} from "./matches/matchesQueries";
import { JobDetailModal } from "./matches/JobDetailModal";
import { ReferralDetailModal } from "./matches/ReferralDetailModal";
import { SponsorReferralDetailModal } from "./matches/SponsorReferralDetailModal";
import { RolePickerModal } from "./matches/RolePickerModal";
import { SponsorMatchesSections } from "./matches/SponsorMatchesSections";
import { ApplicantMatchesSections } from "./matches/ApplicantMatchesSections";
import { SponsorRequestModal } from "./matches/SponsorRequestModal";
import { SrJobDetailModal } from "./matches/SrJobDetailModal";
import { WaitlistedJobModal } from "./matches/WaitlistedJobModal";
import { WithdrawReferralModal } from "./matches/WithdrawReferralModal";
import { ProfileDetailSheet } from "./ui/ProfileDetailSheet";
import { ScreenContainer } from "./ui/ScreenContainer";
import { ReferralsSections } from "./referrals/ReferralsSections";
import {
  buildReferralRows,
  type ReferralRow,
  type ThreadLike,
} from "./referrals/referralRows";
import { HowItWorksSheet } from "./referrals/HowItWorksSheet";
import { submitQuickCheckIn } from "./referrals/quickCheckIn";
import type { CheckInChip, UpNextAction } from "./referrals/upNext";
import { suggestedOpener } from "./messages/conversationStarters";
import { setThreadIntent } from "./messages/threadIntent";
import { Layout } from "@/lib/responsive";
import { createSeenOnce } from "@/lib/seenOnce";

// React Query keys + shared query definitions, plus the Match/Referral/
// JobOpportunity/SponsorRequest/InterestedApplicant/WaitlistedJob types and
// the parseSkillsField helper, live in matchesQueries.ts so other screens
// (e.g. HomeView's "Your Move" strip) can subscribe to the same cache
// entries and reuse the same shapes.

/**
 * What the Referrals tab hands MatchesView when it renders as that tab's
 * list (variant "referrals"): the conversations MessagesView owns, and the
 * ways back into it. Everything else — every query, sheet, and action —
 * is MatchesView's own, unchanged.
 */
export interface ReferralsListContext {
  conversations: ThreadLike[];
  conversationsLoading: boolean;
  conversationsError: string | null;
  selectedConversationId?: string | null;
  onOpenConversation: (conversationId: string) => void;
  /** Open the check-in sheet, focused on one referral when given. */
  onUpdateStatus: (referralId?: string) => void;
  onRefreshConversations: () => Promise<unknown>;
  hasMore: boolean;
  loadingMore: boolean;
  onLoadMore: () => void;
  onEmptyAction: () => void;
}

const headerEntrance = createSeenOnce();

/** One person can be waiting on several roles; each is its own connect. */
const interestKey = (a: InterestedApplicant) =>
  `${a.applicantUserId}:${a.jobId}`;

export function MatchesView({
  userType = "sponsor",
  onNavigateToMessages,
  onOpenCheckIn,
  variant = "matches",
  referralsList,
}: {
  /** "referrals" renders the merged Referrals list instead of the Matches
   * sections (REFERRALS_TAB_ENABLED). Requires `referralsList`. */
  variant?: "matches" | "referrals";
  referralsList?: ReferralsListContext;
  userType?: "applicant" | "sponsor";
  // Second arg is the counterpart user id (the OTHER participant in the
  // conversation — sponsor for an applicant caller, applicant for a sponsor
  // caller). Required to disambiguate when a sponsor has multiple matched
  // applicants on the same job, since every one of those conversations
  // shares the same jobId. Optional for legacy call sites where there can
  // only ever be one conversation per job (applicant→sponsor direction).
  onNavigateToMessages?: (jobId: string, userId?: string) => void;
  /**
   * Opens the global referral check-in modal (owned by MainApp, triggered
   * normally via the header clipboard icon). Wired to the stale-referral
   * nudge banner below so "Check in now" doesn't need its own duplicate
   * modal — it just opens the same one, pre-loaded with the same data.
   */
  onOpenCheckIn?: () => void;
}) {
  // Every "which detail modal is open" question on this screen is mutually
  // exclusive (opening one always meant closing the others via
  // closeAllModals below) — a single discriminated union replaces what used
  // to be 8 separate useState<T | null> selections. Individual `selectedX`
  // consts below are derived so the rest of this file (and the render body)
  // reads exactly as it did before this consolidation.
  type ActiveModal =
    | { kind: "profile"; profile: Match }
    | {
        kind: "roleGroup";
        group: {
          items: Match[];
          getMessageUserId: (m: Match) => string | undefined;
        };
      }
    | { kind: "job"; job: JobOpportunity }
    | { kind: "referral"; referral: Referral }
    | { kind: "interestedApplicant"; applicant: InterestedApplicant }
    | { kind: "interestedSponsor"; sponsor: InterestedSponsor }
    | { kind: "sponsorRequest"; request: SponsorRequest }
    | { kind: "waitlistedJob"; job: WaitlistedJob };

  const [activeModal, setActiveModal] = useState<ActiveModal | null>(null);
  // What's on screen right now, for replies that land after the person has
  // moved on: a result may only change the sheet it was asked from.
  const activeModalRef = useRef<ActiveModal | null>(null);
  useEffect(() => {
    activeModalRef.current = activeModal;
  }, [activeModal]);
  useEffect(
    () => () => {
      activeModalRef.current = null;
    },
    [],
  );
  const isOpen = (kind: ActiveModal["kind"], id: string) => {
    const open = activeModalRef.current;
    if (open?.kind !== kind) return false;
    switch (open.kind) {
      case "sponsorRequest":
        return open.request.requestId === id;
      case "interestedApplicant":
        return interestKey(open.applicant) === id;
      case "interestedSponsor":
        return open.sponsor.likeId === id;
      case "waitlistedJob":
        return open.job.waitlist_id === id;
      default:
        return false;
    }
  };
  const selectedProfile =
    activeModal?.kind === "profile" ? activeModal.profile : null;
  // Role-picker for grouped match cards: when a person is matched on several
  // roles, tapping the card (or its Message button) opens this sheet so the
  // user explicitly chooses which role to view or message — instead of the
  // card silently picking the most-recent one.
  const roleGroup =
    activeModal?.kind === "roleGroup" ? activeModal.group : null;
  const selectedJob = activeModal?.kind === "job" ? activeModal.job : null;
  const selectedReferral =
    activeModal?.kind === "referral" ? activeModal.referral : null;
  const [modalMode, setModalMode] = useState<"view" | "message">("view");
  const [message, setMessage] = useState("");
  // The title slides in on the first visit of the session only — the tab
  // unmounts on blur, and replaying it every time made the screen look like
  // it was reloading (lib/seenOnce.ts).
  const [animateHeader] = useState(() => headerEntrance.isNew(variant));
  useEffect(() => {
    headerEntrance.markSeen([variant]);
  }, [variant]);
  // "See all" full-list screen for a MatchSection group that's over its row
  // cap. Only one role's sections are ever mounted at a time, so a single
  // piece of state (which group, for the current userType) is enough.
  const [expandedGroup, setExpandedGroup] = useState<
    "yourMove" | "matched" | "inProgress" | null
  >(null);
  // Public-profile fetch state for the matched-profile modal moved into
  // the shared ProfileDetailSheet component — no longer needed here.

  // Interested applicants (applicants who liked a sponsored job, sponsor
  // hasn't liked back). The list itself is
  // cached via useQuery further below.
  const selectedInterestedApplicant =
    activeModal?.kind === "interestedApplicant" ? activeModal.applicant : null;

  // Interested sponsors (sponsors who liked the applicant, no match yet).
  const selectedInterestedSponsor =
    activeModal?.kind === "interestedSponsor" ? activeModal.sponsor : null;
  // Mutual match born from a like-back — drives the same celebration
  // modal the swipe deck uses, instead of the old toast-only treatment.
  const [celebratedMatch, setCelebratedMatch] = useState<MatchedUser | null>(
    null,
  );
  // Job detail layered OVER the interested-sponsor profile sheet — the
  // applicant tapped the "WANTS YOU FOR" role block to go deeper on the job
  // before deciding to connect. Separate state (not an activeModal kind) so
  // the profile sheet stays open underneath; closing the job modal returns
  // to it.
  const [interestedSponsorJob, setInterestedSponsorJob] =
    useState<JobOpportunity | null>(null);
  // True while the background full-posting fetch is in flight — the modal
  // shows a details skeleton instead of letting the content pop in.
  // Holds that job's id, so an earlier job's reply can't end it.
  const [enrichingSponsorJob, setEnrichingSponsorJob] = useState<string | null>(
    null,
  );
  // Same, for the In Progress (liked) job sheet.
  const [enrichingSelectedJob, setEnrichingSelectedJob] = useState<
    string | null
  >(null);
  // Job detail layered OVER the matched-profile sheet — the user tapped
  // the profile's role ticket to see the full role. Mirrors
  // interestedSponsorJob (the profile sheet hides while this shows and
  // takes its presentation slot back on close).
  const [matchedProfileJob, setMatchedProfileJob] =
    useState<JobOpportunity | null>(null);
  const [enrichingMatchedProfileJob, setEnrichingMatchedProfileJob] = useState<
    string | null
  >(null);

  /**
   * Build the richest JobOpportunity we can for an interested sponsor's
   * role context. There's no applicant-facing single-job endpoint, but the
   * Home deck cache often has the full posting (description, skills,
   * benefits) — enrich from it when the jobId matches, and fall back to the
   * like-row's title/company (the modal hides sections whose data is
   * missing). The sponsor herself is the job's sponsor, so her identity
   * fills the "Introduced By" card either way.
   */
  const buildInterestedSponsorJob = (
    s: InterestedSponsor,
  ): JobOpportunity => {
    const deckJob = s.jobId
      ? useJobsStore.getState().jobs.find((j) => j.id === s.jobId)
      : undefined;
    return {
      id: s.jobId || `interested-${s.likeId}`,
      jobId: s.jobId,
      title: s.jobTitle || deckJob?.title || "A role at their company",
      company: s.jobCompany || deckJob?.company || s.company || "",
      location: deckJob?.location || "",
      salary: deckJob?.salary || "",
      type: deckJob?.type || "",
      experienceLevel: deckJob?.experienceLevel || "",
      image: s.image,
      companyLogoUrl: deckJob?.image || undefined,
      url: deckJob?.url || undefined,
      description: deckJob?.description || "",
      skills: deckJob?.skills || [],
      benefits: deckJob?.benefits || [],
      coreResponsibilities: deckJob?.coreResponsibilities || "",
      workArrangement: deckJob?.workArrangement || "",
      status: "ACTIVE",
      sponsorInfo: {
        name: s.name,
        role: s.role,
        image: s.image,
        canRefer: false,
      },
    };
  };

  /**
   * Open the job modal immediately with whatever we already have (like-row
   * basics + deck-cache enrichment), then fetch the FULL posting in the
   * background — the interested-sponsor payload only carries title/company,
   * so without this the modal is near-empty unless the job happened to be
   * in today's deck. Merge only lands if the modal is still showing the
   * same job.
   */
  /**
   * Open the full job sheet for the role a matched profile is about —
   * instant basics from the match row (role-aware: the counterpart is the
   * insider when an applicant is viewing; the viewer themself when a
   * sponsor is, since it's their posting), full posting merged in from
   * the background fetch.
   */
  const openMatchedProfileJob = (m: Match) => {
    const self = useUserProfileStore.getState().data.personal;
    const sponsorInfo =
      userType === "applicant"
        ? {
            name: m.name || "Sponsor",
            role: m.role || "",
            image: m.image || "",
            canRefer: false,
          }
        : {
            name: self.fullName || "You",
            role: "",
            image: self.profileImage || "",
            canRefer: false,
          };
    const base: JobOpportunity = {
      id: m.jobId || `match-${m.id}`,
      jobId: m.jobId,
      title: m.appliedRole || "This role",
      company: m.company || "",
      location: "",
      salary: "",
      type: "",
      image: sponsorInfo.image,
      companyLogoUrl: m.companyLogoUrl || undefined,
      description: "",
      skills: [],
      benefits: [],
      status: "MATCHED",
      sponsorInfo,
    };
    setMatchedProfileJob(base);
    setEnrichingMatchedProfileJob(base.id);
    fetchSponsoredJobEnrichment({
      jobId: m.jobId,
      title: m.appliedRole,
      company: m.company,
    })
      .then((enriched) => {
        if (!enriched) return;
        setMatchedProfileJob((prev) =>
          prev && prev.id === base.id ? { ...prev, ...enriched } : prev,
        );
      })
      .catch(() => {
        // Best-effort — the modal already shows the basics.
      })
      .finally(() =>
        setEnrichingMatchedProfileJob((id) => (id === base.id ? null : id)),
      );
  };

  const openInterestedSponsorJob = (s: InterestedSponsor) => {
    const base = buildInterestedSponsorJob(s);
    setInterestedSponsorJob(base);
    setEnrichingSponsorJob(base.id);

    fetchSponsoredJobEnrichment({
      jobId: s.jobId,
      title: s.jobTitle,
      company: s.jobCompany,
    })
      .then((enriched) => {
        if (!enriched) return;
        setInterestedSponsorJob((prev) =>
          prev && prev.id === base.id ? { ...prev, ...enriched } : prev,
        );
      })
      .catch(() => {
        // Best-effort enrichment — the modal already shows the basics.
      })
      .finally(() =>
        setEnrichingSponsorJob((id) => (id === base.id ? null : id)),
      );
  };

  // Sponsor-requests — applicants asking sponsors at the company to sponsor a
  // specific job. List cached via useQuery below.
  const selectedSponsorRequest =
    activeModal?.kind === "sponsorRequest" ? activeModal.request : null;

  // ── Sponsor-request job detail (full role data fetched on tap) ────────
  const [srJobDetailVisible, setSrJobDetailVisible] = useState(false);
  const [srJobDetailLoading, setSrJobDetailLoading] = useState(false);
  const [srJobDetailError, setSrJobDetailError] = useState<string | null>(null);
  const [srJobDetail, setSrJobDetail] = useState<SilverJobDetail | null>(
    null,
  );

  // ── Sponsor-request multi-step flow state ──────────────────────────────
  // Step 1 = overview, 2 = confirm (relationship + canRefer), 3 = insights, 4 = success
  const [srStep, setSrStep] = useState(1);
  const [srRelationship, setSrRelationship] = useState<string | null>(null);
  const [srCanRefer, setSrCanRefer] = useState<boolean | null>(null);
  const [srDayToDay, setSrDayToDay] = useState("");
  const [srTeamCulture, setSrTeamCulture] = useState("");
  const [srIdealCandidate, setSrIdealCandidate] = useState("");
  const [srInsiderInsights, setSrInsiderInsights] = useState("");
  // Postings created for a request whose connect step then failed: a retry
  // carries on from there instead of sponsoring twice.
  const srPostedRef = useRef(new Map<string, string>());
  const [srNewJobId, setSrNewJobId] = useState<string | null>(null);
  // True only when the connect came back as a mutual match: the server
  // refuses a conversation before that, so "Message now" waits for it.
  const [srMatched, setSrMatched] = useState(false);

  // Real matches — fetched via React Query so the list is cached across tab
  // switches. On re-entry the cached matches paint instantly (no spinner) and
  // a background refetch keeps them fresh. `matchesLoading` / `matchesError`
  // below preserve the exact shapes the JSX already consumes.

  // Liked / waitlisted jobs (applicants) and referrals (both roles) — all
  // cached via useQuery below; only the spinner UI state stays local.
  const selectedWaitlistedJob =
    activeModal?.kind === "waitlistedJob" ? activeModal.job : null;

  const [withdrawingReferralId, setWithdrawingReferralId] = useState<
    string | null
  >(null);
  const [confirmingWithdrawReferral, setConfirmingWithdrawReferral] =
    useState<Referral | null>(null);
  const [undoToastVisible, setUndoToastVisible] = useState(false);
  const [pendingWithdrawApplicantName, setPendingWithdrawApplicantName] =
    useState<string>("");
  // Each referral's undo-delay commit timer, tracked independently by id —
  // NOT a single shared timer. Withdrawing referral B while referral A's 6s
  // undo window is still open used to clearTimeout the one shared timer
  // (which was A's pending commit) and reschedule it for B only, so A's
  // real withdrawReferral() call never fired: the UI kept showing A as
  // withdrawn forever while the backend still had it as REFERRED, with no
  // error and no way to notice. A Map lets every pending withdrawal commit
  // on its own schedule regardless of how many others are also pending.
  const withdrawTimeoutsRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(
    new Map(),
  );
  // Leaving Matches (tab switch, navigating into a thread) during an open
  // undo window used to just clearTimeout the shared timer implicitly on
  // remount — with per-referral timers there was no cleanup at all, so N
  // overlapping undo windows meant N timers left running against an
  // unmounted component, each eventually setState-ing into thin air and
  // still firing commitWithdrawReferral late. Committing immediately on
  // unmount (rather than merely clearing) is the one option that doesn't
  // leave the backend silently disagreeing with what the optimistic UI
  // told the user just before they navigated away — the undo affordance
  // itself is gone the moment this screen isn't visible to act on it.
  useEffect(() => {
    // The Map itself is never reassigned (only mutated via set/delete/clear
    // on the same instance), so capturing it here isn't strictly required
    // for correctness — done anyway to read as an explicit snapshot rather
    // than a live .current access inside the cleanup.
    const timeouts = withdrawTimeoutsRef.current;
    const commitAll = () => {
      if (timeouts.size === 0) return;
      const ids = [...timeouts.keys()];
      for (const timeoutId of timeouts.values()) clearTimeout(timeoutId);
      timeouts.clear();
      setPendingWithdraw(null);
      setUndoToastVisible(false);
      for (const id of ids) commitWithdrawReferral(id).catch(() => {});
    };
    // Leaving the app counts too: iOS freezes the timers, and closing the
    // app from there would drop a withdrawal they were told had happened.
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "background") commitAll();
    });
    return () => {
      sub.remove();
      commitAll();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Which referral the visible undo toast currently belongs to — a ref,
  // not state, since it only needs synchronous reads inside setTimeout
  // closures (a plain state read there would close over whatever the value
  // was when THAT timer was created — stale the moment a later withdrawal
  // replaces it as the visible toast) and is never itself read in render
  // (pendingWithdrawApplicantName + undoToastVisible drive what's shown).
  // Only one toast shows at a time, but every referral's own commit still
  // happens independently regardless of which one currently owns it.
  const pendingWithdrawReferralIdRef = useRef<string | null>(null);
  // The page scroll — Referrals scrolls it to the top when a row is
  // brought up to Up next, so the swap happens in view.
  const scrollRef = useRef<ScrollView>(null);
  const setPendingWithdraw = (id: string | null, name = "") => {
    pendingWithdrawReferralIdRef.current = id;
    setPendingWithdrawApplicantName(name);
  };
  const showToast = useToastStore((state) => state.showToast);
  const queryClient = useQueryClient();

  // Matches, likedJobs, sponsorRequests, interestedApplicants,
  // waitlistedJobs, and referrals — every list on this screen is defined
  // once in matchesQueries.ts (shared with HomeView's "Your Move" strip)
  // and just consumed here via useQuery. Caching keeps the tab painting
  // instantly on re-entry while a background refetch keeps lists fresh.
  const {
    data: matches = [],
    isPending: matchesLoading,
    error: matchesErrorObj,
  } = useQuery(matchesQuery(userType));
  const matchesError =
    matchesErrorObj instanceof Error
      ? matchesErrorObj.message
      : matchesErrorObj
        ? "Failed to fetch matches"
        : null;

  // Called after any mutation that changes the match set. Invalidates every
  // cached list on the screen (shared "matchesScreen" root) so they all
  // refetch in the background and stay in sync.
  const refreshMatchSections = () => {
    queryClient.invalidateQueries({ queryKey: matchesScreenKeys.root });
  };

  // A new match comes with a new conversation, and the inbox list never
  // refetches on its own (staleTime: Infinity, kept live by its socket,
  // which only announces messages). Without this the match sat under "In
  // motion" as "talking" instead of asking them to say hello.
  const refreshAfterMatch = () => {
    refreshMatchSections();
    queryClient.invalidateQueries({ queryKey: ["conversations"] });
  };

  // One connect at a time per person and role. The ref is what stops a second
  // fast tap: the busy state only disables the button on the next render.
  // Someone else's request isn't held up by it. False = already running.
  const connectingRef = useRef(new Set<string>());
  const [connecting, setConnecting] = useState<ReadonlySet<string>>(new Set());
  const connectOnce = async (key: string, run: () => Promise<void>) => {
    if (connectingRef.current.has(key)) return false;
    connectingRef.current.add(key);
    setConnecting(new Set(connectingRef.current));
    try {
      await run();
    } finally {
      connectingRef.current.delete(key);
      setConnecting(new Set(connectingRef.current));
    }
    return true;
  };

  // Pull-to-refresh. Nothing else live-updates this screen (no socket, and a
  // like from another device produces no client event), so this is the user's
  // reliable manual way to pull new likes/matches/requests. Invalidating the
  // shared root refetches every section; awaiting it keeps the spinner up
  // until the lists actually settle.
  const [refreshing, setRefreshing] = useState(false);
  const doorRefresh = useDoorRefresh(refreshing);
  const onRefresh = async () => {
    setRefreshing(true);
    try {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: matchesScreenKeys.root }),
        referralsList?.onRefreshConversations(),
      ]);
    } finally {
      setRefreshing(false);
    }
  };

  // Optimistic-update helpers — patch a cached sub-section list in place.
  // Each keeps the exact (prev) => ... updater shape the mutation handlers
  // used with their old useState setters, so the call sites are unchanged.
  const patchSponsorRequests = (
    updater: (prev: SponsorRequest[]) => SponsorRequest[],
  ) =>
    queryClient.setQueryData<SponsorRequest[]>(
      matchesScreenKeys.sponsorRequests(userType),
      (prev) => updater(prev ?? []),
    );
  const patchInterestedApplicants = (
    updater: (prev: InterestedApplicant[]) => InterestedApplicant[],
  ) =>
    queryClient.setQueryData<InterestedApplicant[]>(
      matchesScreenKeys.interestedApplicants(userType),
      (prev) => updater(prev ?? []),
    );
  const patchWaitlistedJobs = (
    updater: (prev: WaitlistedJob[]) => WaitlistedJob[],
  ) =>
    queryClient.setQueryData<WaitlistedJob[]>(
      matchesScreenKeys.waitlistedJobs(userType),
      (prev) => updater(prev ?? []),
    );
  const patchInterestedSponsors = (
    updater: (prev: InterestedSponsor[]) => InterestedSponsor[],
  ) =>
    queryClient.setQueryData<InterestedSponsor[]>(
      matchesScreenKeys.interestedSponsors(userType),
      (prev) => updater(prev ?? []),
    );
  const patchReferrals = (updater: (prev: Referral[]) => Referral[]) =>
    queryClient.setQueryData<Referral[]>(
      matchesScreenKeys.referrals(userType),
      (prev) => updater(prev ?? []),
    );

  // Liked jobs (applicant) — cached so the section paints instantly on re-entry.
  const {
    data: likedJobs = [],
    isLoading: likedJobsLoading,
    error: likedJobsErrorObj,
  } = useQuery(likedJobsQuery(userType));
  const likedJobsError =
    likedJobsErrorObj instanceof Error ? likedJobsErrorObj.message : null;

  // Interested sponsors (applicant) — cached for instant re-entry. Query
  // definition is shared with HomeView's "Your Move" strip (see
  // matchesQueries.ts) so both screens read one cache entry.
  const {
    data: interestedSponsors = [],
    isLoading: interestedSponsorsLoading,
    error: interestedSponsorsErrorObj,
  } = useQuery(interestedSponsorsQuery(userType));
  const interestedSponsorsError =
    interestedSponsorsErrorObj instanceof Error
      ? interestedSponsorsErrorObj.message
      : null;

  // Fetch sponsor-requests (sponsor view) — applicants asking employees at
  // the sponsor's company to sponsor a job. Source of truth is
  // `matching.sponsor_requests` via GET /api/jobs/sponsor-requests/ (PR #57),
  // so this section is robust to the sponsor deleting / marking-read the
  // associated notification on the Notifications screen.
  const {
    data: sponsorRequests = [],
    isLoading: sponsorRequestsLoading,
    error: sponsorRequestsErrorObj,
  } = useQuery(sponsorRequestsQuery(userType));
  const sponsorRequestsError =
    sponsorRequestsErrorObj instanceof Error
      ? sponsorRequestsErrorObj.message
      : null;

  // Fetch interested applicants (sponsor view) — applicants who swiped right
  // on one of the sponsor's active jobs but the sponsor hasn't liked them back.
  // Queries all active sponsored jobs in parallel, then flattens and deduplicates.
  const {
    data: interestedApplicants = [],
    isLoading: interestedApplicantsLoading,
    error: interestedApplicantsErrorObj,
  } = useQuery(interestedApplicantsQuery(userType));
  const interestedApplicantsError =
    interestedApplicantsErrorObj instanceof Error
      ? interestedApplicantsErrorObj.message
      : null;

  // Waitlisted jobs (applicant) — cached for instant re-entry.
  const {
    data: waitlistedJobs = [],
    isLoading: waitlistedJobsLoading,
    error: waitlistedJobsErrorObj,
  } = useQuery(waitlistedJobsQuery(userType));
  const waitlistedJobsError =
    waitlistedJobsErrorObj instanceof Error
      ? waitlistedJobsErrorObj.message
      : null;

  // Referrals (both roles) — sponsors see submitted, applicants see received.
  // Cached for instant re-entry.
  const {
    data: referrals = [],
    isLoading: referralsLoading,
    error: referralsErrorObj,
  } = useQuery(referralsQuery(userType));
  const referralsError =
    referralsErrorObj instanceof Error ? referralsErrorObj.message : null;

  // Stale-referral nudge — a referral that's been sitting at "Referred"
  // (no progress reported) for a week or more is exactly the kind of thing
  // that otherwise silently rots: the applicant forgets to update, the
  // sponsor never finds out either way. Surfaced as a banner rather than a
  // push, since it needs no backend support at all — just today's already-
  // fetched referrals list.
  const STALE_REFERRAL_DAYS = 7;
  const staleReferrals = useMemo(() => {
    const cutoff = Date.now() - STALE_REFERRAL_DAYS * 24 * 60 * 60 * 1000;
    return referrals.filter((r) => {
      if (r.status !== "REFERRED") return false;
      if (r.checkInStage && r.checkInStage !== "Referred") return false;
      // A check-in submitted from this device within the window counts as
      // an update even when the stage stayed "Referred" — confirming "no
      // movement yet" is still checking in, so stop nagging for a week.
      if (toMs(r.lastLocalCheckInAt) > cutoff) return false;
      const created = toMs(r.createdAt);
      return created > 0 && created <= cutoff;
    });
  }, [referrals]);

  const openProfile = (profile: Match, mode: "view" | "message") => {
    // The matched-profile modal is now the shared ProfileDetailSheet,
    // which owns its own public-profile fetch. We just need to flag
    // which profile is selected; the sheet handles the rest.
    setModalMode(mode);
    setActiveModal({ kind: "profile", profile });
  };

  // Row-grouping callbacks for renderMatchRows (components/matches/matchRowBuilders.tsx):
  // one row per counterpart, opening the role picker when they matched on
  // multiple jobs, otherwise viewing/messaging that single match directly.
  // Every detail surface on this screen is a root-level RN Modal, and the
  // "See all" list (MatchListScreen → EditorScreen) is one too. iOS won't
  // present a second sibling Modal while the first is up — it queues it,
  // so a row tapped inside a list appeared to do nothing until the list
  // was closed, then popped. Opening from a list therefore closes the
  // list first (its slide-out), presents the detail on the next tick, and
  // remembers the group so the list slides back once every detail is gone.
  const returnToGroupRef = useRef<typeof expandedGroup>(null);
  const viaList = <A extends unknown[]>(fn: (...args: A) => void) =>
    (...args: A) => {
      if (!expandedGroup) {
        fn(...args);
        return;
      }
      returnToGroupRef.current = expandedGroup;
      setExpandedGroup(null);
      setTimeout(() => fn(...args), 380);
    };
  const anyDetailOpen =
    !!activeModal ||
    !!interestedSponsorJob ||
    !!matchedProfileJob ||
    srJobDetailVisible ||
    !!celebratedMatch ||
    !!confirmingWithdrawReferral;
  useEffect(() => {
    if (anyDetailOpen || !returnToGroupRef.current) return;
    const group = returnToGroupRef.current;
    returnToGroupRef.current = null;
    const t = setTimeout(() => setExpandedGroup(group), 350);
    return () => clearTimeout(t);
  }, [anyDetailOpen]);

  const matchRowCallbacks = {
    onOpenRoleGroup: viaList(
      (group: {
        items: Match[];
        getMessageUserId: (m: Match) => string | undefined;
      }) => setActiveModal({ kind: "roleGroup", group }),
    ),
    onOpenProfile: viaList(openProfile),
    onMessageTapped: (match: Match, userId: string | undefined) => {
      trackMatchMessageTapped({ jobId: match.jobId });
      onNavigateToMessages?.(match.jobId ?? "", userId);
    },
  };

  const openJob = (job: JobOpportunity) => {
    setActiveModal({ kind: "job", job });
    // Parity with the layered opens: the liked-jobs payload is missing
    // fields the full posting carries (URL, responsibilities, work
    // arrangement — see BACKEND doc §P), so In Progress sheets looked
    // thinner than Your Move's. Fill the gaps in the background.
    setEnrichingSelectedJob(job.id);
    fetchSponsoredJobEnrichment({
      jobId: job.jobId,
      title: job.title,
      company: job.company,
    })
      .then((enriched) => {
        if (!enriched) return;
        setActiveModal((prev) =>
          prev?.kind === "job" && prev.job.id === job.id
            ? { kind: "job", job: { ...prev.job, ...enriched } }
            : prev,
        );
      })
      .catch(() => {
        // Best-effort — the modal already shows the liked-job data.
      })
      .finally(() =>
        setEnrichingSelectedJob((id) => (id === job.id ? null : id)),
      );
  };

  const openInterestedSponsor = (sponsor: InterestedSponsor) => {
    // The shared ProfileDetailSheet fetches the public profile itself from
    // `userId`, so this just flags which sponsor is selected.
    setActiveModal({ kind: "interestedSponsor", sponsor });
  };

  /** Fetch full role detail for the currently selected sponsor request. */
  const openSrJobDetail = async () => {
    if (!selectedSponsorRequest?.jobId) return;
    const { requestId, jobId } = selectedSponsorRequest;
    setSrJobDetailVisible(true);
    setSrJobDetailLoading(true);
    setSrJobDetailError(null);
    try {
      const detail = await getJobDetail(jobId);
      if (!isOpen("sponsorRequest", requestId)) return;
      setSrJobDetail(detail);
    } catch (err) {
      if (!isOpen("sponsorRequest", requestId)) return;
      setSrJobDetailError(
        err instanceof Error ? err.message : "Failed to load role details",
      );
    } finally {
      if (isOpen("sponsorRequest", requestId)) setSrJobDetailLoading(false);
    }
  };

  // Quietly prefetch the silver job detail as soon as a sponsor-request
  // modal opens so the company logo can render on the hero card (PR #62
  // ships `organization_logo` on /api/jobs/silver/<id>/ but NOT on
  // /api/jobs/sponsor-requests/). Failures are silent — the modal still
  // works, the hero just shows the company initial.
  useEffect(() => {
    if (!selectedSponsorRequest?.jobId) {
      setSrJobDetail(null);
      return;
    }
    let cancelled = false;
    setSrJobDetail(null);
    (async () => {
      try {
        const detail = await getJobDetail(selectedSponsorRequest.jobId);
        if (!cancelled) setSrJobDetail(detail);
      } catch {
        // Don't surface a load error in the inline card — the user can
        // still tap "Tap to review this role" which has its own error UI.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [selectedSponsorRequest?.jobId]);

  const closeAllModals = () => {
    setActiveModal(null);
    setInterestedSponsorJob(null);
    setMatchedProfileJob(null);
    setSrJobDetailVisible(false);
    setSrJobDetail(null);
    setSrJobDetailError(null);
    // Reset sponsor-request flow state
    setSrStep(1);
    setSrRelationship(null);
    setSrCanRefer(null);
    setSrDayToDay("");
    setSrTeamCulture("");
    setSrIdealCandidate("");
    setSrInsiderInsights("");
    setSrNewJobId(null);
    setSrMatched(false);
    setMessage("");
  };
  /** After an action: close the sheet it came from, and only that one. */
  const closeIfOpen = (kind: ActiveModal["kind"], id: string) => {
    if (isOpen(kind, id)) closeAllModals();
  };

  // Sponsor completes the full sponsorship + connect flow from the sponsor
  // request modal. Steps:
  //   1 → overview (already rendered in the sheet)
  //   2 → relationship + canRefer
  //   3 → insider insights
  //   4 → success
  // On step 3 submit: call sponsorJob() then likeProfile() using the new
  // JOB_POSTINGS id so the applicant immediately sees the sponsor in
  // "Wants to Connect With You" (or gets a mutual match if prior interest).
  const sponsorRequestedJob = async (request: SponsorRequest) => {
    // A retry after the connect step failed: the role is already theirs.
    const posted = srPostedRef.current.get(request.requestId);
    if (posted) return posted;
    try {
      const res = await sponsorJob(request.jobId, {
        relationship: srRelationship ?? undefined,
        canRefer: srCanRefer ?? undefined,
        insights: {
          dayToDay: srDayToDay,
          teamCulture: srTeamCulture,
          idealCandidate: srIdealCandidate,
          insiderInsights: srInsiderInsights,
        },
      });
      return res.job_id;
    } catch (err) {
      const msg = err instanceof Error ? err.message.toLowerCase() : "";
      if (!msg.includes("already")) throw err;
      // They sponsor this listing already (from My Roles, or another
      // device), so connect on the posting they have.
      const { jobs } = await getMyJobs();
      const own = ownPostingsByListing(jobs || []).get(String(request.jobId));
      if (!own?.IS_ACTIVE) throw err;
      return own.JOB_ID;
    }
  };

  const handleSponsorAndConnect = (request: SponsorRequest) =>
    connectOnce(request.requestId, () => sponsorAndConnect(request));

  const sponsorAndConnect = async (request: SponsorRequest) => {
    if (!srRelationship || srCanRefer === null) return;
    const first = request.applicantName.split(" ")[0];
    try {
      // Step A: sponsor the silver job → get a JOB_POSTINGS id
      const newJobId = await sponsorRequestedJob(request);
      srPostedRef.current.set(request.requestId, newJobId);

      // Step B: like the applicant's profile so they see the sponsor under
      // "Wants to Connect With You" (or get an instant match if they already
      // expressed interest in the role).
      const liked = await likeProfile(request.applicantUserId, newJobId);

      // Step C: drop the row from the local list. The server keeps the
      // request open, so it's also remembered here (sponsorRequestsQuery).
      await markSponsorRequestAccepted(request.requestId);
      patchSponsorRequests((prev) =>
        prev.filter((r) => r.requestId !== request.requestId),
      );
      if (liked.matched) refreshAfterMatch();
      else refreshMatchSections();

      // Advance to the success screen, unless they've closed this request
      // or are looking at someone else's by now.
      if (isOpen("sponsorRequest", request.requestId)) {
        setSrNewJobId(newJobId);
        setSrMatched(!!liked.matched);
        setSrStep(4);
      } else {
        showToast(
          liked.matched
            ? `It's a match with ${first}!`
            : `You're sponsoring ${request.jobTitle || "this role"}. ${first} will be notified.`,
          "success",
        );
      }
    } catch (err) {
      const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
      console.warn("[MatchesView] Sponsor-and-connect failed:", err);
      const reason = msg.includes("ats listings")
          ? "This role isn't open anymore, so it can't be sponsored."
          : msg.includes("already")
            ? "You closed your listing for this role, so we couldn't connect you."
            : "Something went wrong. Please try again.";
      showToast(
        isOpen("sponsorRequest", request.requestId)
          ? reason
          : `${first}'s request${request.jobTitle ? ` for ${request.jobTitle}` : ""}: ${reason}`,
        "error",
      );
    }
  };

  // Sponsor connects with an applicant who already liked their job → creates
  // a mutual match. Removes applicant from the interested list and bumps the
  // matches section so they appear under "Interested Applicants".
  const handleLikeBackApplicant = (applicant: InterestedApplicant) =>
    connectOnce(interestKey(applicant), () => likeBackApplicant(applicant));

  const likeBackApplicant = async (applicant: InterestedApplicant) => {
    try {
      const res = await likeProfile(applicant.applicantUserId, applicant.jobId);
      trackApplicantLikedBack({
        applicantUserId: applicant.applicantUserId,
        jobId: applicant.jobId,
      });
      if (res.matched) {
        patchInterestedApplicants((prev) =>
          prev.filter((a) => interestKey(a) !== interestKey(applicant)),
        );
        refreshAfterMatch();
      }
      closeIfOpen("interestedApplicant", interestKey(applicant));
      showToast(
        res.matched
          ? `It's a match with ${applicant.name.split(" ")[0]}!`
          : res.message ||
              `Sent. ${applicant.name.split(" ")[0]} will be notified.`,
        res.matched ? "success" : "info",
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn("[MatchesView] Failed to like back applicant:", err);
      // Surface the actual reason instead of a generic retry message. The
      // backend's like_applicant_profile rejects with 404 "not owned" when the
      // job isn't owned by this sponsor (e.g. on a stale list whose job was
      // since deactivated/unsponsored), and 401 when the session has lapsed.
      // A generic toast made these indistinguishable in TestFlight where there
      // are no dev logs to read.
      const lower = msg.toLowerCase();
      const looksLikeNotOwned =
        lower.includes("404") ||
        lower.includes("403") ||
        lower.includes("not owned") ||
        lower.includes("not found");
      const looksLikeSession =
        lower.includes("session") ||
        lower.includes("401") ||
        lower.includes("log in");
      showToast(
        looksLikeSession
          ? "Your session expired. Sign out and back in, then try again."
          : looksLikeNotOwned
            ? "That job is no longer active on your side. Pull to refresh and try again."
            : `Couldn't connect right now: ${msg}`,
        "error",
      );
    }
  };

  // Applicant accepts a sponsor's one-sided interest → creates a mutual match.
  // Backend resolves which of the sponsor's active jobs to match on and
  // returns a context-aware `message` (includes the job title on success,
  // or e.g. "This sponsor doesn't have any active jobs right now" on failure
  // to find a match target). Surface that message verbatim.
  const handleLikeBackSponsor = (sponsor: InterestedSponsor) =>
    connectOnce(sponsor.likeId, () => acceptSponsor(sponsor));

  const acceptSponsor = async (sponsor: InterestedSponsor) => {
    try {
      const res = await likeBackSponsor(sponsor.likeId);
      trackSponsorLikedBack({ likeId: sponsor.likeId });
      // iOS shows one sheet at a time, so the celebration can't go over
      // something else they've opened since (or a screen they've left).
      const canCelebrate =
        isOpen("interestedSponsor", sponsor.likeId) || !coveredRef.current;
      closeIfOpen("interestedSponsor", sponsor.likeId);
      if (res.matched) {
        // Pull them out of "Interested in You" and re-fetch matches so they
        // appear under "Matched Opportunities".
        patchInterestedSponsors((prev) =>
          prev.filter((s) => s.likeId !== sponsor.likeId),
        );
        refreshAfterMatch();
        // The app's core moment gets its celebration here too — this used
        // to be the one match path that only showed a toast.
        const jobId = res.job_id ?? sponsor.jobId;
        if (canCelebrate) {
          setCelebratedMatch({
            name: sponsor.name,
            image: sponsor.image,
            role: sponsor.role,
            jobTitle: sponsor.jobTitle || undefined,
            jobId,
            userId: sponsor.userId,
          });
        } else {
          showToast(`It's a match with ${sponsor.firstName}!`, "success", {
            label: "Say hi",
            onPress: () => onNavigateToMessages?.(jobId ?? "", sponsor.userId),
          });
        }
      } else {
        showToast(res.message, "info");
      }
    } catch (err) {
      console.warn("[MatchesView] Failed to like back sponsor:", err);
      showToast("Couldn't do that right now. Please try again.", "error");
    }
  };

  // A waitlisted role a sponsor has picked up: show interest in their
  // posting right here. Today's deck is fixed for the day and usually
  // doesn't have it, so sending people there to find it didn't work.
  const handleConnectWaitlisted = (job: WaitlistedJob) =>
    connectOnce(job.waitlist_id, () => connectWaitlisted(job));

  const connectWaitlisted = async (job: WaitlistedJob) => {
    const jobId = job.sponsored_job_id;
    if (!jobId) return;
    const settle = () => {
      patchWaitlistedJobs((prev) =>
        prev.filter((j) => j.waitlist_id !== job.waitlist_id),
      );
      closeIfOpen("waitlistedJob", job.waitlist_id);
    };
    try {
      const res = await likeJob(jobId);
      trackJobLiked({ jobId, isSponsored: true, matched: !!res.matched });
      // Keeps the role out of future decks, same as a like from the deck.
      recordJobFeedAction(jobId, "liked").catch(() => {});
      settle();
      if (res.matched) {
        trackMatchCreated({ jobId, origin: "applicant_swipe" });
        refreshAfterMatch();
        showToast("You're matched. Say hello to start the chat.", "success", {
          label: "Say hi",
          onPress: () => onNavigateToMessages?.(jobId),
        });
      } else {
        refreshMatchSections();
        showToast("Interest sent. You'll hear if the sponsor connects.", "success");
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const lower = msg.toLowerCase();
      console.warn("[MatchesView] Failed to connect on waitlisted job:", err);
      if (lower.includes("already liked")) {
        settle();
        refreshAfterMatch();
        showToast("You've already sent your interest for this role.", "info");
      } else if (lower.includes("not found") || lower.includes("inactive")) {
        settle();
        refreshMatchSections();
        showToast("That role isn't open anymore.", "info");
      } else if (lower.includes("own employer")) {
        showToast("This role is at your own company, so you can't connect on it.", "error");
      } else {
        showToast("Couldn't connect right now. Please try again.", "error");
      }
    }
  };

  const commitWithdrawReferral = async (referralId: string) => {
    setWithdrawingReferralId(referralId);
    try {
      await withdrawReferral(referralId);
      trackReferralWithdrawn({ referralId });
      // Until now every refetch has shown it withdrawn on our word (see
      // pendingWithdrawals); from here the server says so itself. The
      // invalidate also replaces any refetch the server answered earlier.
      patchReferrals((prev) =>
        prev.map((r) =>
          r.referralId === referralId ? { ...r, status: "WITHDRAWN" } : r,
        ),
      );
      pendingWithdrawals.delete(referralId);
      queryClient.invalidateQueries({
        queryKey: matchesScreenKeys.referrals(userType),
      });
    } catch (err) {
      console.warn("[MatchesView] Failed to withdraw referral:", err);
      pendingWithdrawals.delete(referralId);
      // Revert the optimistic update on error
      patchReferrals((prev) =>
        prev.map((r) =>
          r.referralId === referralId ? { ...r, status: "REFERRED" } : r,
        ),
      );
      showToast(
        "Something went wrong. Your referral is still active.",
        "error",
      );
    } finally {
      // Same reasoning as the toast/pending-pointer guard just below: with
      // per-referral timers, multiple withdrawals can now be in flight at
      // once, so this must only clear the SPINNER/disabled-state marker for
      // THIS referral — an unconditional clear let whichever commit
      // finished first wipe another, still-in-flight referral's marker,
      // silently dropping its spinner and re-enabling its confirm modal
      // mid-request. Functional-update form, not a closure read of
      // withdrawingReferralId — commitWithdrawReferral is a plain
      // per-render function, so a direct read here could itself be stale
      // by the time this (possibly much later) finally block runs.
      setWithdrawingReferralId((current) =>
        current === referralId ? null : current,
      );
      // Only clear the visible toast/pending-pointer if it's still
      // pointing at THIS referral — a newer withdrawal may have already
      // taken its place as the visible toast, and this (possibly much
      // later, per-referral) commit finishing must not yank that away.
      if (pendingWithdrawReferralIdRef.current === referralId) {
        setPendingWithdraw(null);
        setUndoToastVisible(false);
      }
    }
  };

  const handleConfirmWithdrawWithUndo = (referral: Referral) => {
    const referralId = referral.referralId;
    const applicantName =
      [referral.applicantFirstName, referral.applicantLastName]
        .filter(Boolean)
        .join(" ") || "Applicant";

    // Close the confirmation modal immediately
    setConfirmingWithdrawReferral(null);

    // Optimistically mark as withdrawn in local state, and in every refetch
    // until the server has it.
    pendingWithdrawals.add(referralId);
    patchReferrals((prev) =>
      prev.map((r) =>
        r.referralId === referralId ? { ...r, status: "WITHDRAWN" } : r,
      ),
    );

    // The visible toast always reflects the most recently withdrawn
    // referral — only one shows at a time — but every referral's own
    // commit timer below is tracked independently by id (see
    // withdrawTimeoutsRef's comment), so withdrawing a second referral
    // while an earlier one's undo window is still open no longer cancels
    // the earlier one's real commit.
    setPendingWithdraw(referralId, applicantName);
    setUndoToastVisible(true);

    // If THIS SAME referral already had a pending timer (withdraw → undo
    // → withdraw again, fast), replace only that one — never anyone else's.
    const existingTimeout = withdrawTimeoutsRef.current.get(referralId);
    if (existingTimeout) clearTimeout(existingTimeout);

    withdrawTimeoutsRef.current.set(
      referralId,
      setTimeout(() => {
        withdrawTimeoutsRef.current.delete(referralId);
        // Same "still the current one" guard as commitWithdrawReferral's
        // finally block — don't hide a newer toast that's since replaced
        // this one.
        if (pendingWithdrawReferralIdRef.current === referralId) {
          setUndoToastVisible(false);
        }
        commitWithdrawReferral(referralId);
      }, 6000),
    );
  };

  // Only ever undoes the MOST RECENT withdrawal — pendingWithdrawReferralIdRef
  // holds exactly one id, matching the one visible toast. Withdrawing B while
  // A's window is still open replaces the ref (and the toast) with B; A's own
  // timer is untouched and commits for real on schedule per the Map above,
  // with no further UI affordance to catch it. This is a deliberate,
  // accepted tradeoff (each withdrawal really is independently correct
  // server-side now, which is the fix this branch is actually about) rather
  // than a bug to close here — a stacked-toast/per-row undo UI would be a
  // real feature addition, not a fix, and is left for a future pass.
  const handleUndoWithdraw = () => {
    const referralId = pendingWithdrawReferralIdRef.current;
    if (referralId) {
      const timeoutId = withdrawTimeoutsRef.current.get(referralId);
      // No timer: tapped as the toast was leaving, and it's already sent.
      if (!timeoutId) return;
      clearTimeout(timeoutId);
      withdrawTimeoutsRef.current.delete(referralId);
      pendingWithdrawals.delete(referralId);
      // Revert optimistic update
      patchReferrals((prev) =>
        prev.map((r) =>
          r.referralId === referralId ? { ...r, status: "REFERRED" } : r,
        ),
      );
    }
    setPendingWithdraw(null);
    setUndoToastVisible(false);
  };

  // ── Referrals tab (variant "referrals") ─────────────────────────────────
  const isReferralsTab = variant === "referrals" && !!referralsList;
  const listConversations = referralsList?.conversations;
  const referralRows = useMemo(
    () =>
      isReferralsTab && listConversations
        ? buildReferralRows({
            role: userType,
            conversations: listConversations,
            matches,
            referrals,
            interestedSponsors,
            waitlistedJobs,
            likedJobs,
            interestedApplicants,
            sponsorRequests,
            now: Date.now(),
          })
        : [],
    [
      isReferralsTab,
      userType,
      listConversations,
      matches,
      referrals,
      interestedSponsors,
      waitlistedJobs,
      likedJobs,
      interestedApplicants,
      sponsorRequests,
    ],
  );

  const openReferralRow = (row: ReferralRow) => {
    const src = row.source;
    switch (src.kind) {
      case "thread":
        referralsList?.onOpenConversation(src.conversationId);
        return;
      case "match":
        trackMatchMessageTapped({ jobId: src.match.jobId });
        onNavigateToMessages?.(
          src.match.jobId ?? "",
          userType === "applicant"
            ? src.match.sponsorUserId
            : src.match.applicantUserId,
        );
        return;
      case "referral":
        setActiveModal({ kind: "referral", referral: src.referral });
        return;
      case "interestedSponsor":
        openInterestedSponsor(src.sponsor);
        return;
      case "interestedApplicant":
        setActiveModal({ kind: "interestedApplicant", applicant: src.applicant });
        return;
      case "sponsorRequest":
        setActiveModal({ kind: "sponsorRequest", request: src.request });
        return;
      case "nowSponsored":
      case "waitlisted":
        setActiveModal({ kind: "waitlistedJob", job: src.job });
        return;
      case "liked":
        openJob(src.job);
        return;
    }
  };

  // ── Up next card (referrals/UpNextCard) ─────────────────────────────
  // Every action finishes the job it names: Connect connects, Say hi opens
  // the thread with the opener typed, Refer opens it with the referral flow
  // up, a status chip saves the status. Nothing here opens a screen just to
  // start the job over.
  const [upNextBusyKey, setUpNextBusyKey] = useState<string | null>(null);
  const [howItWorksOpen, setHowItWorksOpen] = useState(false);
  // Something is over the page (or the page is gone), read by late replies.
  const coveredRef = useRef(true);
  const covered = anyDetailOpen || !!expandedGroup || howItWorksOpen;
  useEffect(() => {
    coveredRef.current = covered;
    return () => {
      coveredRef.current = true;
    };
  }, [covered]);
  const myJobs = useJobsStore((s) => s.myJobs);

  const upNextExtras = (row: ReferralRow) => {
    if (row.source.kind !== "interestedApplicant") return undefined;
    const jobId = row.source.applicant.jobId;
    const job = myJobs.find((j) => j.id === jobId);
    return { roleSkills: job?.skills ?? [] };
  };

  /** The match behind a thread/match row, for the profile sheet. */
  const matchFor = (row: ReferralRow): Match | undefined => {
    const src = row.source;
    if (src.kind === "match") return src.match;
    if (src.kind !== "thread") return undefined;
    return matches.find(
      (m) =>
        (m.jobId || "") === src.jobId &&
        (userType === "applicant" ? m.sponsorUserId : m.applicantUserId) ===
          src.otherUserId,
    );
  };

  const onUpNextAction = async (row: ReferralRow, action: UpNextAction) => {
    const src = row.source;
    switch (action) {
      case "connect":
        setUpNextBusyKey(row.key);
        let mine: boolean | undefined = true;
        try {
          if (src.kind === "interestedSponsor") {
            mine = await handleLikeBackSponsor(src.sponsor);
          } else if (src.kind === "interestedApplicant") {
            mine = await handleLikeBackApplicant(src.applicant);
          } else if (src.kind === "nowSponsored") {
            mine = await handleConnectWaitlisted(src.job);
          }
        } finally {
          // A second fast tap ends at once; the first one is still going.
          if (mine) setUpNextBusyKey((k) => (k === row.key ? null : k));
        }
        return;
      case "sayHi":
        if (src.kind === "thread") {
          setThreadIntent(src.conversationId, {
            draft: suggestedOpener(
              row.firstName,
              { jobContext: { jobTitle: row.jobTitle, company: row.jobCompany } },
              userType,
            ),
          });
        }
        openReferralRow(row);
        return;
      case "refer":
        if (src.kind === "thread") {
          setThreadIntent(src.conversationId, { openReferral: true });
        }
        openReferralRow(row);
        return;
      case "moreOptions":
        referralsList?.onUpdateStatus(row.checkInReferralId);
        return;
      case "profile": {
        const match = matchFor(row);
        if (match) {
          openProfile(match, "view");
          return;
        }
        openReferralRow(row);
        return;
      }
      case "review":
      case "reply":
      default:
        openReferralRow(row);
    }
  };

  const onQuickCheckIn = async (row: ReferralRow, chip: CheckInChip) => {
    const referralId = row.checkInReferralId;
    if (!referralId) {
      referralsList?.onUpdateStatus();
      return;
    }
    try {
      await submitQuickCheckIn(referralId, chip.stage, userType);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "";
      showToast(msg || "Couldn't save that. Try again.", "error");
      throw err;
    }
    const at = new Date().toISOString();
    patchReferrals((prev) =>
      prev.map((r) =>
        r.referralId === referralId
          ? { ...r, checkInStage: chip.stage, lastLocalCheckInAt: at }
          : r,
      ),
    );
    queryClient.invalidateQueries({ queryKey: matchesScreenKeys.root });
    if (userType === "applicant" && chip.stage === "Hired") {
      // The same moment the full check-in sheet gives them.
      const referral = referrals.find((r) => r.referralId === referralId);
      useBrandMoments.getState().showHired({
        role: referral?.jobTitle ?? (row.jobTitle || null),
        company: referral?.jobCompany ?? (row.jobCompany || null),
        sponsorFirstName: referral?.sponsorFirstName ?? (row.firstName || null),
      });
      return;
    }
    showToast(`Updated. ${row.firstName || "They"} will see it.`, "success");
  };

  const openReferralDetails = (row: ReferralRow) => {
    const src = row.source;
    const referral =
      src.kind === "referral"
        ? src.referral
        : src.kind === "thread" || src.kind === "match"
          ? src.referral
          : undefined;
    if (referral) setActiveModal({ kind: "referral", referral });
  };

  // Cold load waits for EVERY list the rows are built from, not just the
  // first three. It used to release as soon as conversations, matches and
  // referrals were in, while the tab-bar badge had already warmed some of
  // the rest, so the first visit painted a half-built list and then
  // re-sorted it (Up next swapped, "Waiting to hear back" filled in) as
  // each straggler landed. Revisits were clean only because everything
  // was cached. Role-gated queries are disabled, and a disabled query's
  // `isLoading` is false, so the other role's lists never hold this up.
  // These are first-load flags only: background refetches keep the
  // cached rows on screen.
  const referralsLoading_ =
    isReferralsTab &&
    (referralsList!.conversationsLoading ||
      matchesLoading ||
      referralsLoading ||
      likedJobsLoading ||
      interestedSponsorsLoading ||
      waitlistedJobsLoading ||
      interestedApplicantsLoading ||
      sponsorRequestsLoading);
  const referralsPartialError =
    isReferralsTab &&
    !!(
      referralsList!.conversationsError ||
      matchesError ||
      referralsError ||
      interestedSponsorsError ||
      interestedApplicantsError ||
      interestedApplicants.some((a) => a.listIncomplete) ||
      sponsorRequestsError ||
      waitlistedJobsError ||
      likedJobsError
    );

  return (
    <View style={styles.container}>
      <ScrollView
        ref={scrollRef}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
        onScroll={doorRefresh.onScroll}
        scrollEventThrottle={16}
        refreshControl={
          <DoorRefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            tintColor={Colors.ink}
          />
        }
      >
        {/* Caps the column at Layout.contentMaxWidth — without this every
            row/section here ran the full iPad width (690-980pt wide
            OpportunityRows, title far from its trailing CTA/chevron). */}
        <ScreenContainer variant="content">
        <Animated.View
          entering={animateHeader ? FadeInDown.duration(350) : undefined}
        >
          {/* Renamed from "Opportunities" to match the "Matches" bottom-nav
              label — the screen and the tab that opens it should say the
              same thing. */}
          {isReferralsTab ? (
            <PageHeader
              lead="Your"
              em="referrals."
              subtitle={
                userType === "applicant"
                  ? "People helping you get in, and where each one stands."
                  : "People you could vouch for, and where each one stands."
              }
              action={
                <HeaderPill
                  icon={<Info size={14} color={Colors.ink} strokeWidth={2.25} />}
                  label="How it works"
                  onPress={() => setHowItWorksOpen(true)}
                />
              }
            />
          ) : (
            <PageHeader
              lead="Your"
              em="matches."
              subtitle={
                userType === "applicant"
                  ? "Your active opportunities & sponsors"
                  : "Talent you are sponsoring"
              }
            />
          )}
        </Animated.View>

        {/* Stale-referral nudge — see the staleReferrals memo above for
            exactly what counts. Only rendered when there's something to
            act on, and only when the parent actually wired up a way to
            open the check-in modal. */}
        {!isReferralsTab && staleReferrals.length > 0 && onOpenCheckIn && (
          <TouchableOpacity
            accessibilityRole="button"
            style={styles.staleReferralBanner}
            onPress={onOpenCheckIn}
            activeOpacity={0.85}
          >
            <View style={styles.staleReferralIconCircle}>
              <Clock size={18} color={Colors.ink} strokeWidth={2} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.staleReferralTitle}>
                {staleReferrals.length === 1
                  ? "A referral needs a status update"
                  : `${staleReferrals.length} referrals need a status update`}
              </Text>
              <Text style={styles.staleReferralSubtitle}>
                No update in over a week. Check in now
              </Text>
            </View>
            <ChevronRight size={18} color={Colors.muted} />
          </TouchableOpacity>
        )}

        {isReferralsTab ? (
          <ReferralsSections
            role={userType}
            rows={referralRows}
            loading={referralsLoading_}
            partialError={referralsPartialError}
            selectedConversationId={referralsList!.selectedConversationId}
            onPressRow={openReferralRow}
            onOpenDetails={openReferralDetails}
            onUpNextAction={onUpNextAction}
            onQuickCheckIn={onQuickCheckIn}
            upNextExtras={upNextExtras}
            busyKey={upNextBusyKey}
            hasMore={referralsList!.hasMore}
            loadingMore={referralsList!.loadingMore}
            onLoadMore={referralsList!.onLoadMore}
            onEmptyAction={referralsList!.onEmptyAction}
            onScrollToTop={() => scrollRef.current?.scrollTo({ y: 0, animated: true })}
          />
        ) : userType === "sponsor" ? (
          <SponsorMatchesSections
            matches={matches}
            matchesLoading={matchesLoading}
            matchesError={matchesError}
            sponsorRequests={sponsorRequests}
            sponsorRequestsLoading={sponsorRequestsLoading}
            sponsorRequestsError={sponsorRequestsError}
            interestedApplicants={interestedApplicants}
            interestedApplicantsLoading={interestedApplicantsLoading}
            interestedApplicantsError={interestedApplicantsError}
            referrals={referrals}
            referralsLoading={referralsLoading}
            referralsError={referralsError}
            withdrawingReferralId={withdrawingReferralId}
            expandedGroup={expandedGroup}
            onSetExpandedGroup={setExpandedGroup}
            onSelectSponsorRequest={viaList((request) =>
              setActiveModal({ kind: "sponsorRequest", request }),
            )}
            onSelectInterestedApplicant={viaList((applicant) =>
              setActiveModal({ kind: "interestedApplicant", applicant }),
            )}
            onOpenProfile={viaList(openProfile)}
            onConfirmWithdrawReferral={viaList(setConfirmingWithdrawReferral)}
            onSelectReferral={viaList((referral) =>
              setActiveModal({ kind: "referral", referral }),
            )}
            matchRowCallbacks={matchRowCallbacks}
          />
        ) : (
          <ApplicantMatchesSections
            matches={matches}
            matchesLoading={matchesLoading}
            matchesError={matchesError}
            interestedSponsors={interestedSponsors}
            interestedSponsorsLoading={interestedSponsorsLoading}
            interestedSponsorsError={interestedSponsorsError}
            waitlistedJobs={waitlistedJobs}
            waitlistedJobsLoading={waitlistedJobsLoading}
            waitlistedJobsError={waitlistedJobsError}
            likedJobs={likedJobs}
            likedJobsLoading={likedJobsLoading}
            likedJobsError={likedJobsError}
            referrals={referrals}
            referralsLoading={referralsLoading}
            referralsError={referralsError}
            expandedGroup={expandedGroup}
            onSetExpandedGroup={setExpandedGroup}
            onSelectInterestedSponsor={viaList(openInterestedSponsor)}
            onSelectWaitlistedJob={viaList((job) =>
              setActiveModal({ kind: "waitlistedJob", job }),
            )}
            onSelectJob={viaList(openJob)}
            onSelectReferral={viaList((referral) =>
              setActiveModal({ kind: "referral", referral }),
            )}
            matchRowCallbacks={matchRowCallbacks}
          />
        )}
        </ScreenContainer>
      </ScrollView>
      <DoorRefreshIndicator state={doorRefresh} />

      {isReferralsTab && (
        <HowItWorksSheet
          visible={howItWorksOpen}
          role={userType}
          onClose={() => setHowItWorksOpen(false)}
        />
      )}

      {/* Matched-profile detail sheet — applicants see sponsor capabilities,
          sponsors see applicant bio/skills/insights. Powered by the shared
          ProfileDetailSheet, which owns its own public-profile fetch and
          renders the standardized layout. */}
      {selectedProfile && (
        <ProfileDetailSheet
          // Hidden (not unmounted) while the job detail is open: iOS can't
          // present two sibling RN Modals at once, so the sheet hands its
          // presentation slot to the job modal and takes it back on close.
          visible={!!selectedProfile && !matchedProfileJob}
          onDismiss={closeAllModals}
          userId={String(
            userType === "sponsor"
              ? selectedProfile.applicantUserId || ""
              : selectedProfile.sponsorUserId || "",
          )}
          variant={userType === "sponsor" ? "applicant" : "sponsor"}
          initial={{
            name: selectedProfile.name,
            image: selectedProfile.image,
            role: selectedProfile.role,
            company: selectedProfile.company,
          }}
          badge={{ label: "Matched" }}
          roleContext={
            selectedProfile.appliedRole
              ? {
                  label: "ROLE",
                  title: selectedProfile.appliedRole,
                  company: selectedProfile.company,
                  logoUrl: selectedProfile.companyLogoUrl,
                  // Go deeper on the role — the same enriched job sheet
                  // the In Progress section opens.
                  onPress: () => openMatchedProfileJob(selectedProfile),
                }
              : undefined
          }
          primaryCta={{
            label: `Message ${selectedProfile.name?.split(" ")[0] ?? (userType === "sponsor" ? "Applicant" : "Sponsor")}`,
            icon: <MessageCircle color={Colors.paper} size={18} strokeWidth={2.5} />,
            onPress: () => {
              trackMatchMessageTapped({ jobId: selectedProfile.jobId });
              closeAllModals();
              onNavigateToMessages?.(
                selectedProfile.jobId ?? "",
                selectedProfile.applicantUserId ||
                  selectedProfile.sponsorUserId,
              );
            },
          }}
        />
      )}

      {/* Job detail layered over the matched-profile sheet — the profile's
          role ticket tapped. Matched, so the default footer applies:
          'Matched with X · Message'. Closing returns to the profile. */}
      {selectedProfile && (
        <Modal
        visible={!!matchedProfileJob}
        transparent
        animationType="none"
        onRequestClose={() => setMatchedProfileJob(null)}
      >
          <JobDetailModal
            instant
            job={matchedProfileJob}
            enriching={enrichingMatchedProfileJob === matchedProfileJob?.id}
            // The person to message is the profile being viewed — for a
            // sponsor the insider on the sheet is themself, so without
            // this the footer would read "Matched with {their own name}".
            messageName={selectedProfile.name?.split(" ")[0]}
            onClose={() => setMatchedProfileJob(null)}
            onNavigateToMessages={(jid) => {
              trackMatchMessageTapped({ jobId: jid });
              closeAllModals();
              onNavigateToMessages?.(
                jid,
                selectedProfile.applicantUserId ||
                  selectedProfile.sponsorUserId,
              );
            }}
          />
        </Modal>
      )}

      {/* Interested applicant detail sheet — sponsor tapped on an applicant
          who liked their job but hasn't been connected with yet. Connect CTA
          calls likeProfile to create a match. */}
      {selectedInterestedApplicant && (
        <ProfileDetailSheet
          visible={!!selectedInterestedApplicant}
          onDismiss={() => setActiveModal(null)}
          userId={selectedInterestedApplicant.applicantUserId}
          variant="applicant"
          initial={{
            name: selectedInterestedApplicant.name,
            image: selectedInterestedApplicant.image,
            role: selectedInterestedApplicant.roleType,
          }}
          badge={{ label: "Interested", tone: "active" }}
          roleContext={
            selectedInterestedApplicant.jobTitle
              ? {
                  label: "INTERESTED IN",
                  title: selectedInterestedApplicant.jobTitle,
                  company: selectedInterestedApplicant.jobCompany,
                }
              : undefined
          }
          primaryCta={{
            label:
              connecting.has(interestKey(selectedInterestedApplicant))
                ? "Connecting…"
                : `Connect with ${selectedInterestedApplicant.name.split(" ")[0]}`,
            icon: <Handshake color={Colors.paper} size={18} strokeWidth={2.5} />,
            loading: connecting.has(interestKey(selectedInterestedApplicant)),
            onPress: () => handleLikeBackApplicant(selectedInterestedApplicant),
          }}
        />
      )}

      {/* Role picker — shown when a grouped match card (same person, multiple
          roles) is tapped. Extracted to components/matches/RolePickerModal.tsx. */}
      <Modal
        visible={!!roleGroup}
        transparent
        animationType="none"
        onRequestClose={() => setActiveModal(null)}
      >
        <RolePickerModal
          roleGroup={roleGroup}
          onClose={() => setActiveModal(null)}
          onSelectRole={(m) => {
            setActiveModal(null);
            openProfile(m, "view");
          }}
          onMessageRole={(m) => {
            if (!roleGroup) return;
            trackMatchMessageTapped({ jobId: m.jobId });
            const getMessageUserId = roleGroup.getMessageUserId;
            setActiveModal(null);
            onNavigateToMessages?.(m.jobId ?? "", getMessageUserId(m));
          }}
        />
      </Modal>

      <Modal
        visible={!!selectedJob}
        transparent
        animationType="none"
        onRequestClose={closeAllModals}
      >
        <JobDetailModal
          job={selectedJob}
          enriching={enrichingSelectedJob === selectedJob?.id}
          onClose={closeAllModals}
          onNavigateToMessages={onNavigateToMessages}
        />
      </Modal>

      {/* Referral detail sheet — role-specific. Applicants see who
          referred them (sponsor host card, note, role); sponsors see the
          permanent referral PACKET for the applicant they referred (the
          ATS-portal details from the flow's receipt, revisitable any time),
          with Message + withdraw carried in the action bar. */}
      <Modal
        visible={!!selectedReferral}
        transparent
        animationType="none"
        onRequestClose={closeAllModals}
      >
        {userType === "sponsor" ? (
          <SponsorReferralDetailModal
            referral={selectedReferral}
            onClose={closeAllModals}
            onMessage={(jobId, userId) => {
              closeAllModals();
              onNavigateToMessages?.(jobId, userId);
            }}
            onWithdraw={(r) => {
              // The detail sheet closes itself first; presenting the
              // confirm on the next tick avoids the iOS sibling-Modal
              // handoff race (one hiding while the other shows).
              setTimeout(() => setConfirmingWithdrawReferral(r), 350);
            }}
          />
        ) : (
          <ReferralDetailModal
            referral={selectedReferral}
            onClose={closeAllModals}
            onNavigateToMessages={onNavigateToMessages}
          />
        )}
      </Modal>

      {/* Interested-sponsor detail sheet — applicant tapped a sponsor who
          wants to connect but isn't matched yet. Uses the shared
          ProfileDetailSheet so it matches every other profile modal on this
          screen; the Connect CTA likes them back to create the match. */}
      {selectedInterestedSponsor && (
        <ProfileDetailSheet
          // Hidden (not unmounted) while the job detail is open: iOS can't
          // present two sibling RN Modals at once, so the sheet hands its
          // presentation slot to the job modal and takes it back on close.
          visible={!!selectedInterestedSponsor && !interestedSponsorJob}
          onDismiss={closeAllModals}
          userId={selectedInterestedSponsor.userId}
          variant="sponsor"
          initial={{
            name: selectedInterestedSponsor.name,
            image: selectedInterestedSponsor.image,
            role: selectedInterestedSponsor.role,
            company: selectedInterestedSponsor.company,
          }}
          badge={{
            label: selectedInterestedSponsor.likedAt
              ? `Wants to connect · ${getRelativeTime(selectedInterestedSponsor.likedAt)}`
              : "Wants to connect with you",
            tone: "active",
          }}
          roleContext={
            selectedInterestedSponsor.jobTitle ||
            selectedInterestedSponsor.jobCompany
              ? {
                  label: "WANTS YOU FOR",
                  title:
                    selectedInterestedSponsor.jobTitle ||
                    "A role at their company",
                  company: selectedInterestedSponsor.jobCompany,
                  // Go deeper on the role before deciding — opens the same
                  // job detail modal the In Progress section uses (opens
                  // instantly with basics, enriches with the full posting
                  // in the background).
                  onPress: () =>
                    openInterestedSponsorJob(selectedInterestedSponsor),
                }
              : undefined
          }
          primaryCta={{
            label:
              connecting.has(selectedInterestedSponsor.likeId)
                ? "Connecting…"
                : `Connect with ${selectedInterestedSponsor.firstName}`,
            icon: <Handshake color={Colors.paper} size={18} strokeWidth={2.5} />,
            loading: connecting.has(selectedInterestedSponsor.likeId),
            onPress: () => handleLikeBackSponsor(selectedInterestedSponsor),
          }}
        />
      )}

      {/* Job detail layered over the interested-sponsor sheet — the "WANTS
          YOU FOR" block tapped. Same modal as In Progress jobs, enriched
          from the deck cache when possible; closing it returns to the
          profile sheet. The CTA carries the Connect action through so the
          decision can be made right where the information is. */}
      {selectedInterestedSponsor && (
        <Modal
          visible={!!interestedSponsorJob}
          transparent
          animationType="none"
          onRequestClose={() => setInterestedSponsorJob(null)}
        >
          <JobDetailModal
            instant
            job={interestedSponsorJob}
            enriching={enrichingSponsorJob === interestedSponsorJob?.id}
            onClose={() => setInterestedSponsorJob(null)}
            cta={{
              label:
                connecting.has(selectedInterestedSponsor.likeId)
                  ? "Connecting…"
                  : `Connect with ${selectedInterestedSponsor.firstName}`,
              icon: <Handshake color={Colors.paper} size={18} strokeWidth={2.5} />,
              loading:
                connecting.has(selectedInterestedSponsor.likeId),
              onPress: () => handleLikeBackSponsor(selectedInterestedSponsor),
            }}
          />
        </Modal>
      )}

      {/* Waitlisted Job Detail Modal */}
      <Modal
        visible={!!selectedWaitlistedJob}
        transparent
        animationType="none"
        onRequestClose={closeAllModals}
      >
        <WaitlistedJobModal
          job={selectedWaitlistedJob}
          onClose={closeAllModals}
          isConnecting={
            !!selectedWaitlistedJob &&
            connecting.has(selectedWaitlistedJob.waitlist_id)
          }
          onConnect={handleConnectWaitlisted}
        />
      </Modal>

      {/* Sponsor-Request Modal — sponsor's view of an incoming request from
          an applicant. Mirrors the styling of the Interested-Sponsor modal
          (header tag → hero → context card → primary CTA) so the two
          incoming-interest flows feel symmetrical across roles. */}
      <Modal
        // Hidden while the role detail is open: iOS can't present two
        // sibling Modals, so tapping the role did nothing.
        visible={!!selectedSponsorRequest && !srJobDetailVisible}
        transparent
        animationType="none"
          onRequestClose={closeAllModals}
      >
        <SponsorRequestModal
          request={selectedSponsorRequest}
          jobDetailPreview={srJobDetail}
          flow={{
            step: srStep,
            relationship: srRelationship,
            canRefer: srCanRefer,
            dayToDay: srDayToDay,
            teamCulture: srTeamCulture,
            idealCandidate: srIdealCandidate,
            insiderInsights: srInsiderInsights,
            sponsoring:
              !!selectedSponsorRequest &&
              connecting.has(selectedSponsorRequest.requestId),
            newJobId: srNewJobId,
            matched: srMatched,
          }}
          onClose={closeAllModals}
          onOpenJobDetail={openSrJobDetail}
          onSetStep={setSrStep}
          onSetRelationship={setSrRelationship}
          onSetCanRefer={setSrCanRefer}
          onSetDayToDay={setSrDayToDay}
          onSetTeamCulture={setSrTeamCulture}
          onSetIdealCandidate={setSrIdealCandidate}
          onSetInsiderInsights={setSrInsiderInsights}
          onSponsorAndConnect={handleSponsorAndConnect}
          onNavigateToMessages={onNavigateToMessages}
        />
      </Modal>

      {/* Sponsor-Request Job Detail Modal — full role data before committing to sponsor */}
      <Modal
        visible={srJobDetailVisible}
        transparent
        animationType="none"
        onRequestClose={() => setSrJobDetailVisible(false)}
      >
        <SrJobDetailModal
          visible={srJobDetailVisible}
          loading={srJobDetailLoading}
          error={srJobDetailError}
          detail={srJobDetail}
          onBack={() => setSrJobDetailVisible(false)}
        />
      </Modal>

      {/* Withdraw Referral Confirmation Modal — extracted to
          components/matches/WithdrawReferralModal.tsx (self-contained: no
          shared animation/lazy-fetch state, same pattern as
          ApplicantCheckInModal/ProfileCompletionModal). */}
      <Modal
        visible={!!confirmingWithdrawReferral}
        transparent
        animationType="none"
          onRequestClose={() => setConfirmingWithdrawReferral(null)}
      >
        <WithdrawReferralModal
          referral={confirmingWithdrawReferral}
          applicantName={
            confirmingWithdrawReferral
              ? [
                  confirmingWithdrawReferral.applicantFirstName,
                  confirmingWithdrawReferral.applicantLastName,
                ]
                  .filter(Boolean)
                  .join(" ") ||
                matches.find(
                  (m) =>
                    m.applicantUserId ===
                    confirmingWithdrawReferral.applicantUserId,
                )?.name ||
                "this applicant"
              : ""
          }
          isProcessing={
            !!confirmingWithdrawReferral &&
            withdrawingReferralId === confirmingWithdrawReferral.referralId
          }
          canUndo
          onCancel={() => setConfirmingWithdrawReferral(null)}
          onConfirm={handleConfirmWithdrawWithUndo}
        />
      </Modal>

      {/* Undo toast — shown after confirming withdrawal, before API commit.
          Two-layer structure (outer full-width positioning wrapper + inner
          capped card) — same pattern as components/ui/AppToast.tsx. A
          single view can't combine absolute left/right insets with a
          maxWidth cap and still center: once both edges are pinned, Yoga
          derives the width from them directly and a maxWidth clamp just
          shrinks the box without re-centering it. The bottom offset stays
          a hardcoded guess (see report) — nothing in this file or the
          shell currently reads the live tab-bar height/safe-area inset. */}
      {undoToastVisible && (
        <View style={styles.undoToastWrapper} pointerEvents="box-none">
          <Animated.View
            entering={FadeInDown.duration(240)}
            exiting={FadeOut.duration(180)}
            style={styles.undoToast}
            pointerEvents="box-none"
          >
            <Text style={styles.undoToastText}>
              Referral withdrawn
              {pendingWithdrawApplicantName
                ? ` for ${pendingWithdrawApplicantName}`
                : ""}
            </Text>
            <TouchableOpacity
              accessibilityRole="button"
              onPress={handleUndoWithdraw}
              style={styles.undoToastBtn}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            >
              <Text style={styles.undoToastBtnText}>Undo</Text>
            </TouchableOpacity>
          </Animated.View>
        </View>
      )}

      <MatchCelebrationModal
        matchedUser={celebratedMatch}
        userType={userType}
        onDismiss={() => setCelebratedMatch(null)}
        onMessage={() => {
          const m = celebratedMatch;
          setCelebratedMatch(null);
          if (m?.jobId) {
            onNavigateToMessages?.(m.jobId, m.userId);
          } else {
            // Legacy likes can arrive without a job to thread on — the
            // match itself is real, so point at where it now lives.
            showToast(
              isReferralsTab
                ? "You're matched. Find them under Referrals."
                : "You're matched. Find them under Matched.",
              "info",
            );
          }
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.paper },
  scrollContent: {
    paddingHorizontal: Spacing.xxl,
    paddingTop: 20,
    paddingBottom: 100,
  },
  // Flat between hairlines, like every other row group on this screen.
  staleReferralBanner: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: Colors.border,
    paddingVertical: 14,
    marginBottom: 30,
  },
  staleReferralIconCircle: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: Colors.paper,
    borderWidth: 1,
    borderColor: Colors.border,
    alignItems: "center",
    justifyContent: "center",
  },
  staleReferralTitle: {
    fontSize: 14,
    fontFamily: Fonts.sansBold,
    color: Colors.ink,
  },
  staleReferralSubtitle: {
    fontFamily: Fonts.sans,
    fontSize: 12,
    color: Colors.muted,
    marginTop: 2,
  },
  // Full-width positioning layer — the bottom offset is still a hardcoded
  // guess at the floating tab bar's footprint (see report); this only
  // fixes the width/centering.
  undoToastWrapper: {
    position: "absolute",
    bottom: 100,
    left: 0,
    right: 0,
    alignItems: "center",
    paddingHorizontal: 20,
  },
  // Width-capped: was left/right:20 with no cap, so a ~700-990pt-wide bar
  // on iPad. `width` (not maxWidth) lets it shrink to the wrapper's
  // gutters on a phone.
  undoToast: {
    width: "100%",
    maxWidth: Layout.toastMaxWidth,
    backgroundColor: Colors.ink,
    borderRadius: 16,
    paddingVertical: 14,
    paddingHorizontal: 20,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    shadowColor: Colors.ink,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 12,
    elevation: 8,
  },
  undoToastText: {
    color: Colors.paper,
    fontSize: 14,
    fontFamily: Fonts.sansSemiBold,
    flex: 1,
    marginRight: 12,
  },
  undoToastBtn: {
    // White on the ink toast: a black button would vanish.
    backgroundColor: Colors.paper,
    borderRadius: 10,
    paddingVertical: 6,
    paddingHorizontal: 14,
  },
  undoToastBtnText: {
    color: Colors.ink,
    fontSize: 13,
    fontFamily: Fonts.sansBold,
    letterSpacing: 0.3,
  },
});
