import { trackApiError } from "@/lib/analytics/mixpanel";
import { toApiError } from "@/lib/apiError";
import {
  sendRequest,
  toFriendlyNetworkError,
  type RequestResult,
} from "@/lib/uploadRequest";
import { captureApiServerError, logBreadcrumb, Sentry } from "@/lib/sentry";
import { useAuthStore } from "@/stores/useAuthStore";
import type { BrowseJobResponse, JobApiResponse } from "@/types/jobs";
import type { ProfilePackRow } from "@/types/profiles";
import { API_BASE_URL } from "@/constants/config";

export { API_BASE_URL };

/**
 * WebSocket origin derived from API_BASE_URL (https→wss, http→ws) so the
 * chat/inbox sockets in MessagesView follow the same env-configured host as
 * every REST call instead of a second hardcoded copy of the production URL.
 */
export const WS_BASE_URL = API_BASE_URL.replace(/^http/, "ws");

/**
 * Default timeout for every request that doesn't supply its own
 * AbortSignal (see ApiClient.request) — generous enough for normal mobile
 * network variance and a cold backend query, but bounded so a genuinely
 * stalled request fails visibly instead of hanging indefinitely.
 */
const DEFAULT_REQUEST_TIMEOUT_MS = 30_000;

/** The server's own deadline is 95s. Giving up before it does means telling
 * someone their role failed while it's still being created. */
const CREATE_JOB_TIMEOUT_MS = 100_000;

/** The most rows any list endpoint returns in one call (the default is 20). */
const MAX_LIST_LIMIT = 200;

type ApiRequestInit = RequestInit & {
  /** Overrides DEFAULT_REQUEST_TIMEOUT_MS; ignored with a caller's signal. */
  timeoutMs?: number;
};

/**
 * 🌐 API Client with automatic auth header injection
 */
class ApiClient {
  private baseUrl: string;
  private isRefreshing = false;

  /**
   * Queue of requests that arrived while a token refresh was already in
   * progress.  Each entry holds the resolve/reject of a Promise that will be
   * settled once the single in-flight refresh completes (or fails), so every
   * waiting request is replayed with the new token rather than being dropped
   * or causing a second refresh call.
   */
  private refreshQueue: Array<{
    resolve: (newToken: string) => void;
    reject: (err: Error) => void;
  }> = [];

  constructor(baseUrl: string) {
    this.baseUrl = baseUrl;
  }

  /**
   * Observability for FINAL request failures (a 401 that gets retried after
   * a token refresh is not final and isn't reported). One choke point for
   * every REST call in the app:
   *  - breadcrumb → shows on the timeline of any later Sentry crash
   *  - Mixpanel "API Error" → failure-rate charts per endpoint
   *  - Sentry event for 5xx only → server bugs page the dashboard; 4xx are
   *    expected client outcomes (validation, wrong password) and stay out
   * The endpoint is scrubbed of query strings before leaving the device —
   * some carry tokens (e.g. WebSocket-style ?token=) and none are needed
   * for grouping.
   */
  private reportRequestFailure(
    method: string,
    endpoint: string,
    statusOrReason: number | string,
    serverMessage?: string,
  ) {
    try {
      const cleanEndpoint = endpoint.split("?")[0];
      logBreadcrumb(
        `API ${statusOrReason}: ${method} ${cleanEndpoint}`,
        { status: String(statusOrReason) },
        "api",
      );
      trackApiError({
        endpoint: cleanEndpoint,
        statusOrReason: String(statusOrReason),
      });
      if (typeof statusOrReason === "number" && statusOrReason >= 500) {
        captureApiServerError(
          method,
          cleanEndpoint,
          statusOrReason,
          serverMessage,
        );
      }
    } catch {
      // Observability must never break the request path.
    }
  }

  /**
   * `jsonContentType: false` is for multipart bodies — fetch must set the
   * Content-Type itself (with the form boundary), so we only attach auth.
   */
  private getAuthHeaders(jsonContentType = true): HeadersInit {
    const token = useAuthStore.getState().accessToken;
    return {
      ...(jsonContentType ? { "Content-Type": "application/json" } : {}),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...this.getActiveRoleHeader(),
    };
  }

  /**
   * Which side of the account this request is for (docs/DUAL_SIDES.md).
   * An account can hold a sponsor side and a job-search side, so the
   * server can no longer infer the role from the user alone. A backend
   * that predates dual sides ignores the header.
   */
  private getActiveRoleHeader(): Record<string, string> {
    const role = useAuthStore.getState().role;
    return role ? { "X-Active-Role": role } : {};
  }

  /** Park a request until the in-progress refresh resolves. */
  private waitForRefresh(): Promise<string> {
    return new Promise((resolve, reject) => {
      this.refreshQueue.push({ resolve, reject });
    });
  }

  /** Replay all queued requests with the freshly issued access token. */
  private drainRefreshQueue(newToken: string) {
    this.refreshQueue.forEach(({ resolve }) => resolve(newToken));
    this.refreshQueue = [];
  }

  /** Reject all queued requests when the refresh has permanently failed. */
  private rejectRefreshQueue(err: Error) {
    this.refreshQueue.forEach(({ reject }) => reject(err));
    this.refreshQueue = [];
  }

  /**
   * Core fetch wrapper with automatic auth-header injection and transparent
   * token-refresh on 401 responses.
   *
   * Concurrency guarantee: if multiple requests receive a 401 simultaneously,
   * only the first one triggers a refresh.  The rest are queued and replayed
   * with the new token once the single refresh call resolves, so we never make
   * redundant refresh requests and no caller is silently dropped.
   */
  /**
   * Resolves the AbortSignal to use for a fetch(): the caller's own signal
   * if it supplied one, otherwise a fresh default-timeout controller. A few
   * endpoints (résumé upload/classify) need much longer, carefully-tuned
   * budgets and manage their own abort/recovery logic — passing their own
   * signal opts them out of this default rather than competing with it.
   * Without this, the large majority of endpoints (get/patch/put/delete,
   * nearly every call in the app) had no timeout at all and would hang on
   * whatever the OS's own TCP timeout happens to be if the server stalled —
   * no error, no Sentry report, the UI's loading state never resolving.
   * `cleanup()` must run once the request settles either way (success,
   * HTTP error, or thrown error) so a completed request's timer doesn't
   * fire late and do nothing, or leak.
   */
  private resolveRequestSignal(
    existingSignal: AbortSignal | null | undefined,
    timeoutMs = DEFAULT_REQUEST_TIMEOUT_MS,
  ): {
    signal: AbortSignal | undefined;
    usingDefaultTimeout: boolean;
    cleanup: () => void;
  } {
    if (existingSignal) {
      return { signal: existingSignal, usingDefaultTimeout: false, cleanup: () => {} };
    }
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
    return {
      signal: controller.signal,
      usingDefaultTimeout: true,
      cleanup: () => clearTimeout(timeoutId),
    };
  }

  private async request<T>(
    endpoint: string,
    options: ApiRequestInit = {},
    skipAuth = false,
    jsonContentType = true,
  ): Promise<T> {
    const url = `${this.baseUrl}${endpoint}`;
    const { timeoutMs, ...init } = options;
    const { signal, usingDefaultTimeout, cleanup } = this.resolveRequestSignal(
      options.signal,
      timeoutMs,
    );

    const config: RequestInit = {
      ...init,
      signal,
      headers: {
        ...options.headers,
        ...(skipAuth
          ? jsonContentType
            ? { "Content-Type": "application/json" }
            : {}
          : this.getAuthHeaders(jsonContentType)),
      },
    };

    let response: RequestResult;
    try {
      response = await sendRequest(url, config);
    } catch (err) {
      // Network-level failure (offline, DNS, TLS) — never reached the
      // server. Recorded as "network" (breadcrumb + Mixpanel), not a Sentry
      // event: offline is a normal mobile condition and would flood.
      // "timeout" is its own category (not lumped into "aborted") so a
      // genuinely slow backend shows up distinctly from a user/caller
      // deliberately cancelling a request — an AbortError can only mean
      // OUR timeout fired when we're the ones who created the controller
      // (usingDefaultTimeout); a caller-supplied signal aborting is a
      // real cancellation, unrelated to this default.
      const isAbort = err instanceof Error && err.name === "AbortError";
      this.reportRequestFailure(
        options.method ?? "GET",
        endpoint,
        isAbort ? (usingDefaultTimeout ? "timeout" : "aborted") : "network",
      );
      throw toFriendlyNetworkError(err, isAbort && usingDefaultTimeout);
    } finally {
      cleanup();
    }

    // ── 401 Unauthorized ─────────────────────────────────────────────────────
    if (
      response.status === 401 &&
      !skipAuth &&
      !endpoint.includes("/token/refresh/")
    ) {
      // A refresh is already in flight — queue this request and wait.
      if (this.isRefreshing) {
        const newToken = await this.waitForRefresh();
        return this.retryWithToken<T>(url, options, newToken, jsonContentType);
      }

      // This is the first request to see the 401; it owns the refresh.
      this.isRefreshing = true;
      try {
        const refreshed = await useAuthStore.getState().refreshAccessToken();
        if (refreshed) {
          const newToken = useAuthStore.getState().accessToken!;
          this.drainRefreshQueue(newToken);
          return this.retryWithToken<T>(url, options, newToken, jsonContentType);
        } else {
          // refreshAccessToken only clears auth (isAuthenticated -> false)
          // when the refresh token itself was genuinely rejected (401/403)
          // — a real expiry. It can also fail transiently (offline, a 5xx
          // from the refresh endpoint) while deliberately leaving auth
          // intact for a later retry; checking isAuthenticated here is what
          // tells these two apart, since refreshAccessToken's own boolean
          // return doesn't distinguish them. Conflating them used to mean
          // a plain network blip during a refresh showed the same "Session
          // expired, please log in again" as an actual logout.
          const sessionActuallyExpired =
            !useAuthStore.getState().isAuthenticated;
          // Deliberately not "check your connection" — this branch also
          // covers a 5xx or malformed response FROM the refresh endpoint
          // itself, where connectivity is fine and blaming it would be
          // wrong. Note this is a per-request message only: a refresh
          // endpoint that stays down indefinitely has no eventual timeout/
          // retry-budget-then-actually-log-out here — every call just fails
          // with this same message. Deferred: that needs a real backoff/
          // budget design, not a quick fix bolted on here.
          const err = new Error(
            sessionActuallyExpired
              ? "Session expired. Please log in again."
              : "We couldn't refresh your session right now. Please try again in a moment.",
          );
          this.rejectRefreshQueue(err);
          throw err;
        }
      } finally {
        this.isRefreshing = false;
      }
    }
    // ─────────────────────────────────────────────────────────────────────────

    if (!response.ok) {
      const rawText = await response.text().catch(() => "");
      console.warn(
        `[API ${response.status}] ${endpoint}`,
        rawText.slice(0, 500),
      );
      const { raw, error } = toApiError(response.status, rawText);
      this.reportRequestFailure(
        options.method ?? "GET",
        endpoint,
        response.status,
        raw,
      );
      throw error;
    }

    return response.json();
  }

