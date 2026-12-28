import { listingText, listingTitle } from "@/utils/listingText";
import { formatPay } from "@/utils/pay";
import { factLabel } from "@/components/jobs/factLabel";

/**
 * Job API Response Types
 * Based on the jobs/pack endpoint response
 */

export interface JobApiSponsor {
  user_id?: number | string;
  name?: string;
  first_name?: string;
  last_name?: string;
  job_title?: string;
  photo_url?: string | null;
  duration?: string | null;
  years_at_company?: number | null;
  can_provide_direct_referral?: boolean;
}

/**
 * Sponsor-authored "BackChannel Insights" attached to sponsored jobs.
 * Returned by `format_job_for_frontend_api` since PR #40 (2026-05-05).
 *
 * Note the lowercase top-level key — this is the only non-UPPERCASE field on
 * `JobApiResponse`. Sub-keys are camelCase per backend spec.
 *
 * The backend omits empty fields entirely (and the whole object if all four
 * are blank), so every property is optional.
 */
export interface JobApiInsights {
  dayToDay?: string;
  teamCulture?: string;
  idealCandidate?: string;
  insiderInsights?: string;
}

export interface JobApiResponse {
  ID: number;
  TITLE: string;
  ORGANIZATION: string;
  DESCRIPTION_TEXT: string;
  DATE_POSTED: string;
  LOCATIONS_DERIVED: string; // JSON string array
  EMPLOYMENT_TYPE: string | null; // JSON string array
  SALARY_RAW: string | null;
  REMOTE_DERIVED: boolean;
  URL: string;
  AI_SALARY_MINVALUE: number | null;
  AI_SALARY_MAXVALUE: number | null;
  AI_SALARY_CURRENCY: string | null;
  AI_EXPERIENCE_LEVEL: string;
  AI_WORK_ARRANGEMENT: string;
  AI_KEY_SKILLS: string; // JSON string array
  AI_JOB_HIGHLIGHTS: string; // JSON string array
  AI_JOB_SUMMARY: string;
  REQUIREMENTS_SUMMARY: string | null;
  CORE_RESPONSIBILITIES: string | null;
  /** Sponsor-authored insights — present on sponsored jobs only. */
  insights?: JobApiInsights;
  relevance_score: number;
  job_type?: "ats" | "sponsored";
  sponsor?: JobApiSponsor | null;
  /**
   * Company logo URL from PR #62's logo pipeline. Resolved server-side
   * (Logo.dev for sponsored / ATS-derived, sponsor-uploaded for manual jobs).
   * Empty string when unresolved — fall back to a generic placeholder.
   */
  LOGO_URL?: string;
}

/**
 * Browse Jobs Response (SILVER_JOBS table)
 * Used by sponsors to browse jobs available for sponsoring
 */
export interface BrowseJobResponse {
  JOB_ID: string;
  TITLE: string;
  ORGANIZATION: string;
  FULL_LOCATION: string;
  DESCRIPTION_TEXT: string;
  EMPLOYMENT_TYPES: string;
  IS_REMOTE: boolean;
  SALARY_ANNUAL_MIN: number | null;
  SALARY_ANNUAL_MAX: number | null;
  SALARY_CURRENCY: string | null;
  EXPERIENCE_LEVEL: string | null;
  SKILLS: string | null;
  DATE_POSTED: string;
  /**
   * Company logo URL from PR #62's logo pipeline. ATS/browse responses use
   * the `ORGANIZATION_LOGO` field name (not LOGO_URL — that's the sponsored
   * naming). Null when the pipeline couldn't resolve it.
   */
  ORGANIZATION_LOGO?: string | null;
  /**
   * Whether a sponsor currently backs this job (§R, shipped 2026-07-21) —
   * lets browse offer the deck's real actions: like when sponsored,
   * waitlist/request when not. Only present for applicant (cross-company)
   * callers; sponsors browsing their own board never get this field.
   */
  IS_SPONSORED?: boolean;
  /**
   * The ATS/silver job id (§R). Applicant callers only. When a row is
   * sponsored, `JOB_ID` is swapped to the LIKEABLE `job_postings` id (pass
   * it straight to POST /api/jobs/like/) — so this field is what the
   * detail screen must use to look up the underlying ATS listing, e.g.
   * GET /api/jobs/silver/<SILVER_JOB_ID>/, regardless of sponsorship.
   */
  SILVER_JOB_ID?: string;
}

/**
 * Browse Jobs API Response Envelope
 */
export interface BrowseJobsApiResponse {
  jobs: BrowseJobResponse[];
  total_count: number;
}

/** A sponsor attached to a job, as rendered in the Job Sponsors card. */
export interface JobSponsor {
  name: string;
  role: string;
  image: string;
  canRefer: boolean;
}

/**
 * Internal Job Posting Interface
 * Used throughout the app for displaying jobs
 */
