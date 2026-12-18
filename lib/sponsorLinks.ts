/**
 * Sponsor Links: a verified sponsor's personal referral link,
 * https://backchannel.it.com/r/<handle>.
 *
 * API client + types for both sides:
 *  - sponsor: create / edit their link, roles on it, stats, web requests
 *  - applicant: open someone's link, ask for a referral through it
 *
 * The whole feature is behind a server flag. When it's off every endpoint
 * here 404s, and callers treat that as "feature not available" (render
 * nothing) rather than as an error.
 */
import { api, isApiError } from "@/lib/api";

export const LINK_HOST = "https://backchannel.it.com";

// ── Shared ──────────────────────────────────────────────────────────────

export type LinkStatus = "active" | "paused" | "off";
export type NameDisplay = "first_initial" | "full";

/** Machine-readable error codes the sponsor-link endpoints return. */
export type LinkErrorCode =
  | "handle_taken"
  | "handle_invalid"
  | "handle_reserved"
  | "intro_too_long"
  | "already_exists"
  | "already_requested"
  | "full"
  | "paused"
  | "self"
  | "own_employer"
  | "no_applicant_side"
  | "role_closed"
  | "note_too_long"
  | "note_objectionable"
  | "intro_objectionable"
  | "verify_work_email"
  | "no_sponsor_side"
  | "status_invalid"
  | "max_open_invalid"
  | "show_on_link_invalid"
  | "name_display_invalid"
  | "show_photo_invalid"
  | "indexable_invalid";

/** Status + code of a failed sponsor-link call, or null for a non-API error. */
export function linkError(
  e: unknown,
): { status: number; code?: LinkErrorCode; message: string } | null {
  if (!isApiError(e)) return null;
  return {
    status: e.status,
    code: e.code as LinkErrorCode | undefined,
    message: e.message,
  };
}

/**
 * lib/api.ts's own message when a call failed because the session couldn't
 * be refreshed (a plain Error, not an ApiError: there's no response to
 * carry). Shown as is — "you look offline" would send them hunting for a
 * connection problem when what they need is to sign in again or wait.
 */
export function sessionErrorMessage(e: unknown): string | null {
  if (!(e instanceof Error) || isApiError(e)) return null;
  const m = e.message || "";
  return m.startsWith("Session expired") || m.startsWith("We couldn't refresh") ? m : null;
}

/** True when the call failed because the feature (or the link) isn't there. */
export function isNotFound(e: unknown): boolean {
  return isApiError(e) && e.status === 404;
}

/** Attribution suffix for links we hand out (share sheet vs QR code). */
export function withSource(url: string, source: "share" | "qr" | "copy") {
  return `${url}${url.includes("?") ? "&" : "?"}s=${source}`;
}

// ── Sponsor side ────────────────────────────────────────────────────────

export interface LinkRole {
  job_id: string;
  title: string;
  location: string | null;
  show_on_link: boolean;
  url: string;
}

export interface SponsorLink {
  handle: string;
  url: string;
  status: LinkStatus;
  intro: string | null;
  name_display: NameDisplay;
  show_photo: boolean;
  indexable: boolean;
  max_open: number;
  open_count: number;
  public_name: string;
  roles: LinkRole[];
  stats_7d: { views: number; requests: number; connected: number };
  web_requests_waiting: number;
  /** Accepted web requests still waiting for the person to join (newer
   *  servers). Keeps the requests screen reachable once nothing is pending. */
  web_requests_accepted?: number;
}

export interface MySponsorLinkResponse {
  eligible: boolean;
  reason: "verify_work_email" | "no_sponsor_side" | null;
  suggested_handle?: string | null;
  link: SponsorLink | null;
  /** App-side only: the endpoint 404'd (the server flag is off). Never
   * sent by the server; see useMySponsorLink. */
  unavailable?: true;
}

export type SponsorLinkPatch = Partial<
  Pick<
    SponsorLink,
    | "handle"
    | "status"
    | "intro"
    | "name_display"
    | "show_photo"
    | "indexable"
    | "max_open"
  >
>;

export interface HandleAvailability {
  available: boolean;
  code: LinkErrorCode | null;
  suggestion: string | null;
}

export interface LinkStats {
  days: number;
  views: number;
  requests: number;
  connected: number;
  referred: number;
}

export interface WebRequest {
  request_id: string;
  /** "pending": theirs to decide. "accepted": said yes, waiting for the
   * person to join. Absent on servers that only listed pending requests. */
  status?: "pending" | "accepted";
  name: string;
  job_id: string;
  job_title: string;
  note: string | null;
  linkedin_url: string | null;
  resume_url: string | null;
  created_at: string;
  /** Accepted requests only: when the sponsor said yes. */
  accepted_at?: string | null;
  /** Accepted requests only: the address they'll join with. */
  email?: string | null;
}