  /** Retry a request using an explicit Bearer token (called after a refresh). */
  private async retryWithToken<T>(
    url: string,
    options: ApiRequestInit,
    token: string,
    jsonContentType = true,
  ): Promise<T> {
    // Same default-timeout treatment as request() — this fetch() call was
    // previously unguarded even when the ORIGINAL call had gone through
    // the default-timeout path, since retryConfig is rebuilt from the raw
    // `options` here, not from request()'s own local config.
    const { timeoutMs, ...init } = options;
    const { signal, usingDefaultTimeout, cleanup } = this.resolveRequestSignal(
      options.signal,
      timeoutMs,
    );
    const retryConfig: RequestInit = {
      ...init,
      signal,
      headers: {
        ...options.headers,
        ...(jsonContentType ? { "Content-Type": "application/json" } : {}),
        Authorization: `Bearer ${token}`,
        ...this.getActiveRoleHeader(),
      },
    };
    const endpointForReporting = url.replace(this.baseUrl, "");
    let retryResponse: RequestResult;
    try {
      retryResponse = await sendRequest(url, retryConfig);
    } catch (err) {
      // Previously uncaught here — a network failure on the post-refresh
      // retry propagated silently uncounted, unlike the same failure on
      // the primary request path.
      const isAbort = err instanceof Error && err.name === "AbortError";
      this.reportRequestFailure(
        options.method ?? "GET",
        endpointForReporting,
        isAbort ? (usingDefaultTimeout ? "timeout" : "aborted") : "network",
      );
      throw toFriendlyNetworkError(err, isAbort && usingDefaultTimeout);
    } finally {
      cleanup();
    }
    if (!retryResponse.ok) {
      const rawText = await retryResponse.text().catch(() => "");
      console.warn(
        `[API retry ${retryResponse.status}] ${url}`,
        rawText.slice(0, 500),
      );
      const { raw, error } = toApiError(retryResponse.status, rawText);
      // This is the post-refresh retry, so the failure is final. Strip the
      // base URL so grouping matches the primary path's endpoint format.
      this.reportRequestFailure(
        options.method ?? "GET",
        endpointForReporting,
        retryResponse.status,
        raw,
      );
      throw error;
    }
    return retryResponse.json();
  }

  /**
   * GET request
   * Pass an AbortSignal to opt out of (or extend) the client's blanket
   * default timeout — see DEFAULT_REQUEST_TIMEOUT_MS — for a call that's
   * expected to run long (e.g. the onboarding résumé pipeline's polling).
   */
  async get<T>(
    endpoint: string,
    skipAuth = false,
    signal?: AbortSignal,
  ): Promise<T> {
    return this.request<T>(endpoint, { method: "GET", signal }, skipAuth);
  }

  /**
   * POST request
   * Pass an AbortSignal to cancel in-flight requests (e.g. user hits Cancel).
   */
  async post<T>(
    endpoint: string,
    data?: unknown,
    skipAuth = false,
    signal?: AbortSignal,
    timeoutMs?: number,
  ): Promise<T> {
    return this.request<T>(
      endpoint,
      {
        method: "POST",
        body: data ? JSON.stringify(data) : undefined,
        signal,
        timeoutMs,
      },
      skipAuth,
    );
  }

  /**
   * PUT request
   */
  async put<T>(endpoint: string, data?: unknown): Promise<T> {
    return this.request<T>(endpoint, {
      method: "PUT",
      body: data ? JSON.stringify(data) : undefined,
    });
  }

  /**
   * PATCH request
   */
  async patch<T>(endpoint: string, data?: unknown): Promise<T> {
    return this.request<T>(endpoint, {
      method: "PATCH",
      body: data ? JSON.stringify(data) : undefined,
    });
  }

  /**
   * DELETE request
   *
   * Most DELETE endpoints take no body, but a few (e.g. unsponsor-job, which
   * captures an optional `reason` payload) accept JSON — passing `data` here
   * serializes it the same way POST/PUT/PATCH do.
   */
  async delete<T>(endpoint: string, data?: unknown): Promise<T> {
    return this.request<T>(endpoint, {
      method: "DELETE",
      body: data ? JSON.stringify(data) : undefined,
    });
  }

  /**
   * Multipart POST (file/image uploads).
   *
   * No Content-Type header is set: the request derives multipart/form-data
   * with the correct boundary from the FormData body. sendRequest routes
   * these through XMLHttpRequest (see lib/uploadRequest.ts). Goes through the same
   * request() pipeline as JSON calls, so uploads get the 401
   * refresh-and-retry behavior instead of failing on an expired token
   * (they previously bypassed ApiClient with a raw fetch and did exactly
   * that).
   */
  async postMultipart<T>(
    endpoint: string,
    formData: FormData,
    signal?: AbortSignal,
  ): Promise<T> {
    return this.request<T>(
      endpoint,
      { method: "POST", body: formData, signal },
      false,
      false,
    );
  }
}

/**
 * 📦 Export singleton instance
 */
export const api = new ApiClient(API_BASE_URL);

/**
 * 💼 Fetch Jobs Pack
 * Retrieves a curated pack of job listings
 */
export async function fetchJobsPack(): Promise<JobApiResponse[]> {
  const response = await api.get<{
    jobs: JobApiResponse[];
    total_count: number;
  }>("/api/jobs/pack/");
  // Jobs are ranked by relevance_score (skills 40%, experience 20%, role 20%, location 10%, recency 10%)
  // relevance_score is a 0-100 float on every card (ATS and sponsored) when the applicant
  // has a profile, and omitted otherwise. Also: REQUIREMENTS_SUMMARY, CORE_RESPONSIBILITIES (string|null)
  return response.jobs;
}

/**
 * � Browse Jobs (Sponsor)
 * Browse available ATS jobs (SILVER_JOBS) for sponsoring
 * Optional filters: title, location, remote, limit, company.
 *
 * `company` lets a sponsor browse roles at any company in their
 * `COMPANIES_CAN_REFER_TO` list (not just their own employer). Once
 * BACKEND_CHANGES_NEEDED.md §6 ships, the backend will validate the
 * requested company is in the sponsor's refer-list before filtering. Until
 * then the parameter is silently ignored and the backend falls back to
 * `sponsor_profiles.COMPANY` — sending it is harmless.
 */
/**
 * Role-aware (§R, shipped 2026-07-21): sponsors get their own company's
 * listings unchanged; any other authenticated caller (applicants) gets a
 * cross-company browse where `title` matches title, organization, OR
 * skills. `offset` is real server-side pagination — combine with `limit`
 * for "load the next page" rather than refetching a larger window.
 */
export async function browseJobs(filters?: {
  title?: string;
  location?: string;
  remote?: boolean;
  limit?: number;
  offset?: number;
}): Promise<{
  jobs: BrowseJobResponse[];
  total_count: number;
  limit?: number;
  offset?: number;
}> {
  const params = new URLSearchParams();
  if (filters?.title) params.append("title", filters.title);
  if (filters?.location) params.append("location", filters.location);
  if (filters?.remote !== undefined)
    params.append("remote", String(filters.remote));
  if (filters?.limit) params.append("limit", String(filters.limit));
  if (filters?.offset) params.append("offset", String(filters.offset));

  const queryString = params.toString();
  const endpoint = queryString
    ? `/api/jobs/browse/?${queryString}`
    : "/api/jobs/browse/";

  return api.get<{
    jobs: BrowseJobResponse[];
    total_count: number;
    limit?: number;
    offset?: number;
  }>(endpoint);
}

/**
 * 📋 List Sponsored Jobs (any authenticated role)
 * GET /api/jobs/ — active JOB_POSTINGS rows with FULL detail columns
 * (description, salary, skills, benefits, responsibilities, insights, URL),
 * filterable by title/company. There's no single-job detail endpoint for
 * applicants, so consumers that need one job's detail (e.g. the interested-
 * sponsor "wants you for" modal) fetch a narrow title+company filter and
 * match JOB_ID client-side.
 *
 * Uppercase keys from the Postgres adapter; KEY_SKILLS/BENEFITS may arrive
 * as JSON-encoded strings (JSONB→TEXT cast) — parse tolerantly.
 */
export interface SponsoredJobRow {
  JOB_ID: string;
  SPONSOR_ID?: string;
  TITLE: string | null;
  COMPANY: string | null;
  LOCATION: string | null;
  DESCRIPTION: string | null;
  SALARY_MIN: number | null;
  SALARY_MAX: number | null;
  SALARY_CURRENCY: string | null;
  REQUIREMENTS?: string | null;
  EXPERIENCE_LEVEL: string | null;
  EMPLOYMENT_TYPE?: string | null;
  REMOTE_OPTION?: boolean | null;
  URL?: string | null;
  KEY_SKILLS?: string | string[] | null;
  BENEFITS?: string | string[] | null;
  RESPONSIBILITIES?: string | null;
  WORK_ARRANGEMENT?: string | null;
}

export async function getSponsoredJobs(filters?: {
  title?: string;
  company?: string;
  location?: string;
  limit?: number;
}): Promise<{ jobs: SponsoredJobRow[]; total_count: number }> {
  const params = new URLSearchParams();
  if (filters?.title) params.append("title", filters.title);
  if (filters?.company) params.append("company", filters.company);
  if (filters?.location) params.append("location", filters.location);
  if (filters?.limit) params.append("limit", String(filters.limit));
  const queryString = params.toString();
  return api.get(queryString ? `/api/jobs/?${queryString}` : "/api/jobs/");
}