export interface Job {
  id: string;
  title: string;
  company: string;
  location: string;
  locations: string[]; // All locations
  type: string;
  salary: string;
  salaryMin: number | null;
  salaryMax: number | null;
  salaryCurrency: string | null;
  postedAt: string;
  description: string;
  summary: string;
  skills: string[];
  highlights: string[];
  experienceLevel: string;
  workArrangement: string;
  isRemote: boolean;
  url: string;
  applicationUrl?: string; // Alias for url — used in HomeView for WebView navigation
  requirements?: string; // Raw requirements text (displayed when no skills chips available)
  // Required for UI
  applicants: number;
  /**
   * Unactioned applicant interest (backend PENDING_LIKES_COUNT from
   * /api/jobs/mine/, PR #56) — drives the "N new" pill on the sponsor's
   * My Sponsored cards. Only populated for the sponsor's own jobs.
   */
  pendingApplicants?: number;
  /** ISO timestamps for the sponsor's own roles (/api/jobs/mine/): when the
   * sponsorship started and when it lapses. My Roles shows "posted N days
   * ago" and "Closes Dec 17" from these. */
  createdAt?: string | null;
  expiresAt?: string | null;
  image: string;
  currentSponsors: JobSponsor[];
  // Optional fields for UI
  logo?: string;
  benefits: string[]; // Job benefits/perks
  isSponsored?: boolean;
  /** Legacy — never populated by any fetch path (applicants are fetched
   * separately via getJobApplicantsLikes); kept for shape compatibility. */
  topApplicants?: unknown[];
  requirementsSummary?: string | null;
  coreResponsibilities?: string | null;
  /** Legacy/mock-data field — not emitted by current backend endpoints but
   * still rendered when present ("About the Company" card section). */
  companyDescription?: string;
  relevanceScore?: number;
  sponsorInfo?: {
    name: string;
    role: string;
    image: string;
    yearsAtCompany?: string;
    canRefer: boolean;
    userId?: string | number;
  } | null;
  /**
   * Sponsor-authored insights surfaced on the back of sponsored job cards.
   * Aliased from `JobApiResponse.insights` (lowercase) so the existing render
   * code in HomeView (which looks for `currentData.backchannelInsights`) and
   * the mock-data shape both stay aligned.
   */
  backchannelInsights?: JobApiInsights;
}

/**
 * A list sent as a string: real JSON first, else a Python-style list
 * ("['a', 'b']"). Never swap quotes on valid JSON: one apostrophe
 * ("Coeur d'Alene", "Bachelor's degree") would break the whole list.
 */
