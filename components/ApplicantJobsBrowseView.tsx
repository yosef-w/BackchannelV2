/**
 * ApplicantJobsBrowseView
 *
 * Read-only job search for applicants, reachable from the Jobs tab
 * (previously sponsor-only). The daily 10-card deck is deliberately scarce
 * — this gives a motivated applicant who wants a specific company or role a
 * way to look beyond it, without touching the deck's connect-a-day economy:
 * there's no "like"/swipe here, only search, view details, and the existing
 * "join waitlist + request a sponsor" actions applicants already have
 * access to from the deck's non-sponsored-job flow.
 *
 * Backend: `GET /api/jobs/browse/` (§R, shipped 2026-07-21) is role-aware —
 * sponsors keep their own-company view unchanged; any other authenticated
 * caller (applicants) gets a cross-company search where `title` matches
 * title, organization, OR skills, plus real `limit`+`offset` pagination
 * and `IS_SPONSORED` per row for action branching. A hard failure (network
 * / non-2xx) falls back to clearly-labeled SAMPLE listings so the screen
 * never dead-ends offline; a genuine zero-result search shows the real
 * empty state instead — those are deliberately NOT the same code path.
 */

import {
  browseJobs,
  getWaitlistedJobs,
  joinWaitlist,
  likeJob,
  requestSponsorForJob,
} from "@/lib/api";
import { parseEmploymentType, workArrangementLabel } from "@/types/jobs";
import { formatPay } from "@/utils/pay";
import type { BrowseJobResponse } from "@/types/jobs";
import { Check, Heart, Lock, MapPin, Search, X } from "@/components/ui/icons";
import {
  hasUsedFreeSponsorRequest,
  markFreeSponsorRequestUsed,
} from "@/lib/freeSponsorRequest";
import * as Haptics from "expo-haptics";
import React, { useEffect, useRef, useState } from "react";
import {
  Keyboard,
  LayoutChangeEvent,
  Modal,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from "react-native";
import Animated, {
  FadeIn,
  FadeInDown,
  FadeInUp,
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useSharedValue,
  withRepeat,
  withSequence,
  withTiming,
} from "react-native-reanimated";
import { useToastStore } from "@/stores/useToastStore";
import {
  BarFooter,
  canvasSheet,
  PosterHero,
  QuietAction,
  ReadMoreText,
  SectionCard,
  SkillChips,
  StatStrip,
} from "./matches/JobSheetKit";
import {
  DismissibleSheet,
  SheetScrollView,
} from "./ui/DismissibleSheet";
import { CompanyLogo } from "./ui/CompanyLogo";
import {
  type GateJob,
  type MarketplaceGateIntent,
  MarketplaceGateModal,
} from "./jobs/MarketplaceGateModal";
import { ScreenContainer } from "./ui/ScreenContainer";
import { useSubscriptionStore } from "@/stores/useSubscriptionStore";
import { PREMIUM_ENABLED, REFERRALS_TAB_ENABLED } from "@/constants/config";
import {
  gridItemWidth,
  hitSlopTo44,
  sheetMaxHeight,
  useResponsive,
} from "@/lib/responsive";
import { AndroidInputFix, Colors, Fonts, Radii, Type } from "@/constants/theme";
import {
  trackApplicantBrowseViewed,
  trackApplicantJobDetailsOpened,
  trackApplicantJobSearchPerformed,
  trackFreeSponsorRequestUsed,
  trackJobLiked,
  trackJobWaitlistJoined,
  trackSponsorRequested,
} from "@/lib/analytics/mixpanel";
import { factLabel } from "./jobs/factLabel";
import { formatExperienceLevel } from "./jobs/jobTransforms";
import { placeFilter } from "./jobs/placeFilter";

function parseSkillsField(raw: string | null | undefined): string[] {
  if (!raw) return [];
  const trimmed = raw.trim();
  if (trimmed.startsWith("[")) {
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        return parsed.map((s: unknown) => String(s).trim()).filter(Boolean);
      }
    } catch {
      // fall through to comma-split
    }
  }
  return trimmed
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