/**
 * 🔍 Get Job Detail (Silver Job)
 * Retrieves full details for a single ATS/silver job by ID.
 * Used by the sponsor-request flow so a sponsor can review the role
 * before agreeing to sponsor.
 * Uses GET /api/jobs/silver/<job_id>/
 */
export interface SilverJobDetail {
  JOB_ID?: string;
  TITLE?: string;
  ORGANIZATION?: string;
  /** PR #62 — server-resolved company logo; either casing may surface. */
  organization_logo?: string | null;
  ORGANIZATION_LOGO?: string | null;
  FULL_LOCATION?: string | null;
  IS_REMOTE?: boolean;
  WORK_ARRANGEMENT?: string | null;
  SALARY_ANNUAL_MIN?: number | null;
  SALARY_ANNUAL_MAX?: number | null;
  SALARY_CURRENCY?: string | null;
  EXPERIENCE_LEVEL?: string | null;
  EMPLOYMENT_TYPES?: string | null;
  SKILLS?: string | null;
  DESCRIPTION_TEXT?: string | null;
}

/** What the endpoint really sends: lowercase, under the feed's old names,
 * unlike every other jobs endpoint. */
interface SilverJobDetailWire {
  id?: string;
  title?: string | null;
  organization?: string | null;
  organization_logo?: string | null;
  locations_derived?: string | null;
  remote_derived?: boolean | null;
  ai_work_arrangement?: string | null;
  ai_salary_minvalue?: number | null;
  ai_salary_maxvalue?: number | null;
  ai_salary_currency?: string | null;
  ai_experience_level?: string | null;
  employment_type?: string | null;
  ai_key_skills?: string | null;
  description_text?: string | null;
}

export async function getJobDetail(jobId: string): Promise<SilverJobDetail> {
  const raw = await api.get<SilverJobDetailWire & SilverJobDetail>(
    `/api/jobs/silver/${jobId}/`,
  );
  // Uppercase keys win if the server is ever brought in line with the rest.
  return {
    JOB_ID: raw.JOB_ID ?? raw.id,
    TITLE: raw.TITLE ?? raw.title ?? undefined,
    ORGANIZATION: raw.ORGANIZATION ?? raw.organization ?? undefined,
    ORGANIZATION_LOGO: raw.ORGANIZATION_LOGO ?? raw.organization_logo,
    FULL_LOCATION: raw.FULL_LOCATION ?? raw.locations_derived,
    IS_REMOTE: raw.IS_REMOTE ?? raw.remote_derived ?? undefined,
    WORK_ARRANGEMENT: raw.WORK_ARRANGEMENT ?? raw.ai_work_arrangement,
    SALARY_ANNUAL_MIN: raw.SALARY_ANNUAL_MIN ?? raw.ai_salary_minvalue,
    SALARY_ANNUAL_MAX: raw.SALARY_ANNUAL_MAX ?? raw.ai_salary_maxvalue,
    SALARY_CURRENCY: raw.SALARY_CURRENCY ?? raw.ai_salary_currency,
    EXPERIENCE_LEVEL: raw.EXPERIENCE_LEVEL ?? raw.ai_experience_level,
    EMPLOYMENT_TYPES: raw.EMPLOYMENT_TYPES ?? raw.employment_type,
    SKILLS: raw.SKILLS ?? raw.ai_key_skills,
    DESCRIPTION_TEXT: raw.DESCRIPTION_TEXT ?? raw.description_text,
  };
}

export interface AtsOrganization {
  organization: string;
  job_count: number;
  logo_url?: string | null;
}

/** Raw wire shape of one row from GET /api/ats/organizations/ — UPPERCASE,
 * matching every other list endpoint's Postgres-adapter convention. */
interface AtsOrganizationRaw {
  ORGANIZATION: string;
  JOB_COUNT: number;
  ORGANIZATION_LOGO?: string | null;
}

/**
 * 🏢 Search ATS organizations (canonical company names)
 *
 * Powers (a) the company autocomplete at sponsor signup — so the chosen
 * company is GUARANTEED to match the ATS `ORGANIZATION` strings the browse
 * filter uses — and (b) the "did you mean…" suggestions when a sponsor's
 * job board comes back empty (likely a typo / naming mismatch).
 *
 * Backend contract (docs/BACKEND_CHANGES_NEEDED.md §G, shipped 2026-07-21):
 *   GET /api/ats/organizations/?q=<text>&limit=<n>
 *   → { organizations: [{ ORGANIZATION, JOB_COUNT, ORGANIZATION_LOGO }] }
 * Substring (ILIKE) + trigram-fuzzy matches combined server-side, ranked
 * prefix → similarity → job count, so misspellings ("snowflke") still
 * surface for "did you mean". The wire shape is UPPERCASE (same adapter
 * convention as every other list endpoint) — mapped to this module's
 * lowercase `AtsOrganization` below so callers don't need to know that.
 *
 * Returns `null` when the endpoint isn't available (network/5xx), so
 * callers can gracefully fall back to plain free-text entry. An empty array
 * means "endpoint works, no matches".
 */
export async function searchAtsOrganizations(
  query: string,
  limit = 20,
): Promise<AtsOrganization[] | null> {
  const q = query.trim();
  if (!q) return [];
  const params = new URLSearchParams({ q, limit: String(limit) });
  try {
    const res = await api.get<
      { organizations?: AtsOrganizationRaw[] } | AtsOrganizationRaw[]
    >(`/api/ats/organizations/?${params.toString()}`);
    const arr = Array.isArray(res) ? res : res.organizations || [];
    return arr
      .filter((o): o is AtsOrganizationRaw => !!o && !!o.ORGANIZATION)
      .map((o) => ({
        organization: o.ORGANIZATION,
        job_count: o.JOB_COUNT ?? 0,
        logo_url: o.ORGANIZATION_LOGO ?? null,
      }));
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    // Treat any failure (network, 5xx) as "unavailable" so signup/browse
    // keep working as free text rather than throwing.
    console.warn("[api] searchAtsOrganizations unavailable:", msg);
    return null;
  }
}

/**
 * ⚡ Sponsor a Job
 * Sponsor an ATS job (creates a JOB_POSTINGS entry)
 *
 * Body:
 * - relationship: string (e.g. "Hiring Manager", "Recruiter")
 * - canRefer: boolean
 * - insights: { dayToDay, teamCulture, idealCandidate, insiderInsights }
 */
export async function sponsorJob(
  jobId: string,
  data: {
    relationship?: string;
    canRefer?: boolean;
    insights?: {
      dayToDay?: string;
      teamCulture?: string;
      idealCandidate?: string;
      insiderInsights?: string;
    };
  },
): Promise<{
  job_id: string;
  title: string;
  company: string;
  message: string;
  relationship?: string;
  can_refer: boolean;
  expires_at: string;
}> {
  return api.post(`/api/jobs/${jobId}/sponsor/`, data);
}

/**
 * 📋 Get My Jobs (Sponsor)
 * Return all jobs owned by the authenticated sponsor (active and inactive)
 * Uses GET /api/jobs/mine/
 */
/** A single row from GET /api/jobs/mine/ — a job the authenticated sponsor owns. */
export interface MyJobRow {
  JOB_ID: string;
  SPONSOR_ID: string;
  TITLE: string;
  COMPANY: string;
  LOCATION: string;
  DESCRIPTION: string;
  SALARY_MIN: number | null;
  SALARY_MAX: number | null;
  SALARY_CURRENCY: string | null;
  REQUIREMENTS: string;
  EXPERIENCE_LEVEL: string | null;
  EMPLOYMENT_TYPE: string | null;
  REMOTE_OPTION: boolean;
  CREATED_AT: string;
  EXPIRES_AT: string;
  IS_ACTIVE: boolean;
  RELATIONSHIP: string | null;
  CAN_REFER: boolean;
  LOGO_URL: string | null;
  LIKES_COUNT: number; // applicants who have liked this job (ACTIVE | MATCHED)
  // PR #56 — pending-only "needs your attention" count. Use this (not the
  // broader LIKES_COUNT) for the HomeView role-switcher badge so the
  // number reflects unactioned interest, not lifetime activity.
  PENDING_LIKES_COUNT: number;
  REFERENCE_JOB_ID?: string | null;
  /** The role's own skills list (JSON). REQUIREMENTS is prose. */
  KEY_SKILLS?: string | string[] | null;
  /** "Remote" | "Hybrid" | "On-site" as posted; REMOTE_OPTION is also set
   * for hybrid roles. */
  WORK_ARRANGEMENT?: string | null;
  /** The posting the role came from. */
  URL?: string | null;
  /** JSON list. */
  BENEFITS?: string | string[] | null;
  RESPONSIBILITIES?: string | null;
}

export async function getMyJobs(): Promise<{
  jobs: MyJobRow[];
  total_count: number;
}> {
  // The server returns 20 by default, which hid the rest.
  return api.get(`/api/jobs/mine/?limit=${MAX_LIST_LIMIT}`);
}

// ============================================================
// ⏳ WAITLIST ENDPOINTS
// ============================================================

/**
 * ⏳ Join Job Waitlist
 * Add the authenticated user to the waitlist for an ATS job
 * Uses POST /api/jobs/waitlist/
 *
 * When a sponsor eventually sponsors that job, waitlisted users are
 * automatically notified and is_now_sponsored / sponsored_job_id will be
 * populated in GET /api/jobs/waitlist/mine/
 */
export async function joinWaitlist(jobId: string): Promise<{
  waitlist_id: string;
  user_id: string;
  job_id: string;
  status: "ACTIVE";
  message: string;
}> {
  return api.post("/api/jobs/waitlist/", { job_id: jobId });
}

/**
 * ⏳ Get Waitlisted Jobs
 * Return all jobs the authenticated user has waitlisted, with live sponsorship
 * status. If is_now_sponsored is true the job has been picked up by a sponsor
 * and sponsored_job_id holds the new sponsored job UUID to deep-link into.
 * Uses GET /api/jobs/waitlist/mine/
 */
export async function getWaitlistedJobs(): Promise<{
  jobs: Array<{
    waitlist_id: string;
    job_id: string;
    status: string;
    waitlisted_at: string;
    title: string;
    organization: string;
    location: string;
    employment_type: string | null;
    is_remote: boolean;
    experience_level: string | null;
    is_now_sponsored: boolean;
    sponsored_job_id: string | null;
    /**
     * Optional pass-through for the PR #62 logo pipeline — backend doesn't
     * currently SELECT this on the waitlist query, but typing it as
     * optional lets the UI light up automatically once it does.
     */
    organization_logo?: string | null;
  }>;
  total_count: number;
}> {
  return api.get(`/api/jobs/waitlist/mine/?limit=${MAX_LIST_LIMIT}`);
}