function parseStringArray(raw: string | null | undefined): string[] {
  const text = (raw ?? "").trim();
  if (!text) return [];
  try {
    const parsed = JSON.parse(text);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    if (!text.startsWith("[")) return [];
    const items = text.match(/'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"/g) ?? [];
    return items.map((s) => s.slice(1, -1).replace(/\\(.)/g, "$1"));
  }
}

/**
 * Parse locations from JSON string array
 */
export function parseLocations(locationsStr: string): string[] {
  return parseStringArray(locationsStr);
}

/**
 * Parse skills from JSON string array
 */
export function parseSkills(skillsStr: string): string[] {
  return parseStringArray(skillsStr);
}

/**
 * Parse highlights from JSON string array
 */
export function parseHighlights(highlightsStr: string): string[] {
  return parseStringArray(highlightsStr);
}

/**
 * The employment type as a label ("FULL_TIME" → "Full-time"), or "" when
 * the posting doesn't give one: never assume full-time. Several types
 * ("['FULL_TIME', 'CONTRACT']", "[FULL_TIME]" or "FULL_TIME, CONTRACTOR")
 * → the first.
 */
export function parseEmploymentType(typeStr: string | null | undefined): string {
  // Scraped postings can send anything here, whatever the type says.
  if (typeof typeStr !== "string") return "";
  const first = typeStr
    .replace(/[[\]{}"']/g, "")
    .split(",")
    .map((t) => t.trim())
    .find(Boolean);
  if (!first || /^(null|none)$/i.test(first)) return "";
  return factLabel(first);
}

/**
 * "Remote" / "Hybrid" / "On-site" as the posting states it, or "" when it
 * doesn't. The feeds' remote flag is also set for hybrid roles, so on its
 * own it only means "Remote" when the role names no place at all.
 */
export function workArrangementLabel(
  raw: string | null | undefined,
  isRemote: boolean | null | undefined,
  location: string | null | undefined,
): string {
  const text = (raw ?? "").trim();
  if (/^(null|none|unknown)$/i.test(text) || !text) {
    return isRemote && !(location ?? "").trim() ? "Remote" : "";
  }
  if (/hybrid/i.test(text)) return "Hybrid";
  if (/^remote(\s+solely)?$/i.test(text)) return "Remote";
  if (/^(on[\s-]?site|in[\s-]?(office|person))$/i.test(text)) return "On-site";
  return text;
}

/**
 * Format posted date
 */
export function formatPostedDate(dateStr: string): string {
  const date = new Date(dateStr);
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
  const diffDays = Math.floor(diffHours / 24);

  if (diffHours < 1) return "Just now";
  if (diffHours < 24) return `${diffHours}h ago`;
  if (diffDays < 7) return `${diffDays}d ago`;
  if (diffDays < 30) return `${Math.floor(diffDays / 7)}w ago`;

  return date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

/**
 * Transform API response to internal Job format
 */
export function transformJobApiResponse(apiJob: JobApiResponse): Job {
  const locations = parseLocations(apiJob.LOCATIONS_DERIVED);
  const skills = parseSkills(apiJob.AI_KEY_SKILLS);
  const highlights = parseHighlights(apiJob.AI_JOB_HIGHLIGHTS);
  const employmentType = parseEmploymentType(apiJob.EMPLOYMENT_TYPE);

  return {
    id: apiJob.ID.toString(),
    title: listingTitle(apiJob.TITLE),
    company: listingTitle(apiJob.ORGANIZATION),
    // Empty when the posting doesn't say: the card leaves the fact out.
    location: locations[0] || "",
    locations,
    type: employmentType,
    // Empty when the posting gives no pay. SALARY_RAW is the server's own
    // rendering of these same numbers ("$0k - $0k" for zeros), so it adds
    // nothing to fall back on.
    salary: formatPay(
      apiJob.AI_SALARY_MINVALUE,
      apiJob.AI_SALARY_MAXVALUE,
      apiJob.AI_SALARY_CURRENCY,
    ),
    salaryMin: apiJob.AI_SALARY_MINVALUE,
    salaryMax: apiJob.AI_SALARY_MAXVALUE,
    salaryCurrency: apiJob.AI_SALARY_CURRENCY,
    postedAt: formatPostedDate(apiJob.DATE_POSTED),
    description: listingText(apiJob.DESCRIPTION_TEXT),
    summary: listingText(apiJob.AI_JOB_SUMMARY),
    skills,
    highlights,
    experienceLevel: apiJob.AI_EXPERIENCE_LEVEL,
    workArrangement: workArrangementLabel(
      apiJob.AI_WORK_ARRANGEMENT,
      apiJob.REMOTE_DERIVED,
      locations[0],
    ),
    isRemote: apiJob.REMOTE_DERIVED,
    url: apiJob.URL,
    // Default values for UI
    applicants: 0,
    // PR #62 — company logo resolved server-side. Empty string falls through
    // to the consumer's placeholder logic (HomeView shows a company-initial
    // chip when image is empty).
    image: apiJob.LOGO_URL || "",
    benefits: highlights,
    currentSponsors: [],
    isSponsored: apiJob.job_type === "sponsored",
    topApplicants: [],
    // PR #24 relevance scoring + content fields
    requirementsSummary: listingText(apiJob.REQUIREMENTS_SUMMARY) || null,
    coreResponsibilities: listingText(apiJob.CORE_RESPONSIBILITIES) || null,
    relevanceScore: apiJob.relevance_score ?? 0,
    // PR #40 sponsor-authored insights — backend already drops empty
    // sub-fields and omits the object when all four are blank, so we just
    // pass it through. We coerce to undefined when the object is missing
    // *or* when every field happens to be empty (defensive — shouldn't
    // normally happen given backend's filter).
    backchannelInsights: (() => {
      const ins = apiJob.insights;
      if (!ins) return undefined;
      const hasAny =
        ins.dayToDay ||
        ins.teamCulture ||
        ins.idealCandidate ||
        ins.insiderInsights;
      return hasAny ? ins : undefined;
    })(),
    // Add applicationUrl for HomeView compatibility
    applicationUrl: apiJob.URL,
    // Sponsor info — present when job_type === "sponsored"
    sponsorInfo: apiJob.sponsor
      ? {
          userId: apiJob.sponsor.user_id,
          name:
            // From the parts first: the server's joined name says "Maya
            // None" for someone without a last name.
            [apiJob.sponsor.first_name, apiJob.sponsor.last_name]
              .filter(Boolean)
              .join(" ") ||
            (apiJob.sponsor.name || "").replace(/\s*\bNone\b/g, "").trim() ||
            "Sponsor",
          role: apiJob.sponsor.job_title || "",
          image: apiJob.sponsor.photo_url || "",
          yearsAtCompany:
            apiJob.sponsor.duration ||
            (apiJob.sponsor.years_at_company != null
              ? `${apiJob.sponsor.years_at_company} ${apiJob.sponsor.years_at_company === 1 ? "year" : "years"}`
              : undefined),
          canRefer: apiJob.sponsor.can_provide_direct_referral ?? false,
        }
      : null,
  };
}