/** A web request's status; a missing one (older server) is pending. */
export function webRequestStatus(r: Pick<WebRequest, "status">): "pending" | "accepted" {
  return r.status === "accepted" ? "accepted" : "pending";
}

export function getMySponsorLink(): Promise<MySponsorLinkResponse> {
  return api.get(`/api/sponsor-link/`);
}

export function createSponsorLink(handle?: string): Promise<SponsorLink> {
  return api.post(`/api/sponsor-link/`, handle ? { handle } : {});
}

export function updateSponsorLink(patch: SponsorLinkPatch): Promise<SponsorLink> {
  return api.patch(`/api/sponsor-link/`, patch);
}

export function checkHandle(
  handle: string,
  signal?: AbortSignal,
): Promise<HandleAvailability> {
  return api.get(
    `/api/sponsor-link/handle-available/?handle=${encodeURIComponent(handle)}`,
    false,
    signal,
  );
}

export function setRoleOnLink(
  jobId: string,
  showOnLink: boolean,
): Promise<{ job_id: string; show_on_link: boolean }> {
  return api.patch(`/api/sponsor-link/roles/${encodeURIComponent(jobId)}/`, {
    show_on_link: showOnLink,
  });
}

export function getLinkStats(days = 30): Promise<LinkStats> {
  return api.get(`/api/sponsor-link/stats/?days=${days}`);
}

export function getWebRequests(): Promise<{
  requests: WebRequest[];
  /** Every row listed (pending + accepted on newer servers). */
  total_count: number;
  /** Newer servers: the pending ones (what the card's "N waiting" counts). */
  pending_count?: number;
  accepted_count?: number;
}> {
  return api.get(`/api/sponsor-link/web-requests/`);
}

/** status "claimed": the person was already on BackChannel, so accepting
 *  connected you on the spot (the conversation exists now). */
export function acceptWebRequest(
  requestId: string,
): Promise<{ status: "accepted" | "claimed" | string }> {
  return api.post(
    `/api/sponsor-link/web-requests/${encodeURIComponent(requestId)}/accept/`,
  );
}

export function declineWebRequest(requestId: string): Promise<{ status: string }> {
  return api.post(
    `/api/sponsor-link/web-requests/${encodeURIComponent(requestId)}/decline/`,
  );
}

// ── Applicant side ──────────────────────────────────────────────────────

export interface PublicLinkRole {
  job_id: string;
  slug: string;
  title: string;
  location: string | null;
  work_mode: string | null;
  salary: string | null;
  level: string | null;
  employment_type: string | null;
  requested: boolean;
  matched: boolean;
}

export interface PublicSponsorLink {
  handle: string;
  url: string;
  state: "active" | "paused" | "full";
  sponsor: {
    public_name: string;
    first_name: string;
    title: string | null;
    company: string | null;
    photo_url: string | null;
    verified: boolean;
  };
  intro: string | null;
  roles: PublicLinkRole[];
  viewer: {
    is_self: boolean;
    can_request: boolean;
    reason: "self" | "own_employer" | "no_applicant_side" | null;
  };
}

/** A renamed handle answers with where it lives now (for 30 days). */
export interface LinkRedirect {
  redirect_handle: string;
}

export function isLinkRedirect(
  r: PublicSponsorLink | LinkRedirect,
): r is LinkRedirect {
  return (r as LinkRedirect).redirect_handle !== undefined;
}

export function getPublicLink(
  handle: string,
): Promise<PublicSponsorLink | LinkRedirect> {
  return api.get(`/api/links/${encodeURIComponent(handle.toLowerCase())}/`);
}

export function requestThroughLink(
  handle: string,
  jobId: string,
  note?: string,
): Promise<{ like_id: string; matched: boolean; state: "sent" }> {
  return api.post(
    `/api/links/${encodeURIComponent(handle.toLowerCase())}/request/`,
    note && note.trim() ? { job_id: jobId, note: note.trim() } : { job_id: jobId },
  );
}

/** Handle rules mirrored from the server, for instant feedback while typing. */
export const HANDLE_MIN = 3;
export const HANDLE_MAX = 30;
export function normalizeHandle(raw: string): string {
  return raw.trim().toLowerCase().replace(/[^a-z0-9-]/g, "");
}
export function handleFormatProblem(handle: string): string | null {
  if (handle.length < HANDLE_MIN) return `At least ${HANDLE_MIN} characters.`;
  if (handle.length > HANDLE_MAX) return `${HANDLE_MAX} characters at most.`;
  if (!/^[a-z0-9-]+$/.test(handle)) return "Letters, numbers and dashes only.";
  if (handle.startsWith("-") || handle.endsWith("-") || handle.includes("--"))
    return "Dashes go between letters or numbers.";
  return null;
}