/**
 * 👥 Fetch Profiles Pack (Sponsor)
 * Get a pack of applicant profiles for a sponsor's job
 * Required: job_id query parameter
 */
export async function fetchProfilesPack(jobId?: string): Promise<{
  profiles: ProfilePackRow[];
  total_count: number;
}> {
  const url = jobId
    ? `/api/profiles/pack/?job_id=${jobId}`
    : `/api/profiles/pack/`;
  return api.get<{ profiles: ProfilePackRow[]; total_count: number }>(url);
}

/**
 * 🚪 Logout
 * Invalidate current session on backend. The backend only blacklists the
 * refresh token and deactivates the push token when they're actually in
 * the body — posting with nothing (as this did) was a server-side no-op.
 */
export async function logout(opts?: {
  refreshToken?: string | null;
  deviceToken?: string | null;
}): Promise<void> {
  await api.post<void>("/api/logout/", {
    ...(opts?.refreshToken ? { refresh_token: opts.refreshToken } : {}),
    ...(opts?.deviceToken ? { device_token: opts.deviceToken } : {}),
  });
}

/**
 * ❤️ Like a Job (Applicant swipe right)
 * Record applicant's interest in a job
 */
export async function likeJob(jobId: string): Promise<{
  like_id: string;
  matched: boolean;
  message: string;
}> {
  return api.post(`/api/jobs/like/`, { job_id: jobId });
}

/**
 * 📋 Get Liked Jobs (Applicant)
 * Get list of jobs the applicant has liked
 */
export async function getLikedJobs(): Promise<
  Array<{
    LIKE_ID: string;
    liked_at: string;
    NOTES: string | null;
    STATUS: string;
    JOB_ID: string;
    TITLE: string;
    COMPANY: string;
    LOCATION: string | null;
    REMOTE_OPTION: boolean;
    SALARY_MIN: number | null;
    SALARY_MAX: number | null;
    SALARY_CURRENCY: string | null;
    EXPERIENCE_LEVEL: string | null;
    DESCRIPTION: string | null;
    // ATS-enriched fields (PR #41). KEY_SKILLS/BENEFITS arrive as JSON strings
    // when sourced from silver_jobs (JSONB::TEXT cast); already-arrays otherwise.
    KEY_SKILLS: string | string[] | null;
    BENEFITS: string | string[] | null;
    RESPONSIBILITIES: string | null;
    WORK_ARRANGEMENT: string | null;
    SPONSOR_FIRST_NAME: string | null;
    SPONSOR_LAST_NAME: string | null;
    SPONSOR_PHOTO_URL: string | null;
    SPONSOR_JOB_TITLE: string | null;
  }>
> {
  return api.get(`/api/likes/jobs/`);
}

/**
 * 💙 Get Interested Sponsors (Applicant)
 * Get sponsors who have liked this applicant's profile but have not yet matched.
 * One-sided interest from sponsor side — the applicant can "like back" to match.
 * Backend endpoint: GET /api/likes/profiles/received/
 */
export async function getInterestedSponsors(): Promise<
  Array<{
    LIKE_ID: string;
    LIKED_AT: string;
    SPONSOR_USER_ID: string;
    SPONSOR_FIRST_NAME: string;
    SPONSOR_LAST_NAME: string;
    SPONSOR_PHOTO_URL: string | null;
    SPONSOR_JOB_TITLE: string | null;
    SPONSOR_COMPANY: string | null;
    // JOB_ID is the role the sponsor liked the applicant FOR (sponsors can
    // toggle which sponsored role the deck represents via the job-switcher
    // on HomeView). JOB_TITLE/JOB_COMPANY arrive once BACKEND_CHANGES_NEEDED.md
    // §4 ships — until then they may be missing.
    JOB_ID?: string;
    JOB_TITLE?: string | null;
    JOB_COMPANY?: string | null;
  }>
> {
  return api.get("/api/likes/profiles/received/");
}

/**
 * 💚 Like Back an Interested Sponsor (Applicant)
 * The applicant accepts a sponsor's one-sided interest, which creates a
 * mutual match (the backend resolves which of the sponsor's jobs to match on).
 * Backend endpoint: POST /api/likes/profiles/received/<like_id>/accept/ (PR #45)
 *
 * On `matched: true`, `message` is a context-aware string like
 * "It's a match! You've been connected for Senior Engineer" — surface it to
 * the user verbatim instead of constructing one client-side.
 */
export async function likeBackSponsor(likeId: string): Promise<{
  matched: boolean;
  like_id?: string;
  job_id?: string;
  message: string;
}> {
  return api.post(`/api/likes/profiles/received/${likeId}/accept/`);
}

/**
 * 💙 Like a Profile (Sponsor swipe right)
 * Record sponsor's interest in an applicant profile
 */
export async function likeProfile(
  applicantUserId: string,
  jobId?: string,
): Promise<{
  like_id: string;
  matched: boolean;
  message: string;
}> {
  const payload: { applicant_user_id: string; job_id?: string } = {
    applicant_user_id: applicantUserId,
  };
  if (jobId) {
    payload.job_id = jobId;
  }
  return api.post(`/api/profiles/like/`, payload);
}

/**
 * 🤝 Get Matches (Applicant)
 * Get list of mutual matches for applicant.
 * Backend returns flat UPPERCASE fields (PostgreSQL, PR #25).
 * SPONSOR_USER_ID is present as of April 2026 — used to fetch the sponsor's
 * public profile for the Key Insights modal in MatchesView.
 */
export async function getMatches(): Promise<{
  job_matches?: Array<{
    LIKE_ID: string;
    matched_at: string;
    JOB_ID: string;
    TITLE: string;
    COMPANY: string;
    LOCATION: string | null;
    SPONSOR_USER_ID: string; // sponsor's user_id — used by getPublicProfile()
    SPONSOR_FIRST_NAME: string | null;
    SPONSOR_LAST_NAME: string | null;
    SPONSOR_PHOTO_URL: string | null;
    SPONSOR_JOB_TITLE: string | null;
    SPONSOR_COMPANY: string | null;
    sponsor_username?: string;
  }>;
  profile_matches?: Array<{
    LIKE_ID: string;
    matched_at: string;
    JOB_ID: string;
    TITLE: string;
    COMPANY: string;
    LOCATION: string | null;
    SPONSOR_USER_ID: string;
    SPONSOR_FIRST_NAME: string | null;
    SPONSOR_LAST_NAME: string | null;
    SPONSOR_PHOTO_URL: string | null;
    SPONSOR_JOB_TITLE: string | null;
    SPONSOR_COMPANY: string | null;
    sponsor_username?: string;
  }>;
  total_count?: number;
}> {
  return api.get(`/api/matches/`);
}

/**
 * 🤝 Get Sponsor Matches
 * Get list of mutual matches for sponsor
 */
export async function getSponsorMatches(): Promise<{
  matches: Array<{
    LIKE_ID: string;
    matched_at: string;
    applicant_user_id: string;
    JOB_ID: string;
    TITLE: string;
    COMPANY: string;
    LOCATION: string | null;
    FIRST_NAME: string | null;
    LAST_NAME: string | null;
    PHOTO_URL: string | null;
    APPLICANT_LOCATION: string | null;
    SKILLS: string | null;
    POSITIONS: string | null;
    INDUSTRY: string | null;
    RESUME_DATA: string | null;
  }>;
}> {
  return api.get(`/api/matches/sponsor/`);
}

// ============================================================
// 💬 MESSAGING ENDPOINTS
// ============================================================

/**
 * 💬 Get Conversations
 * List all conversations for the authenticated user.
 * Backend returns UPPERCASE field names (PostgreSQL, PR #25).
 * Supports pagination (PR #22): limit (default 20) and offset (default 0).
 */
/** A single row from GET /api/messages/conversations/. */
export interface ConversationRow {
  CONVERSATION_ID: string;
  /** Forward-compat — not currently joined onto the row; either naming may
   * surface if the backend adds the company logo later. */
  LOGO_URL?: string | null;
  logo_url?: string | null;
  JOB_ID: string;
  APPLICANT_USER_ID: string;
  SPONSOR_USER_ID: string;
  STATUS: string;
  APPLICANT_HAS_UNREAD: boolean;
  SPONSOR_HAS_UNREAD: boolean;
  APPLICANT_FIRST_NAME: string;
  APPLICANT_LAST_NAME: string;
  SPONSOR_FIRST_NAME: string;
  SPONSOR_LAST_NAME: string;
  TITLE: string;
  // Enriched fields from server-side JOIN (last message + participant details)
  LAST_BODY: string | null;
  LAST_AT: string | null;
  SPONSOR_PHOTO_URL: string | null;
  APPLICANT_PHOTO_URL: string | null;
  SPONSOR_JOB_TITLE: string | null;
  SPONSOR_COMPANY: string | null;
  COMPANY: string | null;
  APPLICANT_POSITIONS: string | null; // JSON-encoded string array
}

export async function getConversations(params?: {
  limit?: number;
  offset?: number;
}): Promise<{
  conversations: ConversationRow[];
  total_count: number;
  limit?: number;
  offset?: number;
}> {
  const queryParams = new URLSearchParams();
  if (params?.limit !== undefined)
    queryParams.append("limit", String(params.limit));
  if (params?.offset !== undefined)
    queryParams.append("offset", String(params.offset));
  const qs = queryParams.toString();
  return api.get(`/api/messages/conversations/${qs ? `?${qs}` : ""}`);
}

/**
 * 💬 Get Conversation Messages
 * Get message history for a conversation
 * Backend returns UPPERCASE field names from Snowflake
 *
 * Query params:
 * - conversation_id: uuid (required)
 * - limit: number (optional, default 50, max 200)
 */
export async function getConversationMessages(
  conversationId: string,
  params?: {
    limit?: number;
  },
): Promise<{
  messages: Array<{
    MESSAGE_ID: string;
    CONVERSATION_ID: string;
    SENDER_USER_ID: string;
    BODY: string;
    CREATED_AT: string;
    SENDER_FIRST_NAME: string;
    SENDER_PHOTO_URL: string | null;
  }>;
}> {
  const queryParams = new URLSearchParams();
  queryParams.append("conversation_id", conversationId);
  if (params?.limit) {
    queryParams.append("limit", String(params.limit));
  }

  return api.get(`/api/messages/history/?${queryParams.toString()}`);
}