function cleanJobText(raw: string | null | undefined): string {
  if (!raw) return "";
  const noTags = raw
    .replace(/<\s*br\s*\/?\s*>/gi, "\n")
    .replace(/<\s*\/\s*(p|div|li|h1|h2|h3|h4|h5|h6)\s*>/gi, "\n")
    .replace(/<\s*li[^>]*>/gi, "- ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&#39;|&apos;/gi, "'");
  return noTags
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join("\n");
}

/**
 * Sample listings shown only when the live search hard-fails (network /
 * non-2xx) — a genuinely empty result set gets the real empty state, not
 * these. IDs are prefixed so actions can be disabled; the list carries a
 * visible banner.
 */
const MOCK_ID_PREFIX = "sample-";
const MOCK_JOBS: BrowseJobResponse[] = [
  {
    JOB_ID: `${MOCK_ID_PREFIX}1`,
    TITLE: "Senior Data Engineer",
    ORGANIZATION: "Snowflake",
    FULL_LOCATION: "San Mateo, CA",
    DESCRIPTION_TEXT:
      "Build and scale the pipelines behind our analytics platform. You'll own ingestion end to end: modeling, orchestration, and the tooling other teams build on. We're looking for someone who treats data quality as a product, not a chore, and who's comfortable moving between Spark jobs and stakeholder conversations in the same afternoon.",
    EMPLOYMENT_TYPES: "Full-time",
    IS_REMOTE: false,
    SALARY_ANNUAL_MIN: 165000,
    SALARY_ANNUAL_MAX: 215000,
    SALARY_CURRENCY: "USD",
    EXPERIENCE_LEVEL: "Senior",
    SKILLS: '["Python","Spark","Airflow","Snowflake","dbt"]',
    DATE_POSTED: "2026-07-08",
    ORGANIZATION_LOGO: null,
  },
  {
    JOB_ID: `${MOCK_ID_PREFIX}2`,
    TITLE: "Product Designer",
    ORGANIZATION: "Figma",
    FULL_LOCATION: "New York, NY",
    DESCRIPTION_TEXT:
      "Design core editor experiences used by millions of designers daily. You'll partner with research and engineering from problem framing through polish, and you'll ship. Our design team prototypes in production.",
    EMPLOYMENT_TYPES: "Full-time",
    IS_REMOTE: true,
    SALARY_ANNUAL_MIN: 140000,
    SALARY_ANNUAL_MAX: 185000,
    SALARY_CURRENCY: "USD",
    EXPERIENCE_LEVEL: "Mid-Senior",
    SKILLS: '["Product design","Prototyping","Design systems","Figma"]',
    DATE_POSTED: "2026-07-10",
    ORGANIZATION_LOGO: null,
    IS_SPONSORED: true,
  },
  {
    JOB_ID: `${MOCK_ID_PREFIX}3`,
    TITLE: "Backend Engineer, Payments",
    ORGANIZATION: "Stripe",
    FULL_LOCATION: "Seattle, WA",
    DESCRIPTION_TEXT:
      "Work on the money-movement rails that process billions in volume. High ownership, high scrutiny, high leverage. You'll write code where correctness genuinely matters and design reviews are a team sport.",
    EMPLOYMENT_TYPES: "Full-time",
    IS_REMOTE: false,
    SALARY_ANNUAL_MIN: 170000,
    SALARY_ANNUAL_MAX: 230000,
    SALARY_CURRENCY: "USD",
    EXPERIENCE_LEVEL: "Senior",
    SKILLS: '["Go","Ruby","Distributed systems","PostgreSQL"]',
    DATE_POSTED: "2026-07-11",
    ORGANIZATION_LOGO: null,
  },
  {
    JOB_ID: `${MOCK_ID_PREFIX}4`,
    TITLE: "Growth Marketing Manager",
    ORGANIZATION: "Notion",
    FULL_LOCATION: "Austin, TX",
    DESCRIPTION_TEXT:
      "Own paid and lifecycle experiments across our self-serve funnel. You'll run the full loop, from hypothesis to launch to decision, with a budget and the autonomy to spend it well.",
    EMPLOYMENT_TYPES: "Full-time",
    IS_REMOTE: true,
    SALARY_ANNUAL_MIN: 115000,
    SALARY_ANNUAL_MAX: 150000,
    SALARY_CURRENCY: "USD",
    EXPERIENCE_LEVEL: "Mid",
    SKILLS: '["Lifecycle marketing","SQL","A/B testing","Paid acquisition"]',
    DATE_POSTED: "2026-07-09",
    ORGANIZATION_LOGO: null,
  },
  {
    JOB_ID: `${MOCK_ID_PREFIX}5`,
    TITLE: "iOS Engineer",
    ORGANIZATION: "Airbnb",
    FULL_LOCATION: "San Francisco, CA",
    DESCRIPTION_TEXT:
      "Ship guest-facing features in one of the most polished consumer apps on the platform. Swift, careful animation work, and a design partnership tighter than most teams ever get.",
    EMPLOYMENT_TYPES: "Full-time",
    IS_REMOTE: false,
    SALARY_ANNUAL_MIN: 160000,
    SALARY_ANNUAL_MAX: 210000,
    SALARY_CURRENCY: "USD",
    EXPERIENCE_LEVEL: "Mid-Senior",
    SKILLS: '["Swift","SwiftUI","UIKit","GraphQL"]',
    DATE_POSTED: "2026-07-12",
    ORGANIZATION_LOGO: null,
    IS_SPONSORED: true,
  },
  {
    JOB_ID: `${MOCK_ID_PREFIX}6`,
    TITLE: "Customer Success Lead",
    ORGANIZATION: "Datadog",
    FULL_LOCATION: "Denver, CO",
    DESCRIPTION_TEXT:
      "Lead a pod of CSMs owning enterprise renewals and expansion. You'll be the customer's voice internally and the roadmap's translator externally.",
    EMPLOYMENT_TYPES: "Full-time",
    IS_REMOTE: true,
    SALARY_ANNUAL_MIN: 105000,
    SALARY_ANNUAL_MAX: 135000,
    SALARY_CURRENCY: "USD",
    EXPERIENCE_LEVEL: "Senior",
    SKILLS: '["Enterprise SaaS","Renewals","Onboarding","Salesforce"]',
    DATE_POSTED: "2026-07-07",
    ORGANIZATION_LOGO: null,
  },
];

/** Client-side filter for the sample listings so search still demos. */
function filterMocks(title: string, location: string): BrowseJobResponse[] {
  const t = title.trim().toLowerCase();
  const l = location.trim().toLowerCase();
  return MOCK_JOBS.filter((j) => {
    const matchesTitle =
      !t ||
      j.TITLE.toLowerCase().includes(t) ||
      j.ORGANIZATION.toLowerCase().includes(t) ||
      (j.SKILLS || "").toLowerCase().includes(t);
    const matchesLocation =
      !l ||
      j.FULL_LOCATION.toLowerCase().includes(l) ||
      (l === "remote" && j.IS_REMOTE);
    return matchesTitle && matchesLocation;
  });
}

const isMockJob = (job: BrowseJobResponse) =>
  job.JOB_ID.startsWith(MOCK_ID_PREFIX);

/** Debounce for search-as-you-type. */
const SEARCH_DEBOUNCE_MS = 400;
/** Results per page — also the "View more" page size via `offset`. */
const PAGE_SIZE = 20;
/** Horizontal gap between grid cells — vertical rhythm comes from the
 * stack's own `gap` below. */
const GRID_GAP = 12;

/**
 * One role, as its own bordered card — logo/title/company up top, a row of
 * fact pills (remote/type/level) and a salary badge underneath. Its own
 * component (not inlined in the parent's .map()) because it needs its own
 * Reanimated shared value for the press-scale below; a shared value can't
 * live inside a loop body without breaking the rules of hooks.
 */


function MarketplaceJobCard({
  job,
  isDone,
  doneLabel,
  onPress,
}: {
  job: BrowseJobResponse;
  isDone: boolean;
  doneLabel: string;
  onPress: () => void;
}) {
  const scale = useSharedValue(1);
  const pressStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  const pills: string[] = [];
  const arrangement = workArrangementLabel(null, job.IS_REMOTE, job.FULL_LOCATION);
  if (arrangement) pills.push(arrangement);
  const type = parseEmploymentType(job.EMPLOYMENT_TYPES);
  if (type) pills.push(type);
  const level = factLabel(formatExperienceLevel(job.EXPERIENCE_LEVEL));
  if (level) pills.push(level);
  const hasSalary = !!(job.SALARY_ANNUAL_MIN || job.SALARY_ANNUAL_MAX);

  return (
    <Pressable
      onPressIn={() => {
        scale.value = withTiming(0.985, { duration: 120 });
      }}
      onPressOut={() => {
        scale.value = withTiming(1, { duration: 180 });
      }}
      onPress={() => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
        onPress();
      }}
      accessibilityRole="button"
      accessibilityLabel={`${job.TITLE} at ${job.ORGANIZATION}`}
    >
      <Animated.View
        style={[
          styles.jobCard,
          job.IS_SPONSORED && styles.jobCardSponsored,
          pressStyle,
        ]}
      >
        {job.IS_SPONSORED && (
          <View style={styles.sponsoredTag}>
            <Text style={styles.sponsoredTagText}>Sponsored</Text>
          </View>
        )}
        <View style={styles.jobCardTop}>
          <CompanyLogo
            logoUrl={job.ORGANIZATION_LOGO ?? undefined}
            name={job.ORGANIZATION}
            size={44}
            borderRadius={Radii.md}
            initialFontSize={18}
          />
          <View style={{ flex: 1, minWidth: 0 }}>
            {/* Two lines before truncating — real titles ("Senior Staff
                Software Engineer, Infrastructure") lose their meaning
                cut at one. */}
            <Text
              style={[
                styles.jobCardTitle,
                // The reserved space is only actually needed on sponsored
                // cards — the "Sponsored" tag is the only thing absolutely
                // positioned over the title. Applying it unconditionally to
                // every (overwhelmingly non-sponsored) card lost 66px of
                // title width for nothing, truncating ordinary listings at
                // 2 lines far sooner than the numberOfLines comment above
                // intends.
                job.IS_SPONSORED && styles.jobCardTitleSponsored,
              ]}
              numberOfLines={2}
            >
              {job.TITLE}
            </Text>
            <Text style={styles.jobCardCompany} numberOfLines={1}>
              {job.ORGANIZATION}
              {job.FULL_LOCATION ? ` · ${job.FULL_LOCATION}` : ""}
            </Text>
          </View>
        </View>

        {(pills.length > 0 || hasSalary || isDone) && (
          <View style={styles.jobCardBottom}>
            <View style={styles.pillRow}>
              {pills.map((p) => (
                <View
                  key={p}
                  style={[styles.pill, job.IS_SPONSORED && styles.pillSponsored]}
                >
                  <Text style={styles.pillText}>{p}</Text>
                </View>
              ))}
            </View>
            {isDone ? (
              <Animated.View entering={FadeIn.duration(240)} style={styles.doneBadge}>
                <Check size={10} color={Colors.muted} strokeWidth={3} />
                <Text style={styles.doneBadgeText}>{doneLabel}</Text>
              </Animated.View>
            ) : hasSalary ? (
              <View style={styles.salaryBadge}>
                <Text style={styles.salaryBadgeText} numberOfLines={1}>
                  {formatPay(
                    job.SALARY_ANNUAL_MIN,
                    job.SALARY_ANNUAL_MAX,
                    job.SALARY_CURRENCY,
                  )}
                </Text>
              </View>
            ) : null}
          </View>
        )}
      </Animated.View>
    </Pressable>
  );
}