/**
 * 💬 Send Message
 * Send a message in a conversation
 *
 * Body:
 * - conversation_id: string (required)
 * - body: string (required, 1-2000 characters)
 */
export async function sendMessage(
  conversationId: string,
  body: string,
): Promise<{
  message_id: string;
}> {
  return api.post("/api/messages/send/", {
    conversation_id: conversationId,
    body,
  });
}

/**
 * 💬 Get or Create Conversation
 * Get or create a conversation between matched users
 *
 * Body:
 * - job_id: string (required)
 * - participant_user_id: string (required)
 *
 * Note: Users must be matched for the job
 */
export async function getOrCreateConversation(
  jobId: string,
  participantUserId: string,
): Promise<{
  conversation_id: string;
  job_id: string;
  applicant_user_id: string;
  sponsor_user_id: string;
  status: string;
}> {
  return api.post("/api/messages/conversations/get-or-create/", {
    job_id: jobId,
    participant_user_id: participantUserId,
  });
}

/**
 * 💬 Unmatch Users
 * Unmatch users (closes the conversation)
 *
 * Body:
 * - conversation_id: string (required)
 */
export async function unmatchConversation(conversationId: string): Promise<{
  status: string;
}> {
  return api.post("/api/messages/unmatch/", {
    conversation_id: conversationId,
  });
}

export type ReportReason =
  | "harassment"
  | "spam"
  | "inappropriate"
  | "fake_profile"
  | "other";

/**
 * 🚩 Report a user
 *
 * POST /api/reports/ — reporting implies blocking server-side (existing
 * conversations close, matches/likes torn down, neither user shown to the
 * other again). This stays best-effort and never throws: the caller
 * (MessagesView) always closes the conversation via the already-shipped
 * `unmatchConversation` regardless of whether the report itself was
 * recorded, so the user-visible safety outcome ("I'll never hear from this
 * person again") doesn't depend on this call succeeding. Returns true if the
 * report was actually recorded server-side, false on any failure — logged,
 * not surfaced, so a transient error doesn't read as a frontend bug.
 */
export async function reportUser(params: {
  reportedUserId: string;
  reason: ReportReason;
  detail?: string;
  conversationId?: string;
}): Promise<boolean> {
  try {
    await api.post("/api/reports/", {
      reported_user_id: params.reportedUserId,
      reason: params.reason,
      detail: params.detail || undefined,
      conversation_id: params.conversationId || undefined,
    });
    return true;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.warn("[api] reportUser failed:", msg);
    // Deliberately silent to the user (see this function's doc comment
    // above) — which means this Sentry call is the ONLY place a failed
    // report is visible at all. A trust & safety promise ("we'll never let
    // you hear from this person again") silently not landing server-side
    // is worth knowing about even though the local unmatch still happens.
    Sentry.captureException(err, { tags: { flow: "report_user" } });
    return false;
  }
}

// ============================================================
// 👤 PROFILE MANAGEMENT ENDPOINTS
// ============================================================

/**
 * 👤 Get Full Profile
 * Get full profile for the authenticated user
 * Uses GET /api/profile/
 *
 * Returns UPPERCASE field names from Snowflake
 * Includes role-specific profile data
 */
export async function getProfile(): Promise<{
  USER_ID: string;
  EMAIL: string;
  FIRST_NAME: string;
  LAST_NAME: string;
  LOCATION: string;
  PHOTO_URL: string | null;
  PHONE_NUMBER: string | null;
  ROLE_TYPE: "Applicant" | "Sponsor";
  IS_JOB_SEEKER: boolean;
  IS_SPONSOR: boolean;
  PORTFOLIO_URL: string | null;
  DATE_OF_BIRTH: string | null;
  applicant_profile?: {
    INDUSTRY: string;
    RANGE_MILES: number;
    REASON: string;
    POSITIONS: string[];
    SKILLS: string[];
    // Freeform classifier JSON blob — narrow before use.
    RESUME_DATA: unknown;
  };
  sponsor_profile?: {
    COMPANY: string;
    JOB_TITLE: string;
    WORK_EMAIL: string;
    DURATION: string;
    FINANCIAL_REWARD: boolean;
    REFERRAL_ELIGIBLE: boolean;
    REFERRAL_EXPERIENCE: boolean;
    OPEN_TO_REFERRALS: boolean;
  };
}> {
  return api.get("/api/profile/");
}

/**
 * 👤 Get Basic Profile
 * Get basic user info for the authenticated user
 * Uses GET /api/profile/basic/
 *
 * Returns subset of profile fields (USER_ID, EMAIL, FIRST_NAME, LAST_NAME, PHOTO_URL)
 */
export async function getBasicProfile(): Promise<{
  USER_ID: string;
  USERNAME: string;
  EMAIL: string;
  FIRST_NAME: string;
  LAST_NAME: string;
  ROLE_TYPE: string;
  PHOTO_URL: string | null;
}> {
  return api.get("/api/profile/basic/");
}

/**
 * 👤 Update General Profile
 * Update general profile fields (both applicant and sponsor)
 * Uses PATCH /api/profile/update/
 *
 * Supported fields:
 * - location: string
 * - photo_url: string
 * - phone_number: string
 * - first_name: string
 * - last_name: string
 * - international_code: string
 * - portfolio_url: string
 * - date_of_birth: string
 * - bio: string (max 2000 chars)
 * - street: string
 * - city: string
 * - state: string
 * - zip: string
 * - country: string
 */
export async function updateGeneralProfile(updates: {
  location?: string;
  photo_url?: string;
  phone_number?: string;
  first_name?: string;
  last_name?: string;
  international_code?: string;
  portfolio_url?: string;
  date_of_birth?: string;
  bio?: string;
  street?: string;
  city?: string;
  state?: string;
  zip?: string;
  country?: string;
}): Promise<{
  message: string;
  updated_fields: string[];
}> {
  return api.patch("/api/profile/update/", updates);
}

/**
 * 👤 Update Applicant Profile
 * Update applicant-specific fields (includes insights, education, experience, etc.)
 * Uses PATCH /api/profile/applicant/update/
 *
 * Supported fields:
 * - industry: string
 * - range: number (alias for range_miles)
 * - range_miles: number
 * - reason: string
 * - positions: array of strings
 * - skills: array of strings
 * - resume_data: object
 * - current_role: string
 * - years_experience: string
 * - work_authorization: string
 * - willing_to_relocate: string
 * - requires_sponsorship: string
 * - achievements: string (max 2000 chars)
 * - desired_roles: array of strings
 * - work_preferences: array of strings
 * - professional_experiences: array of {jobTitle, company, startDate, endDate, current, description}
 * - education_entries: array of {degree, major, university, graduationYear, gpa}
 * - certifications: array of {name, organization, year}
 * - languages: array of {language, proficiency}
 * - insights: array of {question, answer}
 */
export async function updateApplicantProfile(updates: {
  industry?: string;
  range?: number;
  range_miles?: number;
  reason?: string;
  positions?: string[];
  skills?: string[];
  resume_data?: unknown;
  current_role?: string;
  years_experience?: string;
  work_authorization?: string;
  willing_to_relocate?: string;
  requires_sponsorship?: string;
  achievements?: string;
  desired_roles?: string[];
  work_preferences?: string[];
  professional_experiences?: Array<{
    jobTitle: string;
    company: string;
    startDate: string;
    endDate?: string;
    current: boolean;
    description: string;
  }>;
  education_entries?: Array<{
    degree: string;
    major?: string;
    university: string;
    graduationYear?: string;
    gpa?: string;
  }>;
  certifications?: Array<{
    name: string;
    organization: string;
    year: string;
  }>;
  languages?: Array<{
    language: string;
    proficiency: string;
  }>;
  insights?: Array<{
    question: string;
    answer: string;
  }>;
}): Promise<{
  message: string;
  updated_fields: string[];
}> {
  return api.patch("/api/profile/applicant/update/", updates);
}

/**
 * 👤 Update Sponsor Profile
 * Update sponsor-specific fields (includes insights)
 * Uses PATCH /api/profile/sponsor/update/
 *
 * Supported fields:
 * - company: string
 * - job_title: string
 * - work_email: string
 * - duration: string
 * - financial_reward: boolean (accepts "yes"/"no", true/false)
 * - referral_eligible: boolean
 * - referral_experience: boolean
 * - open_to_referrals: boolean
 * - companies_can_refer_to: array of company name strings
 * - insights: array of {question, answer}
 */
export async function updateSponsorProfile(updates: {
  company?: string;
  job_title?: string;
  work_email?: string;
  duration?: string;
  financial_reward?: boolean;
  referral_eligible?: boolean;
  referral_experience?: boolean;
  open_to_referrals?: boolean;
  companies_can_refer_to?: string[];
  skills?: string[];
  insights?: Array<{
    question: string;
    answer: string;
  }>;
}): Promise<{
  message: string;
  updated_fields: string[];
}> {
  return api.patch("/api/profile/sponsor/update/", updates);
}

/**
 * 👤 Get Public Profile
 * View another user's public profile
 * Uses GET /api/profiles/<user_id>/public/
 *
 * Returns UPPERCASE field names from Snowflake
 * Excludes private fields (email, phone, street, zip)
 *
 * @param userId - The user ID to fetch profile for
 */
/**
 * GET /api/profiles/<id>/public/ response. Named (rather than inline on
 * getPublicProfile) so every consumer of a public profile — the deck cards,
 * the public-profile overlays, ProfileDetailSheet — shares one contract
 * instead of re-declaring fragments of it with `any`.
 *
 * Array-ish sub-fields (experiences, education, insights, …) can arrive
 * either as real arrays or as JSON-encoded strings depending on the
 * backend path — consumers run them through a tolerant parser, so they're
 * typed as `string | T[]`.
 */