/** Loading placeholder shaped like MarketplaceJobCard, not a borrowed
 * profile-card skeleton — a loading state that doesn't preview the shape
 * of what's coming reads as an afterthought, not "not done loading yet". */
function JobCardSkeleton() {
  const opacity = useSharedValue(0.3);
  useEffect(() => {
    opacity.value = withRepeat(
      withSequence(
        withTiming(0.7, { duration: 800 }),
        withTiming(0.3, { duration: 800 }),
      ),
      -1,
      true,
    );
    // Never cancelled before this — an infinite withRepeat keeps running
    // on the UI thread for the life of the session otherwise. Three of
    // these mount on first load and three more on EVERY debounced search
    // (loading flips true/false repeatedly as the user types), each
    // leaving an orphaned animation behind. Matches the cancelAnimation
    // pattern used everywhere else in the app for an infinite loop tied to
    // a mount (cinema/engine.tsx, PlateDeck.tsx, ReferralSigningScreen.tsx).
    return () => cancelAnimation(opacity);
  }, [opacity]);
  const shimmer = useAnimatedStyle(() => ({ opacity: opacity.value }));

  return (
    <View style={styles.jobCard}>
      <View style={styles.jobCardTop}>
        <Animated.View
          style={[
            { width: 44, height: 44, borderRadius: Radii.md, backgroundColor: Colors.border },
            shimmer,
          ]}
        />
        <View style={{ flex: 1, gap: 7 }}>
          <Animated.View
            style={[
              { width: "70%", height: 13, borderRadius: 4, backgroundColor: Colors.border },
              shimmer,
            ]}
          />
          <Animated.View
            style={[
              { width: "45%", height: 10, borderRadius: 4, backgroundColor: Colors.border },
              shimmer,
            ]}
          />
        </View>
      </View>
      <View style={styles.jobCardBottom}>
        <View style={styles.pillRow}>
          <Animated.View
            style={[
              { width: 54, height: 18, borderRadius: Radii.pill, backgroundColor: Colors.border },
              shimmer,
            ]}
          />
          <Animated.View
            style={[
              { width: 40, height: 18, borderRadius: Radii.pill, backgroundColor: Colors.border },
              shimmer,
            ]}
          />
        </View>
        <Animated.View
          style={[
            { width: 70, height: 22, borderRadius: Radii.pill, backgroundColor: Colors.border },
            shimmer,
          ]}
        />
      </View>
    </View>
  );
}