export interface PublicProfileExperience {
  jobTitle: string;
  company: string;
  startDate: string;
  endDate?: string;
  current: boolean;
  description: string;
  /** "Full-time" / "Contract" — not shipped by the backend yet — see BACKEND_CHANGES_NEEDED §Sponsor deck v2. */
  employmentType?: string | null;
  /** "New York, NY" — not shipped by the backend yet — see BACKEND_CHANGES_NEEDED §Sponsor deck v2. */
  location?: string | null;
  /** Company logo URL (Logo.dev, like LOGO_URL) — not shipped by the backend yet — see BACKEND_CHANGES_NEEDED §Sponsor deck v2. */
  companyLogo?: string | null;
}

export interface PublicProfileEducation {
  degree: string;
  major?: string;
  university: string;
  graduationYear?: string;
  gpa?: string;
  /** not shipped by the backend yet — see BACKEND_CHANGES_NEEDED §Sponsor deck v2. */
  startYear?: string | null;
  /** "Activities and societies: …" — not shipped by the backend yet — see BACKEND_CHANGES_NEEDED §Sponsor deck v2. */
  activities?: string | null;
  /** School logo URL — not shipped by the backend yet — see BACKEND_CHANGES_NEEDED §Sponsor deck v2. */
  logo?: string | null;
}

export interface PublicProfileInsight {
  question: string;
  answer: string;
}

export interface PublicProfileResponse {
  USER_ID: string;
  FIRST_NAME: string;
  LAST_NAME: string;
  ROLE_TYPE: "Applicant" | "Sponsor";
  PHOTO_URL: string | null;
  LOCATION: string | null;
  BIO: string | null;
  CITY: string | null;
  STATE: string | null;
  COUNTRY: string | null;
  PORTFOLIO_URL: string | null;
  /** Present on sponsor rows once work-email verification shipped. */
  WORK_EMAIL_VERIFIED?: boolean;
  applicant_profile?: {
    INDUSTRY: string;
    CURRENT_ROLE: string;
    YEARS_EXPERIENCE: string;
    SKILLS: string | string[];
    POSITIONS: string | string[];
    PROFESSIONAL_EXPERIENCES: string | PublicProfileExperience[];
    EDUCATION_ENTRIES: string | PublicProfileEducation[];
    CERTIFICATIONS:
      | string
      | Array<{
          name: string;
          organization: string;
          year: string;
        }>;
    LANGUAGES:
      | string
      | Array<{
          language: string;
          proficiency: string;
        }>;
    INSIGHTS: string | PublicProfileInsight[];
    /** Freeform achievements text — not in every row. */
    ACHIEVEMENTS?: string | null;
    /**
     * "Remote" / "Hybrid" / "On-site" / "Full-time" … — collected at signup
     * (lib/auth-api.ts sends work_preferences, and GET /api/profile/ reads
     * WORK_PREFERENCES back) but not confirmed on this public endpoint yet.
     */
    WORK_PREFERENCES?: string | string[];
    /** Target comp floor — not shipped by the backend yet — see BACKEND_CHANGES_NEEDED §Sponsor deck v2. */
    TARGET_COMP_MIN?: number | null;
    /** Target comp ceiling — not shipped by the backend yet — see BACKEND_CHANGES_NEEDED §Sponsor deck v2. */
    TARGET_COMP_MAX?: number | null;
    /** ISO currency for TARGET_COMP_* — not shipped by the backend yet — see BACKEND_CHANGES_NEEDED §Sponsor deck v2. */
    TARGET_COMP_CURRENCY?: string | null;
    /** "Immediately" / "2 weeks" — not shipped by the backend yet — see BACKEND_CHANGES_NEEDED §Sponsor deck v2. */
    START_AVAILABILITY?: string | null;
    /** "Senior IC" / "Lead" — not shipped by the backend yet — see BACKEND_CHANGES_NEEDED §Sponsor deck v2. */
    SENIORITY_LEVEL?: string | null;
  };
  sponsor_profile?: {
    COMPANY: string;
    JOB_TITLE: string;
    WORK_EMAIL: string;
    WORK_EMAIL_VERIFIED?: boolean;
    DURATION: string;
    FINANCIAL_REWARD: boolean;
    REFERRAL_ELIGIBLE: boolean;
    REFERRAL_EXPERIENCE: boolean;
    OPEN_TO_REFERRALS: boolean;
    COMPANIES_CAN_REFER_TO: string[];
    SKILLS?: string | string[];
    INSIGHTS: string | PublicProfileInsight[];
  };
}

export async function getPublicProfile(
  userId: string,
): Promise<PublicProfileResponse> {
  return api.get(`/api/profiles/${userId}/public/`);
}

// ============================================================
// 🔔 NOTIFICATION ENDPOINTS
// ============================================================

/**
 * 🔔 Get Notifications
 * List notifications for the authenticated user (newest first, paginated)
 * Backend returns UPPERCASE field names from Snowflake
 *
 * Query params:
 * - limit: number (optional, default 20)
 * - offset: number (optional, default 0)
 * - unread_only: boolean (optional, default false)
 */
export async function getNotifications(params?: {
  limit?: number;
  offset?: number;
  unread_only?: boolean;
  /** ISO 8601 timestamp — server returns only rows created strictly after this. */
  since?: string;
}): Promise<{
  notifications: Array<{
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
    // Denormalized metadata from PR #43 — backend resolves these via LEFT JOIN
    // so we don't need N+1 lookups to render richer notification cards.
    RELATED_USER_NAME: string | null;
    RELATED_USER_PHOTO_URL: string | null;
    RELATED_JOB_TITLE: string | null;
    RELATED_JOB_COMPANY: string | null;
  }>;
  total_count: number;
}> {
  const queryParams = new URLSearchParams();
  if (params?.limit !== undefined) {
    queryParams.append("limit", String(params.limit));
  }
  if (params?.offset !== undefined) {
    queryParams.append("offset", String(params.offset));
  }
  if (params?.unread_only !== undefined) {
    queryParams.append("unread_only", String(params.unread_only));
  }
  if (params?.since !== undefined) {
    queryParams.append("since", params.since);
  }

  const queryString = queryParams.toString();
  const endpoint = queryString
    ? `/api/notifications/?${queryString}`
    : "/api/notifications/";

  return api.get(endpoint);
}

/**
 * 🔔 Delete a Notification (PR #43)
 * Hard-deletes a single notification owned by the authenticated user.
 */
export async function deleteNotification(notificationId: string): Promise<{
  message: string;
}> {
  return api.delete(`/api/notifications/${notificationId}/`);
}

/**
 * 🔔 Clear Read Notifications (PR #43)
 * Bulk-delete all the authenticated user's already-read notifications.
 * Requires `?only=read` — backend returns 400 without it.
 */
export async function clearReadNotifications(): Promise<{
  deleted_count: number;
}> {
  return api.delete("/api/notifications/clear/?only=read");
}

/**
 * 🔔 Get Unread Notification Count
 * Returns the count of unread notifications (for badge display)
 */
export async function getUnreadNotificationCount(): Promise<{
  unread_count: number;
}> {
  return api.get("/api/notifications/unread-count/");
}

/**
 * 🔔 Mark Notification as Read
 * Mark a single notification as read
 *
 * @param notificationId - The UUID of the notification to mark as read
 */
export async function markNotificationAsRead(notificationId: string): Promise<{
  message: string;
}> {
  return api.patch(`/api/notifications/${notificationId}/read/`);
}

/**
 * 🔔 Mark All Notifications as Read
 * Mark all unread notifications as read for the authenticated user
 */
export async function markAllNotificationsAsRead(): Promise<{
  message: string;
  marked_count: number;
}> {
  return api.patch("/api/notifications/read-all/");
}

// ============================================================
// 📄 RESUME ENDPOINTS
// ============================================================

/**
 * 📄 Save Resume JSON
 * Persist a structured resume data object for the authenticated user.
 * Uses POST /api/resume/
 *
 * This does NOT extract or classify — it just stores the JSON blob.
 * Call uploadAndParseResume to extract text, then classifyResume to
 * populate the applicant profile fields automatically.
 */
export async function addResume(resumeData: object): Promise<{
  message: string;
}> {
  return api.post("/api/resume/", { resume_data: resumeData });
}

/**
 * 📄 Update Resume Fields
 * Merge partial fields into the stored resume_data object.
 * Uses PATCH /api/resume/update/
 */
export async function updateResumeField(data: object): Promise<{
  message: string;
  updated_fields: string[];
  resume_data: unknown;
}> {
  return api.patch("/api/resume/update/", data);
}

/**
 * 📄 Get Extracted Resume Text
 * Return the raw text extracted from the user's last uploaded resume file.
 * Uses GET /api/resume/extracted-text/
 */
export async function getExtractedResumeText(signal?: AbortSignal): Promise<{
  extracted_resume_text: string | null;
  updated_at: string | null;
  message: string;
}> {
  return api.get("/api/resume/extracted-text/", undefined, signal);
}

/**
 * 📄 Classify Resume into Profile Fields
 * Ask the AI to read the stored extracted resume text and auto-populate
 * applicant profile fields (skills, positions, experience, education, etc.).
 * Uses POST /api/resume/classify/
 *
 * Call this after uploadAndParseResume so extracted text is already stored.
 */
export async function classifyResume(signal?: AbortSignal): Promise<{
  classified_data: unknown;
  applicant_fields_updated: string[];
  user_fields_updated: string[];
  message: string;
}> {
  return api.post("/api/resume/classify/", undefined, false, signal);
}

// ============================================================
// 📁 FILE & IMAGE UPLOAD ENDPOINTS
// ============================================================

/**
 * 🖼️ Upload Profile Image
 * Upload a profile photo to DigitalOcean Spaces CDN.
 * Uses POST /api/upload/image/ (multipart, field name: "image")
 *
 * After a successful upload, call updateGeneralProfile({ photo_url: cdn_url })
 * to persist the new URL on the user's profile.
 *
 * Usage:
 *   const form = new FormData();
 *   form.append("image", { uri, name: "photo.jpg", type: "image/jpeg" } as any);
 *   const { cdn_url } = await uploadProfileImage(form);
 *   await updateGeneralProfile({ photo_url: cdn_url });
 */
export async function uploadProfileImage(formData: FormData): Promise<{
  image_id: string;
  cdn_url: string; // always returned — DigitalOcean Spaces public CDN URL
  filename: string;
  file_size: number;
  content_type: string;
  message: string;
}> {
  // A photo can still be a few MB even after client-side compression —
  // give this more headroom than the API client's blanket 30s default
  // (see DEFAULT_REQUEST_TIMEOUT_MS) so a slow connection doesn't get
  // treated the same as a genuinely hung request, the same class of issue
  // already fixed for résumé uploads this session.
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 60_000);
  try {
    return await api.postMultipart(
      "/api/upload/image/",
      formData,
      controller.signal,
    );
  } finally {
    clearTimeout(timeoutId);
  }
}

/**
 * 📄 Upload & Parse Resume File
 * Upload a resume file (PDF/DOCX), extract its text, and store it in one step.
 * Uses POST /api/upload-and-parse/ (multipart, field name: "file")
 *
 * After this succeeds, call classifyResume() to auto-populate applicant
 * profile fields from the extracted text.
 *
 * Usage:
 *   const form = new FormData();
 *   form.append("file", { uri, name: "resume.pdf", type: "application/pdf" } as any);
 *   await uploadAndParseResume(form);
 *   await classifyResume();
 */
export async function uploadAndParseResume(
  formData: FormData,
  signal?: AbortSignal,
): Promise<{
  message: string;
  extracted_text: string | null; // null when Snowflake Cortex fails to parse
  parsing_error?: string | null; // present on parse failure
}> {
  return api.postMultipart("/api/upload-and-parse/", formData, signal);
}

// ============================================================
// 🔐 AUTH — ACCOUNT MANAGEMENT
// ============================================================

/**
 * 🔐 Change Email
 * Request an email address change for the authenticated user.
 * Uses POST /api/auth/change-email/
 *
 * Backend requires both new_email and password for security. This only
 * *requests* the change — the backend emails a single-use confirmation link
 * to the NEW address (24h expiry); the change isn't live until that link is
 * opened. There is no app UI wired to this yet (call site removed when the
 * endpoint was a 501 stub) — needs a confirmation screen before this is
 * reachable from the app again.
 */
export async function changeEmail(
  newEmail: string,
  password: string,
): Promise<{ message: string }> {
  return api.post("/api/auth/change-email/", {
    new_email: newEmail,
    password,
  });
}

/**
 * 🔐 Change Password
 * Change password for the authenticated user.
 * Uses POST /api/profile/change-password/
 *
 * Backend accepts both old_password/new_password (snake_case)
 * and oldPassword/newPassword (camelCase).
 */
export async function changePassword(
  oldPassword: string,
  newPassword: string,
  refreshToken?: string | null,
): Promise<{
  message: string;
  // A password change revokes every session for the user, including this
  // one; the backend mints a replacement so the caller can stay signed in.
  access_token?: string;
  refresh_token?: string;
}> {
  return api.post("/api/profile/change-password/", {
    old_password: oldPassword,
    new_password: newPassword,
    ...(refreshToken ? { refresh_token: refreshToken } : {}),
  });
}

/**
 * 🔐 Deactivate Account
 * Permanently deactivate the authenticated user's account.
 * Uses POST /api/profile/deactivate/
 */
export async function deactivateAccount(): Promise<{ message: string }> {
  return api.post("/api/profile/deactivate/");
}

// ============================================================
// 📊 FEED TRACKING ENDPOINTS
// ============================================================

/**
 * 📊 Record Job Feed Action
 * Track that the user saw / liked / passed on a job card.
 * Uses POST /api/jobs/feed/record/
 *
 * @param jobId  - ID of the job card that was acted on
 * @param action - "liked" | "passed" | "viewed"
 */
export async function recordJobFeedAction(
  jobId: string,
  action: string,
): Promise<{ message: string }> {
  return api.post("/api/jobs/feed/record/", { job_id: jobId, action });
}

/**
 * 📊 Record Profile Feed Action
 * Track that the sponsor saw / liked / passed on a profile card.
 * Uses POST /api/profiles/feed/record/
 *
 * @param jobId           - Sponsor's active job context
 * @param applicantUserId - Profile that was acted on
 * @param action          - "liked" | "passed" | "viewed"
 */
export async function recordProfileFeedAction(
  jobId: string,
  applicantUserId: string,
  action: string,
): Promise<{ message: string }> {
  return api.post("/api/profiles/feed/record/", {
    job_id: jobId,
    applicant_user_id: applicantUserId,
    action,
  });
}

// ============================================================
// 💼 JOB MANAGEMENT
// ============================================================

/**
 * 💼 Apply to a Job (Applicant)
 * Submit an application for a sponsored job.
 * Uses POST /api/jobs/<job_id>/apply/
 */
export async function applyToJob(jobId: string): Promise<{
  application_id: string;
  job_id: string;
  job_title: string;
  company: string;
  matched: boolean;
  message: string;
}> {
  return api.post(`/api/jobs/${jobId}/apply/`);
}

/**
 * 📥 Get Sponsor Requests (Sponsor) — PR #57
 * List active sponsor-requests targeting the authenticated sponsor. Source of
 * truth is `matching.sponsor_requests`, not notifications — survives the
 * sponsor deleting or marking-read the request's notification on the
 * Notifications screen. Use this instead of filtering /api/notifications/.
 *
 * Uses GET /api/jobs/sponsor-requests/
 */
export async function getSponsorRequests(params?: {
  limit?: number;
  offset?: number;
}): Promise<{
  requests: Array<{
    REQUEST_ID: string;
    APPLICANT_USER_ID: string;
    JOB_ID: string;
    COMPANY: string;
    STATUS: string;
    CREATED_AT: string;
    FIRST_NAME: string | null;
    LAST_NAME: string | null;
    PHOTO_URL: string | null;
    JOB_TITLE: string | null;
    JOB_COMPANY: string | null;
  }>;
  total_count: number;
}> {
  const queryParams = new URLSearchParams({
    limit: String(params?.limit ?? MAX_LIST_LIMIT),
  });
  if (params?.offset !== undefined)
    queryParams.append("offset", String(params.offset));
  return api.get(`/api/jobs/sponsor-requests/?${queryParams.toString()}`);
}

/**
 * 📣 Request a Sponsor for a Job (Applicant)
 * Notifies sponsors at the job's company and asks them to sponsor this
 * role. Idempotent — repeat requests for the same (user, job) are deduped
 * server-side and return notified_count: 0.
 *
 * Uses POST /api/jobs/<job_id>/request-sponsor/ (PR #44).
 *
 * The `message` is context-aware (count of sponsors notified, "already has
 * a sponsor", "no sponsors at company yet", duplicate request, etc.) —
 * surface it to the user verbatim.
 */
export async function requestSponsorForJob(jobId: string): Promise<{
  job_id: string;
  notified_count: number;
  message: string;
}> {
  return api.post(`/api/jobs/${jobId}/request-sponsor/`);
}

/**
 * 💼 Create Job (Sponsor)
 * Create a new sponsored job posting.
 * Uses POST /api/jobs/create/
 */
export async function createJob(data: {
  title: string;
  company: string;
  location?: string;
  description?: string;
  salary_min?: number;
  salary_max?: number;
  salary_currency?: string;
  requirements?: string;
  experience_level?: string;
  employment_type?: string;
  remote_option?: boolean;
  relationship?: string;
  can_refer?: boolean;
}): Promise<{
  job_id: string;
  title: string;
  company: string;
  message: string;
  expires_at: string;
}> {
  return api.post("/api/jobs/create/", data);
}

/**
 * 💼 Create Job From URL (Sponsor)
 * Submit a job-posting URL with scraped content + sponsor's BackChannel insights.
 * Backend resolves the URL into a structured posting, then creates the sponsored job.
 *
 * Backend behavior (PR #40, 2026-05-05):
 *  - When `structured` is present (with at least `title` + `company`), backend
 *    maps fields directly → response `source === "structured"`.
 *  - Otherwise it falls back to Anthropic Claude over `rawText` to extract
 *    fields → response `source === "llm"`. The LLM path is throttled to
 *    10 requests/hour per user; expect HTTP 429 once exceeded.
 *
 * Uses POST /api/jobs/create-from-url/
 */
export async function createJobFromUrl(data: {
  url: string;
  structured: Record<string, string | number | boolean | null> | null;
  canRefer?: boolean;
  rawText: string;
  insights: {
    dayToDay: string;
    teamCulture: string;
    idealCandidate: string;
    insiderInsights: string;
  };
}): Promise<{
  job_id: string;
  title: string;
  company: string;
  /** The job listing URL the backend persisted as the canonical apply link. */
  url: string;
  /**
   * How the backend filled in the job's structured fields:
   *  - "structured": JSON-LD / og: tags from the scraped page were sufficient.
   *  - "llm": Anthropic Claude extracted fields from `rawText`. Worth surfacing
   *    a "review before publishing" hint to the sponsor when source === "llm",
   *    since LLM extraction is fuzzier than JSON-LD.
   */
  source: "structured" | "llm";
  message: string;
  expires_at: string;
}> {
  return api.post(
    "/api/jobs/create-from-url/",
    data,
    false,
    undefined,
    CREATE_JOB_TIMEOUT_MS,
  );
}

/**
 * 💼 Update Job (Sponsor)
 * Edit a sponsored job posting the authenticated sponsor owns.
 * Uses PATCH /api/jobs/<job_id>/edit/
 */
export async function updateJob(
  jobId: string,
  data: {
    title?: string;
    company?: string;
    location?: string;
    description?: string;
    /** null clears it. */
    salary_min?: number | null;
    salary_max?: number | null;
    salary_currency?: string;
    requirements?: string;
    experience_level?: string;
    employment_type?: string;
    remote_option?: boolean;
    work_arrangement?: string;
    day_to_day?: string;
    team_culture?: string;
    ideal_candidate?: string;
    insider_insights?: string;
    /**
     * PR #62 — sponsor-overridable company logo URL. Must be a valid
     * http/https URL, max 2000 chars. Backend returns 400 on invalid URL.
     * Pass an empty string to clear the override (falls back to the
     * auto-resolved Logo.dev URL).
     */
    logo_url?: string;
  },
): Promise<{ message: string; updated_fields: string[] }> {
  return api.patch(`/api/jobs/${jobId}/edit/`, data);
}

/**
 * 💼 Deactivate Job (Sponsor)
 * Deactivate a sponsored job posting (hides it from the applicant feed).
 * Uses POST /api/jobs/<job_id>/deactivate/
 */
export async function deactivateJob(jobId: string): Promise<{
  message: string;
}> {
  return api.post(`/api/jobs/${jobId}/deactivate/`);
}