export function ApplicantJobsBrowseView() {
  const showToast = useToastStore((s) => s.showToast);
  const { columns, isRegular } = useResponsive();
  const { height: windowHeight } = useWindowDimensions();
  // Measured from the actual rendered row, not the window — this list
  // lives inside a padded ScrollView plus its own `wide` ScreenContainer
  // cap (lib/responsive rule 3: measure the container, not the window).
  const [gridWidth, setGridWidth] = useState(0);
  const cardWidth =
    gridWidth > 0 ? gridItemWidth(gridWidth, columns, GRID_GAP) : undefined;
  const [jobs, setJobs] = useState<BrowseJobResponse[]>([]);
  const [showingSamples, setShowingSamples] = useState(false);
  const [loading, setLoading] = useState(true);
  const [titleQuery, setTitleQuery] = useState("");
  const [locationQuery, setLocationQuery] = useState("");
  const [selectedJob, setSelectedJob] = useState<BrowseJobResponse | null>(
    null,
  );
  const [waitlistedIds, setWaitlistedIds] = useState<Set<string>>(new Set());
  const [likedIds, setLikedIds] = useState<Set<string>>(new Set());
  // Premium velvet rope: browsing/searching stays free — ACTIONS are the
  // members' privilege. Non-null = the gate sheet is up, holding the
  // action the user attempted (plus which action and on which role, so
  // the sheet can name them); a successful in-gate purchase runs it.
  // Inert while PREMIUM_ENABLED is false (isPremium is hardwired false
  // then, but the guard checks the flag first so behavior is unchanged).
  const [gate, setGate] = useState<{
    action: () => void;
    intent: MarketplaceGateIntent;
    job: GateJob;
  } | null>(null);
  const isPremium = useSubscriptionStore((state) => state.isPremium);
  // Every free applicant gets ONE sponsor request before the rope goes
  // up (lib/freeSponsorRequest.ts) — the second is asked to repeat an
  // experience they've had, not gamble on one they haven't. "unknown"
  // (waitlist fetch failed with no local proof either way) gates: the
  // free one must never be granted on a failed read.
  const [freeRequest, setFreeRequest] = useState<
    "unknown" | "available" | "used"
  >("unknown");
  const membersCue = PREMIUM_ENABLED && !isPremium;
  const guardPremium = (
    intent: MarketplaceGateIntent,
    job: BrowseJobResponse,
    action: () => void,
  ) => {
    if (membersCue) {
      if (intent === "request" && freeRequest === "available") {
        action();
        return;
      }
      setGate({
        action,
        intent,
        job: { id: job.JOB_ID, title: job.TITLE, organization: job.ORGANIZATION },
      });
      return;
    }
    action();
  };
  const [isRequesting, setIsRequesting] = useState(false);
  const [requestMessage, setRequestMessage] = useState<string | null>(null);
  // total_count powers "View more"'s visibility + remaining-count label.
  const [totalCount, setTotalCount] = useState(0);
  const [loadingMore, setLoadingMore] = useState(false);
  // Stale-response guard for the debounced search.
  const searchSeq = useRef(0);
  // Which query the currently-displayed `jobs` actually reflect. "View
  // more" appends a page using titleQuery/locationQuery + jobs.length as
  // the offset — if the user has typed a new query that hasn't debounced
  // into a fetch yet, jobs.length still belongs to the OLD query, so a tap
  // there would paginate the NEW query at an offset computed from the OLD
  // one's results. Gating "View more" on this staying in sync closes that.
  const [loadedQuery, setLoadedQuery] = useState({ title: "", location: "" });

  const loadJobs = async (
    title: string,
    location: string,
    offset: number,
    isMore = false,
  ) => {
    const seq = ++searchSeq.current;
    if (isMore) setLoadingMore(true);
    else setLoading(true);
    try {
      const response = await browseJobs({
        title: title.trim() || undefined,
        ...placeFilter(location),
        limit: PAGE_SIZE,
        offset,
      });
      if (seq !== searchSeq.current) return; // superseded by a newer keystroke
      const live = (response.jobs || []) as BrowseJobResponse[];
      // offset > 0 ("View more") appends to what's already showing;
      // a fresh search (offset 0) replaces it outright.
      setJobs((prev) => (isMore ? [...prev, ...live] : live));
      setTotalCount(response.total_count ?? live.length);
      setShowingSamples(false);
      if (!isMore) {
        setLoadedQuery({ title, location });
        // Only an actual typed search, not the initial empty-query mount
        // load (that fires trackApplicantBrowseViewed separately below).
        if (title.trim() || location.trim()) {
          trackApplicantJobSearchPerformed({
            queryLength: title.trim().length,
            hasLocation: location.trim().length > 0,
            resultCount: response.total_count ?? live.length,
            usedFallback: false,
          });
        }
      }
    } catch (err) {
      console.warn("[ApplicantJobsBrowseView] Failed to browse jobs:", err);
      if (seq !== searchSeq.current) return;
      if (isMore) {
        // Don't blow away the real results already on screen — let them
        // retry the button instead of silently swapping in samples.
        showToast("Couldn't load more roles. Please try again.", "error");
      } else {
        // Hard failure (network / non-2xx) on the primary search — fall
        // back to samples so the screen still demos rather than dead-
        // ending. A genuinely empty SUCCESSFUL search never reaches this
        // branch (see the try above) — it renders the real "No roles
        // found" empty state instead.
        const mocks = filterMocks(title, location);
        setJobs(mocks);
        setTotalCount(mocks.length);
        setShowingSamples(true);
        if (title.trim() || location.trim()) {
          trackApplicantJobSearchPerformed({
            queryLength: title.trim().length,
            hasLocation: location.trim().length > 0,
            resultCount: mocks.length,
            usedFallback: true,
          });
        }
      }
    }
    if (seq === searchSeq.current) {
      setLoading(false);
      setLoadingMore(false);
    }
  };

  // Initial load + waitlist pre-marks. The waitlist doubles as the
  // backend's record of the free sponsor request (every request also
  // joins the waitlist), with the local flag covering a failed fetch.
  useEffect(() => {
    trackApplicantBrowseViewed();
    loadJobs("", "", 0);
    Promise.allSettled([getWaitlistedJobs(), hasUsedFreeSponsorRequest()]).then(
      ([waitlistRes, localRes]) => {
        const localUsed =
          localRes.status === "fulfilled" ? localRes.value : true;
        if (waitlistRes.status === "fulfilled") {
          const ids = (waitlistRes.value.jobs || []).map((j) =>
            String(j.job_id),
          );
          setWaitlistedIds(new Set(ids));
          setFreeRequest(ids.length > 0 || localUsed ? "used" : "available");
        } else {
          setFreeRequest(localUsed ? "used" : "unknown");
        }
      },
    );

  }, []);

  // Search-as-you-type, debounced — no Search button to find.
  const isFirstRun = useRef(true);
  useEffect(() => {
    if (isFirstRun.current) {
      isFirstRun.current = false;
      return;
    }
    const t = setTimeout(() => {
      loadJobs(titleQuery, locationQuery, 0);
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(t);

  }, [titleQuery, locationQuery]);

  const handleRequestSponsor = async (job: BrowseJobResponse) => {
    setIsRequesting(true);
    const [requestRes, waitlistRes] = await Promise.allSettled([
      requestSponsorForJob(job.JOB_ID),
      joinWaitlist(job.JOB_ID),
    ]);
    setIsRequesting(false);

    // Only mark the job waitlisted when that call actually succeeded — this
    // used to fire unconditionally off requestRes alone, so a failed
    // joinWaitlist still showed the "WAITLISTED" badge on the card even
    // though the applicant was never actually queued, with joinWaitlist's
    // own outcome never inspected at all.
    if (waitlistRes.status === "fulfilled") {
      setWaitlistedIds((prev) => new Set([...prev, job.JOB_ID]));
      trackJobWaitlistJoined({ jobId: job.JOB_ID });
    }
    if (requestRes.status === "fulfilled") {
      trackSponsorRequested({ jobId: job.JOB_ID });
      // A free applicant's request under the flag is, by definition,
      // their complimentary one — burn it on the request landing, not on
      // the waitlist half (which can fail independently, above).
      if (membersCue) {
        setFreeRequest("used");
        markFreeSponsorRequestUsed();
        trackFreeSponsorRequestUsed({ jobId: job.JOB_ID });
      }
    }

    if (requestRes.status === "fulfilled" && waitlistRes.status === "fulfilled") {
      // Own copy, not the backend's response message — it's meant for
      // logging, not display (arbitrary length, no guaranteed tone), and
      // BarFooter's title is a single line: anything longer just clips
      // mid-sentence. Adding the job to waitlistedIds above is enough on
      // its own to flip the sheet to the same clean "You're on the
      // waitlist" confirmation already shown when reopening a waitlisted
      // job later — see that branch below.
    } else if (requestRes.status === "fulfilled") {
      // The sponsor request landed but the waitlist half didn't. Skipping
      // setRequestMessage here entirely (as a first pass at this fix did)
      // left NEITHER requestMessage NOR waitlistedIds reflecting anything —
      // the sheet fell back to a fully enabled "Ask for a sponsor" button with
      // only a transient toast as the sole record the request ever landed,
      // inviting the user to tap it again and fire a second
      // requestSponsorForJob for the same job. Setting requestMessage (own
      // copy, not raw backend text) persists that the request itself is
      // done and flips the sheet to the same "done" footer as the
      // full-success path, while the toast still calls out that the
      // waitlist half needs a retry.
      setRequestMessage(
        "Sponsor request sent. Reopen this listing to try the waitlist again.",
      );
      showToast(
        "Sponsor request sent, but we couldn't add you to the waitlist. Try again from this listing.",
        "error",
      );
    } else {
      showToast(
        "Couldn't send the request right now. Please try again.",
        "error",
      );
    }
  };

  // Sponsored roles get the deck's real action: a like (same
  // POST /api/jobs/like/ the home swipe uses), matches included.
  const handleLikeSponsored = async (job: BrowseJobResponse) => {
    setIsRequesting(true);
    try {
      const response = await likeJob(job.JOB_ID);
      setLikedIds((prev) => new Set([...prev, job.JOB_ID]));
      trackJobLiked({
        jobId: job.JOB_ID,
        isSponsored: true,
        matched: Boolean(response.matched),
      });
      // Only the mutual-match case needs its own message — a one-sided
      // like already falls through to the same "Interest sent" copy the
      // likedIds branch below shows on reopen.
      if (response.matched) {
        setRequestMessage(
          REFERRALS_TAB_ENABLED
            ? "It's a match! Find them in Referrals."
            : "It's a match! Find them in Matches.",
        );
      }
    } catch (err) {
      // Already liked from the Feed: what they wanted is true, so show it.
      if (err instanceof Error && /already liked/i.test(err.message)) {
        setLikedIds((prev) => new Set([...prev, job.JOB_ID]));
        return;
      }
      console.warn("[ApplicantJobsBrowseView] Failed to like job:", err);
      showToast("Couldn't send your interest right now. Please try again.", "error");
    } finally {
      setIsRequesting(false);
    }
  };

  const closeDetail = () => {
    setSelectedJob(null);
    setRequestMessage(null);
    // gate.action closes over whichever job was selected when the premium
    // gate was raised. Leaving it set here means the NEXT job's detail
    // sheet (which reopens the same outer Modal) would immediately show
    // MarketplaceGateModal again, and completing that gate would fire the
    // stale closure against this job, not the one the user is now viewing.
    setGate(null);
  };

  // Detail-sheet derivations.
  const detailStats: { label: string; value: string }[] = [];
  if (selectedJob) {
    if (selectedJob.SALARY_ANNUAL_MIN || selectedJob.SALARY_ANNUAL_MAX) {
      detailStats.push({
        label: "Salary",
        value: formatPay(
          selectedJob.SALARY_ANNUAL_MIN,
          selectedJob.SALARY_ANNUAL_MAX,
          selectedJob.SALARY_CURRENCY,
        ),
      });
    }
    const level = factLabel(formatExperienceLevel(selectedJob.EXPERIENCE_LEVEL));
    if (level) detailStats.push({ label: "Level", value: level });
    const type = parseEmploymentType(selectedJob.EMPLOYMENT_TYPES);
    if (type) detailStats.push({ label: "Type", value: type });
  }
  const detailSkills = selectedJob ? parseSkillsField(selectedJob.SKILLS) : [];

  return (
    <View style={styles.container}>
      <StatusBar barStyle="dark-content" />
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <ScreenContainer variant="wide">
        <Animated.View entering={FadeInDown.duration(350)} style={styles.header}>
          <Text style={styles.title}>
            The <Text style={styles.titleEm}>marketplace.</Text>
          </Text>
          <Text style={styles.subtitle}>
            Search beyond today&apos;s roles. Join a waitlist or request a
            sponsor for any open role.
          </Text>
        </Animated.View>

        {/* Search — as-you-type, with clear buttons; no Search button to
            hunt for. At iPad-class width the two fields sit side by side,
            like a search bar using the extra width instead of stacking. */}
        <View style={[styles.searchStack, isRegular && styles.searchStackRow]}>
          <View style={[styles.searchInputWrap, isRegular && styles.searchInputWrapRegular]}>
            <Search size={17} color={Colors.body} strokeWidth={2.2} />
            <TextInput
              style={styles.searchInput}
              placeholder="Role, company, or skill"
              placeholderTextColor={Colors.muted}
              value={titleQuery}
              onChangeText={setTitleQuery}
              returnKeyType="search"
              autoCapitalize="none"
              autoCorrect={false}
            />
            {titleQuery.length > 0 && (
              <TouchableOpacity
                onPress={() => setTitleQuery("")}
                hitSlop={hitSlopTo44(15, 15)}
                accessibilityLabel="Clear role search"
              >
                <X size={15} color={Colors.muted} />
              </TouchableOpacity>
            )}
          </View>
          <View style={[styles.searchInputWrap, isRegular && styles.searchInputWrapRegular]}>
            <MapPin size={17} color={Colors.body} strokeWidth={2.2} />
            <TextInput
              style={styles.searchInput}
              placeholder={'Location (or "remote")'}
              placeholderTextColor={Colors.muted}
              value={locationQuery}
              onChangeText={setLocationQuery}
              returnKeyType="search"
              autoCapitalize="none"
              autoCorrect={false}
            />
            {locationQuery.length > 0 && (
              <TouchableOpacity
                onPress={() => setLocationQuery("")}
                hitSlop={hitSlopTo44(15, 15)}
                accessibilityLabel="Clear location search"
              >
                <X size={15} color={Colors.muted} />
              </TouchableOpacity>
            )}
          </View>
        </View>

        {/* Sample-data banner — honest about §R until the backend serves
            applicant callers. */}
        {showingSamples && !loading && jobs.length > 0 && (
          <Animated.View
            entering={FadeIn}
            style={styles.sampleBannerRow}
          >
            <Text style={styles.sampleBannerText}>
              You&apos;re offline, or live roles aren&apos;t loading. Here
              are some examples.
            </Text>
            <TouchableOpacity
              onPress={() => loadJobs(titleQuery, locationQuery, 0)}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            >
              <Text style={styles.sampleBannerRetry}>Retry</Text>
            </TouchableOpacity>
          </Animated.View>
        )}

        {loading ? (
          <View style={{ marginTop: 18, gap: 12 }}>
            <JobCardSkeleton />
            <JobCardSkeleton />
            <JobCardSkeleton />
          </View>
        ) : jobs.length === 0 ? (
          <View style={styles.centerBlock}>
            <View style={styles.emptyIconCircle}>
              <Search size={26} color={Colors.muted} strokeWidth={2} />
            </View>
            <Text style={styles.emptyTitle}>No roles found</Text>
            <Text style={styles.emptySub}>
              Try a different role, company, or location.
            </Text>
          </View>
        ) : (
          <>
          {/* The market's size, stated — then the card stack begins. */}
          <Text style={styles.countLine}>
            {(showingSamples ? jobs.length : totalCount) || jobs.length} OPEN
            {" "}ROLE
            {((showingSamples ? jobs.length : totalCount) || jobs.length) === 1
              ? ""
              : "S"}
          </Text>
          <View
            style={styles.grid}
            onLayout={(e: LayoutChangeEvent) =>
              setGridWidth(e.nativeEvent.layout.width)
            }
          >
            {jobs.map((job, index) => {
              const isDone =
                waitlistedIds.has(job.JOB_ID) || likedIds.has(job.JOB_ID);
              const doneLabel = likedIds.has(job.JOB_ID)
                ? "Interested"
                : "Waitlisted";
              return (
                <Animated.View
                  key={job.JOB_ID}
                  style={cardWidth ? { width: cardWidth } : styles.fullWidthItem}
                  entering={FadeInUp.delay(Math.min(index, 8) * 40)
                    .duration(420)
                    .easing(Easing.bezier(0.16, 1, 0.3, 1))}
                >
                  <MarketplaceJobCard
                    job={job}
                    isDone={isDone}
                    doneLabel={doneLabel}
                    onPress={() => {
                      // The search keyboard may be up — drop it so the
                      // detail sheet gets the whole bottom half.
                      Keyboard.dismiss();
                      setSelectedJob(job);
                      if (!isMockJob(job)) {
                        trackApplicantJobDetailsOpened({
                          jobId: job.JOB_ID,
                          isSponsored: Boolean(job.IS_SPONSORED),
                        });
                      }
                    }}
                  />
                </Animated.View>
              );
            })}
          </View>
          </>
        )}

        {/* View More — real offset pagination: fetch the next page and
            append rather than refetching a larger window. */}
        {!loading &&
          !showingSamples &&
          jobs.length < totalCount &&
          titleQuery === loadedQuery.title &&
          locationQuery === loadedQuery.location && (
          <TouchableOpacity
            style={styles.viewMoreBtn}
            onPress={() =>
              loadJobs(titleQuery, locationQuery, jobs.length, true)
            }
            disabled={loadingMore}
            activeOpacity={0.75}
          >
            <Text style={styles.viewMoreText}>
              {loadingMore
                ? "Loading…"
                : `View more (${totalCount - jobs.length} remaining)`}
            </Text>
          </TouchableOpacity>
        )}
        </ScreenContainer>
      </ScrollView>

      {/* Job detail — the same Gallery sheet language as every other job
          surface: poster hero, stat strip, cards, pinned action bar. */}
      <Modal
        visible={!!selectedJob}
        transparent
        animationType="none"
        onRequestClose={closeDetail}
      >
        <View style={styles.detailOverlay}>
          <TouchableOpacity
            style={StyleSheet.absoluteFill}
            activeOpacity={1}
            onPress={closeDetail}
          />
          {selectedJob && (
            <DismissibleSheet
              scrollDismiss
              onDismiss={closeDetail}
              style={[
                styles.detailSheet,
                canvasSheet,
                { height: sheetMaxHeight(windowHeight) },
              ]}
            >
              <SheetScrollView
                style={{ flex: 1 }}
                contentContainerStyle={{ paddingBottom: 16 }}
              >
                <PosterHero
                  logoUrl={selectedJob.ORGANIZATION_LOGO ?? undefined}
                  logoName={selectedJob.ORGANIZATION}
                  title={selectedJob.TITLE}
                  company={selectedJob.ORGANIZATION}
                  location={selectedJob.FULL_LOCATION || undefined}
                  remote={
                    workArrangementLabel(
                      null,
                      selectedJob.IS_REMOTE,
                      selectedJob.FULL_LOCATION,
                    ) === "Remote"
                  }
                  onClose={closeDetail}
                />
                <StatStrip stats={detailStats} />
                {/* Description first — it's what a candidate reads to
                    decide (PM feedback); the ATS skill wall follows,
                    capped by SkillChips. */}
                {!!selectedJob.DESCRIPTION_TEXT && (
                  <SectionCard title="About the role">
                    <ReadMoreText
                      text={cleanJobText(selectedJob.DESCRIPTION_TEXT)}
                    />
                  </SectionCard>
                )}
                {detailSkills.length > 0 && (
                  <SectionCard title="Skills">
                    <SkillChips skills={detailSkills} />
                  </SectionCard>
                )}
              </SheetScrollView>

              {isMockJob(selectedJob) ? (
                // Samples show the REAL action (disabled) so both CTA
                // types are visualizable before §R lands.
                <BarFooter
                  context={{
                    title: "Sample listing",
                    sub: "Actions unlock on live roles",
                  }}
                  button={{
                    label: selectedJob.IS_SPONSORED
                      ? "Interested"
                      : "Ask for a sponsor",
                    icon: selectedJob.IS_SPONSORED ? (
                      <Heart color={Colors.paper} size={16} strokeWidth={2.5} />
                    ) : undefined,
                    disabled: true,
                    onPress: () => {},
                  }}
                />
              ) : requestMessage ? (
                <BarFooter
                  context={{ title: requestMessage, done: true }}
                  button={{ label: "Done", onPress: closeDetail }}
                />
              ) : likedIds.has(selectedJob.JOB_ID) ? (
                <BarFooter
                  context={{
                    title: "Interest sent",
                    sub: "You'll match if the sponsor is interested too",
                    done: true,
                  }}
                />
              ) : waitlistedIds.has(selectedJob.JOB_ID) ? (
                <BarFooter
                  context={{
                    title: "You're on the waitlist",
                    sub: "We'll notify you when a sponsor picks this up",
                    done: true,
                  }}
                >
                  {/* The success moment is the one place a soft upsell
                      earns its keep: they just felt what a request is. */}
                  {membersCue && (
                    <QuietAction
                      label="Members request on every role"
                      onPress={() =>
                        setGate({
                          action: () => {},
                          intent: "request",
                          job: {
                            id: selectedJob.JOB_ID,
                            title: selectedJob.TITLE,
                            organization: selectedJob.ORGANIZATION,
                          },
                        })
                      }
                    />
                  )}
                </BarFooter>
              ) : selectedJob.IS_SPONSORED ? (
                // Sponsored — the deck's real action: like it, match and
                // all, exactly as a right-swipe on Home would. Free users
                // see the rope BEFORE they tap, so the gate is a door they
                // chose to open, not a trap.
                <BarFooter
                  context={
                    membersCue
                      ? {
                          title: "Premium",
                          sub: "Unlock to express interest in sponsored roles",
                          icon: (
                            <Lock size={13} color={Colors.ink} strokeWidth={2.5} />
                          ),
                        }
                      : undefined
                  }
                  button={{
                    label: "Interested",
                    icon: <Heart color={Colors.paper} size={16} strokeWidth={2.5} />,
                    loading: isRequesting,
                    spinnerOnLoading: true,
                    onPress: () =>
                      guardPremium("like", selectedJob, () =>
                        handleLikeSponsored(selectedJob),
                      ),
                  }}
                />
              ) : (
                <BarFooter
                  context={
                    !membersCue
                      ? undefined
                      : freeRequest === "available"
                        ? {
                            title: "Your first request is on us",
                            sub: "Members request on every role",
                          }
                        : {
                            title: "Premium",
                            sub: "Unlock to request on every role",
                            icon: (
                              <Lock size={13} color={Colors.ink} strokeWidth={2.5} />
                            ),
                          }
                  }
                  button={{
                    label: "Ask for a sponsor",
                    loading: isRequesting,
                    spinnerOnLoading: true,
                    onPress: () =>
                      guardPremium("request", selectedJob, () =>
                        handleRequestSponsor(selectedJob),
                      ),
                  }}
                />
              )}
            </DismissibleSheet>
          )}

          {/* Rendered inside the detail Modal so it stacks above the
              sheet (a sibling outside the Modal never would). */}
          <MarketplaceGateModal
            visible={!!gate}
            onClose={() => setGate(null)}
            onUnlocked={() => gate?.action()}
            intent={gate?.intent ?? "request"}
            job={gate?.job ?? null}
          />
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  // #FFF to match every other tab screen (Home/Matches/Jobs) — the
  // canvas tint is for SHEETS; screens are white.
  container: { flex: 1, backgroundColor: Colors.paper },
  scrollContent: { paddingHorizontal: 20, paddingTop: 16, paddingBottom: 120 },
  header: { marginBottom: 18 },
  title: {
    ...Type.title,
    fontSize: 28,
    lineHeight: 32,
    color: Colors.ink,
  },
  titleEm: { fontFamily: Fonts.serifItalic, color: Colors.muted },
  subtitle: {
    fontFamily: Fonts.sansLight,
    fontSize: 14,
    color: Colors.body,
    marginTop: 6,
    lineHeight: 20,
  },
  searchStack: { marginBottom: 4 },
  // At iPad-class width the two fields sit side by side instead of
  // stacking, using the extra width the way a search bar naturally would.
  searchStackRow: {
    flexDirection: "row",
    gap: 24,
  },
  // Letterpress rule-line inputs (AC "Listings") — no filled boxes; each
  // field is a hairline underline, the classifieds' own vocabulary.
  searchInputWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
    paddingHorizontal: 2,
    height: 48,
  },
  searchInputWrapRegular: { flex: 1 },
  searchInput: {
    flex: 1,
    fontSize: 15,
    fontFamily: Fonts.sansMedium,
    color: Colors.ink,
    // The wrap owns the height — zero the input's own padding and pin
    // vertical centering (see AndroidInputFix's doc comment).
    paddingVertical: 0,
    ...AndroidInputFix,
  },
  // Serif-italic footnote — honest, quiet, editorial.
  sampleBannerRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 8,
    marginTop: 10,
  },
  sampleBannerText: {
    fontFamily: Fonts.serifItalic,
    fontSize: 13,
    color: Colors.muted,
  },
  sampleBannerRetry: {
    fontSize: 13,
    fontFamily: Fonts.sansBold,
    color: Colors.ink,
    textDecorationLine: "underline",
  },
  centerBlock: {
    alignItems: "center",
    paddingVertical: 60,
    paddingHorizontal: 20,
  },
  emptyIconCircle: {
    width: 64,
    height: 64,
    borderRadius: 18,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 16,
  },
  // Below the serif's ~18px floor (constants/theme.ts) — too small to read
  // cleanly in DM Serif Display, so this keeps the system font, token color only.
  emptyTitle: { fontSize: 17, fontFamily: Fonts.sansBold, color: Colors.ink },
  emptySub: {
    fontFamily: Fonts.sans,
    fontSize: 13,
    color: Colors.body,
    textAlign: "center",
    marginTop: 6,
    lineHeight: 18,
  },
  // The market's size, stated — doubles as the list's top rule.
  countLine: {
    fontSize: 12,
    fontFamily: Fonts.sansBold,
    letterSpacing: 2,
    color: Colors.muted,
    marginTop: 18,
    paddingBottom: 10,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  // 1 column on phone (unchanged), 2 on iPad portrait, 3 on iPad
  // landscape/large iPad — see useResponsive()'s `columns`. `gap` (not
  // columnGap) is intentional here — unlike JobCard.tsx, MarketplaceJobCard
  // has no built-in marginBottom, so this single property owns spacing in
  // both directions.
  grid: {
    marginTop: 14,
    flexDirection: "row",
    flexWrap: "wrap",
    gap: GRID_GAP,
  },
  fullWidthItem: { width: "100%" },
  // Each role as its own bordered object — real breathing room instead of
  // adjoining hairline rows (AC "Card Stack"). position:relative anchors
  // the sponsored tag.
  jobCard: {
    position: "relative",
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: Radii.md,
    padding: 14,
    gap: 12,
  },
  // Sponsored roles like directly (the deck's real action) rather than
  // requesting a sponsor — a tinted card makes that distinction visible
  // at a glance while scrolling, not just after opening the detail sheet.
  jobCardSponsored: {
    backgroundColor: Colors.surface,
    // Was Colors.surface — identical to the fill above, which erased the
    // card's border entirely right when it's supposed to stand out most.
    // borderStrong is the theme's own "emphasized border" token.
    borderColor: Colors.borderStrong,
  },
  sponsoredTag: {
    position: "absolute",
    top: 14,
    right: 14,
    borderWidth: 1,
    borderColor: Colors.ink,
    borderRadius: Radii.sm,
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  sponsoredTagText: {
    fontSize: 12,
    fontFamily: Fonts.sansBold,
    letterSpacing: 0.4,
    color: Colors.ink,
    textTransform: "uppercase",
  },
  jobCardTop: { flexDirection: "row", alignItems: "center", gap: 12 },
  jobCardTitle: {
    fontSize: 14.5,
    fontFamily: Fonts.sansBold,
    color: Colors.ink,
    lineHeight: 19,
  },
  // Room for the absolutely-positioned sponsored tag above/right — only
  // applied on sponsored cards (see the IS_SPONSORED check above), not
  // every card.
  jobCardTitleSponsored: {
    paddingRight: 66,
  },
  // Company · location — plain weight now that "Remote" has its own pill
  // below instead of running on into this line.
  jobCardCompany: {
    fontSize: 12,
    fontFamily: Fonts.sansSemiBold,
    color: Colors.body,
    marginTop: 3,
  },
  jobCardBottom: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: 8,
  },
  pillRow: { flexDirection: "row", flexWrap: "wrap", gap: 6, flexShrink: 1 },
  pill: {
    backgroundColor: Colors.surface,
    borderRadius: Radii.sm,
    paddingHorizontal: 7,
    paddingVertical: 3,
  },
  // Sponsored cards tint their own background to Colors.surface — the
  // same fill the plain pill above uses, which made every fact pill
  // (Remote/type/level) blend invisibly into the card exactly where the
  // redesign means to make a sponsored row stand out most. Paper (white)
  // reads as a distinct chip against the tinted card.
  pillSponsored: {
    backgroundColor: Colors.paper,
  },
  // Sentence case at 12pt (was 9pt caps, under the 12pt caps floor).
  pillText: {
    fontSize: 12,
    fontFamily: Fonts.sansSemiBold,
    color: Colors.body,
  },
  // The price, in serif — the site's stat-number language — now in a
  // bordered pill so it reads as a distinct fact, not a same-weight
  // sibling to the title.
  salaryBadge: {
    backgroundColor: Colors.paper,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: Radii.pill,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  salaryBadgeText: { fontFamily: Fonts.serif, fontSize: 13, color: Colors.ink },
  doneBadge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: Colors.paper,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: Radii.pill,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  doneBadgeText: {
    fontSize: 12,
    fontFamily: Fonts.sansSemiBold,
    color: Colors.muted,
  },
  detailOverlay: {
    flex: 1,
    justifyContent: "flex-end",
    backgroundColor: "rgba(0,0,0,0.4)",
  },
  detailSheet: {
    borderTopLeftRadius: Radii.xl,
    borderTopRightRadius: Radii.xl,
    // Every other job/referral sheet gets 28 from sharedModalStyles'
    // modalContent; this one doesn't merge it, and BarFooter's -28 bleed
    // assumes 28 — at canvasSheet's default 20 the bar overhung the sheet
    // by 8pt a side (visible on iPad, where the sheet is capped/centered).
    paddingHorizontal: 28,
    // Fixed (not max) height — same stuck-sheet class as the Matches
    // sheets: a fixed frame presents full-height from the first frame
    // and nothing can clip outside the scroll. Absolute px — a % would
    // resolve against DismissibleSheet's content-sized gesture root. The
    // actual height value is computed live from useWindowDimensions() at
    // render time (see the `height` spread where this style is used) —
    // a static Dimensions.get() here would freeze at import and go stale
    // after a rotation / Split View / Stage Manager resize.
  },
  // A bordered pill, not a bare link — matches the card stack's own
  // vocabulary (see salaryBadge/pill) instead of reading as a leftover
  // classifieds-era text link sitting under a stack of bordered cards.
  viewMoreBtn: {
    alignSelf: "center",
    alignItems: "center",
    justifyContent: "center",
    marginTop: 16,
    paddingVertical: 12,
    paddingHorizontal: 20,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: Radii.pill,
  },
  viewMoreText: { fontSize: 13, fontFamily: Fonts.sansBold, color: Colors.ink },
});