/**
 * 🗑️ Unsponsor Job (Sponsor)
 * Permanently removes a sponsored job posting (hard delete).
 * Unlike deactivateJob (soft-delete), unsponsor allows re-sponsoring the same ATS listing later.
 * Uses DELETE /api/jobs/<job_id>/unsponsor/
 *
 * `reason` is sent as a JSON body field per PR #58 — backend reads
 * `request.data.get('reason')` (max 500 chars, truncated server-side) and
 * persists it to `jobs.unsponsor_audit`. When the caller's UI also collected
 * free-text detail (the "other" path), we concatenate it onto the reason so
 * the analytics row still bucket-sorts on the categorical prefix while
 * keeping the user's note. Both args are optional; callers that omit them
 * (e.g. the job-detail screen's "Remove Sponsorship" button) still work.
 */
export async function unsponsorJob(
  jobId: string,
  reason?: string,
  reasonDetail?: string,
): Promise<{
  message: string;
}> {
  let finalReason = reason;
  if (reason === "other" && reasonDetail && reasonDetail.trim()) {
    finalReason = `other: ${reasonDetail.trim()}`.slice(0, 500);
  }
  return api.delete(
    `/api/jobs/${jobId}/unsponsor/`,
    finalReason ? { reason: finalReason } : undefined,
  );
}

/**
 * 👥 Get Applicants Who Liked a Job (Sponsor)
 * Returns all applicant profiles who liked a specific sponsored job.
 * Uses GET /api/jobs/<job_id>/likes/applicants/
 *
 * Field shape matches the SQL in
 * bc_microservices/queries/likes.py:get_applicants_who_liked_job —
 * APPLICANT_USER_ID is the user id (aliased from `l.USER_ID`), and
 * SKILLS / POSITIONS / RESUME_DATA come back as JSON-encoded TEXT strings,
 * so the caller has to parse them defensively.
 */
export async function getJobApplicantsLikes(jobId: string): Promise<{
  job_id: string;
  applicants: Array<{
    APPLICANT_USER_ID: string;
    LIKED_AT: string;
    STATUS: "ACTIVE" | "MATCHED";
    FIRST_NAME: string | null;
    LAST_NAME: string | null;
    LOCATION: string | null;
    ROLE_TYPE: string | null;
    PHOTO_URL: string | null;
    SKILLS: string | null;
    POSITIONS: string | null;
    INDUSTRY: string | null;
    RESUME_DATA: string | null;
  }>;
}> {
  return api.get(`/api/jobs/${jobId}/likes/applicants/`);
}

// ============================================================
// 🔔 DEVICE TOKEN ENDPOINTS (Push Notifications)
// ============================================================

/**
 * 🔔 Register Device Token
 * Register a push notification device token for the authenticated user.
 * Uses POST /api/devices/register/
 *
 * @param token    - Expo / APNs / FCM push token
 * @param platform - "ios" | "android" | "web"
 */
export async function registerDevice(
  deviceToken: string,
  platform: "ios" | "android" | "expo",
): Promise<{ token_id: string; message: string }> {
  return api.post("/api/devices/register/", {
    device_token: deviceToken,
    platform,
  });
}

/**
 * 🔔 Unregister Device Token
 * Deactivate a push notification device token (on logout / app uninstall).
 * Uses POST /api/devices/unregister/ — token is marked inactive, not deleted.
 */
export async function unregisterDevice(
  deviceToken: string,
): Promise<{ message: string }> {
  return api.post("/api/devices/unregister/", { device_token: deviceToken });
}

// ============================================================
// 🤝 REFERRAL ENDPOINTS
// ============================================================

/**
 * 🤝 Submit Referral (Sponsor)
 * Sponsor submits a referral for an applicant they matched with.
 * Uses POST /api/referrals/submit/
 */
export async function submitReferral(data: {
  applicant_user_id: string;
  job_id: string;
  confidence_checks?: Record<string, boolean>;
  referral_note?: string;
}): Promise<{
  referral_id: string;
  status: string;
  message: string;
}> {
  return api.post("/api/referrals/submit/", data);
}

/**
 * 🤝 List Referrals
 * Get all referrals for the authenticated user.
 * Uses GET /api/referrals/
 */
export async function listReferrals(params?: {
  limit?: number;
  offset?: number;
}): Promise<{
  referrals: Array<{
    REFERRAL_ID: string;
    JOB_ID: string;
    APPLICANT_USER_ID: string;
    SPONSOR_USER_ID: string;
    STATUS: string;
    CONFIDENCE_CHECKS: Record<string, boolean> | null;
    REFERRAL_NOTE: string | null;
    CREATED_AT: string;
    UPDATED_AT: string;
    SPONSOR_FIRST_NAME: string | null;
    SPONSOR_LAST_NAME: string | null;
    SPONSOR_PHOTO_URL: string | null;
    APPLICANT_FIRST_NAME: string | null;
    APPLICANT_LAST_NAME: string | null;
    APPLICANT_PHOTO_URL: string | null;
    /**
     * The applicant's login email, for the sponsor's referral packet (most
     * ATS referral forms require it). §Q, shipped 2026-07-21 — present on
     * SPONSOR rows only (the referral's own sponsor); never sent on the
     * applicant's list. Submitting a referral is explicit consent to be
     * put forward, so exposure is scoped to that referral's sponsor, not
     * the public profile (which stays email-free).
     */
    APPLICANT_EMAIL?: string | null;
    JOB_TITLE: string | null;
    JOB_COMPANY: string | null;
  }>;
  total_count: number;
}> {
  const queryParams = new URLSearchParams({
    limit: String(params?.limit ?? MAX_LIST_LIMIT),
  });
  if (params?.offset !== undefined)
    queryParams.append("offset", String(params.offset));
  return api.get(`/api/referrals/?${queryParams.toString()}`);
}

/**
 * 🤝 Get Referral Detail
 * Get full details for a single referral by ID.
 * Uses GET /api/referrals/<referral_id>/
 */
export async function getReferralDetail(referralId: string): Promise<{
  REFERRAL_ID: string;
  JOB_ID: string;
  APPLICANT_USER_ID: string;
  SPONSOR_USER_ID: string;
  STATUS: string;
  CONFIDENCE_CHECKS: Record<string, boolean> | null;
  REFERRAL_NOTE: string | null;
  CREATED_AT: string;
  UPDATED_AT: string;
  SPONSOR_FIRST_NAME: string | null;
  SPONSOR_LAST_NAME: string | null;
  APPLICANT_FIRST_NAME: string | null;
  APPLICANT_LAST_NAME: string | null;
  /** §Q — present only when the caller is this referral's sponsor. */
  APPLICANT_EMAIL?: string | null;
  JOB_TITLE: string | null;
  JOB_COMPANY: string | null;
}> {
  return api.get(`/api/referrals/${referralId}/`);
}

/**
 * 🤝 Withdraw Referral (Sponsor)
 * Withdraw a previously submitted referral.
 * Uses PATCH /api/referrals/<referral_id>/withdraw/
 * (NOT DELETE — the API contract specifies PATCH for this endpoint)
 */
export async function withdrawReferral(referralId: string): Promise<{
  message: string;
  status: string;
}> {
  return api.patch(`/api/referrals/${referralId}/withdraw/`);
}

/**
 * Backend referral pipeline stage enums (PR #37).
 * The applicant and sponsor sides share the first 6 stages but diverge on the
 * "ended" terminal value — applicants send "Didn't move forward", sponsors send
 * "No Longer Active". Sending the wrong one for the role yields a 400.
 */
export const APPLICANT_CHECKIN_STAGES = [
  "Referred",
  "Recruiter Screen",
  "HM Interview",
  "Final Round",
  "Offer",
  "Hired",
  "Didn't move forward",
] as const;
export type ApplicantCheckInStage = (typeof APPLICANT_CHECKIN_STAGES)[number];

export const SPONSOR_CHECKIN_STAGES = [
  "Referred",
  "Recruiter Screen",
  "HM Interview",
  "Final Round",
  "Offer",
  "Hired",
  "No Longer Active",
] as const;
export type SponsorCheckInStage = (typeof SPONSOR_CHECKIN_STAGES)[number];

/**
 * 📍 Submit Referral Check-In (Applicant)
 * Records a new pipeline stage update for a referral the user is the applicant on.
 * Note is optional, max 500 chars.
 * Uses POST /api/referrals/<referral_id>/checkin/
 */
export async function submitApplicantCheckIn(
  referralId: string,
  stage: ApplicantCheckInStage,
  note?: string,
): Promise<{
  checkin_id: string;
  stage: string;
  message: string;
}> {
  const body: { stage: string; note?: string } = { stage };
  if (note && note.trim()) body.note = note.trim().slice(0, 500);
  return api.post(`/api/referrals/${referralId}/checkin/`, body);
}

/**
 * 📍 Batch Submit Referral Check-Ins (Sponsor)
 * Sponsor updates pipeline stages on multiple referrals at once. Max 50/request.
 * Uses POST /api/referrals/checkin/batch/
 */
export async function submitSponsorBatchCheckIn(
  updates: Array<{ referral_id: string; stage: SponsorCheckInStage }>,
): Promise<{
  checkin_ids: string[];
  count: number;
  message: string;
}> {
  return api.post(`/api/referrals/checkin/batch/`, { updates });
}

/**
 * 📜 Check-In History (Applicant or Sponsor)
 * Returns the full immutable check-in timeline for a referral.
 * Uses GET /api/referrals/<referral_id>/checkins/
 */
export async function getCheckInHistory(referralId: string): Promise<{
  checkins: Array<{
    CHECKIN_ID: string;
    REFERRAL_ID: string;
    SUBMITTED_BY: string;
    ROLE: "Applicant" | "Sponsor";
    STAGE: string;
    NOTE: string | null;
    CREATED_AT: string;
  }>;
}> {
  return api.get(`/api/referrals/${referralId}/checkins/`);
}

/**
 * 👤 Update User Profile (General Fields)
 * PATCH /api/profile/update/
 * Accepted fields: first_name, last_name, phone_number, portfolio_url,
 *                  bio, street, city, state, zip, country, location, photo_url,
 *                  date_of_birth, international_code, notification_preferences
 */
export async function updateUserProfile(data: Record<string, any>): Promise<{
  message: string;
  updated_fields: string[];
}> {
  return api.patch("/api/profile/update/", data);
}
