// sponsorLinkFlow — the decisions behind the applicant's side of a sponsor
// link, pure so every state is testable without rendering:
//
//   viewerGate      who's looking, and whether they can ask from this side
//   loadLink        GET the link, following a renamed handle transparently
//   screenState     API result (+ the role the URL named) → what to show
//   requestFailure  a failed ask → what to say and what changes on screen
//   roleFacts       a link role → the job card's view model
//
// Copy lives here too, so the words for each state are reviewed in one
// place: plain, warm, short, and never more revealing than the sponsor
// would want (a "no" never says why beyond what's already public).

import type { JobFacts } from "@/components/home/applicant/jobFacts";
import { shortLevel, shortLocation } from "@/components/home/applicant/jobFacts";
import { joinFacts } from "@/components/home/dossierFacts";
import type { StatCell } from "@/components/home/sponsor/model";
import {
  getPublicLink,
  isLinkRedirect,
  linkError,
  sessionErrorMessage,
  type PublicLinkRole,
  type PublicSponsorLink,
} from "@/lib/sponsorLinks";
import { addableRole, holdsBoth, type Role } from "@/lib/sides";
import { roleSlugPrefix } from "@/lib/pendingSponsorLink";

// ── Who's looking ───────────────────────────────────────────────────────

export type ViewerGate =
  /** Signed in on the job-search side: the full flow. */
  | "applicant"
  /** Holds a job search, but is on the sponsor side right now. */
  | "switch_side"
  /** Sponsor only, and can add a job search here. */
  | "add_side"
  /** Sponsor only, and adding a side isn't available. */
  | "sponsor_only";

export function viewerGate(args: {
  role: Role | null;
  roles: readonly Role[];
  canAddSide: boolean;
}): ViewerGate {
  const { role, roles, canAddSide } = args;
  if (role === "Applicant" || (!role && roles.includes("Applicant"))) return "applicant";
  if (holdsBoth(roles)) return "switch_side";
  if (canAddSide && addableRole(roles)) return "add_side";
  // A brand-new account whose role hasn't loaded yet reads as applicant
  // (that's the only side sign-up from a link creates).
  if (!role && roles.length === 0) return "applicant";
  return "sponsor_only";
}

// ── The /r/... doorway route ────────────────────────────────────────────

export type LinkRouteDecision = "invalid" | "wait" | "leave" | "leave_saved_toast" | "landing";

/** What the route does, once (components/openLink/LinkRouteScreen). */
export function linkRouteDecision(args: {
  valid: boolean;
  authLoading: boolean;
  authenticated: boolean;
  canGoBack: boolean;
}): LinkRouteDecision {
  if (!args.valid) return "invalid";
  if (args.authLoading) return "wait";
  if (args.authenticated) return "leave";
  return args.canGoBack ? "leave_saved_toast" : "landing";
}

// ── Loading ─────────────────────────────────────────────────────────────

export interface LoadedLink {
  /** The handle the data came from (differs from the URL's after a rename). */
  handle: string;
  link: PublicSponsorLink;
  /** True when we followed a rename to get here. */
  redirected: boolean;
}

/** Renames chain at most this far before we call it not found. */
const MAX_REDIRECTS = 2;

export class LinkGoneError extends Error {
  status = 404;
  constructor() {
    super("Not found");
    this.name = "LinkGoneError";
  }
}

export async function loadLink(
  handle: string,
  fetcher: typeof getPublicLink = getPublicLink,
): Promise<LoadedLink> {
  let current = handle;
  const seen = new Set<string>();
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    seen.add(current);
    const res = await fetcher(current);
    if (!isLinkRedirect(res)) {
      return { handle: current, link: res, redirected: current !== handle };
    }
    const next = (res.redirect_handle || "").trim().toLowerCase();
    if (!next || seen.has(next)) break;
    current = next;
  }
  throw new LinkGoneError();
}

// ── What to show ────────────────────────────────────────────────────────

export type LoadFailure = "not_found" | "offline" | "session" | "server";

export function loadFailure(e: unknown): LoadFailure {
  if (e instanceof LinkGoneError) return "not_found";
  const err = linkError(e);
  if (!err) return sessionErrorMessage(e) ? "session" : "offline"; // no response
  if (err.status === 404 || err.status === 410) return "not_found";
  return "server";
}

export type LinkScreen =
  | { kind: "loading" }
  | {
      kind: "error";
      failure: Exclude<LoadFailure, "not_found">;
      /** The words to show for a "session" failure (lib/api.ts's own). */
      message?: string;
    }
  | { kind: "not_found" }
  | { kind: "self"; link: PublicSponsorLink }
  | {
      kind: "sponsor";
      link: PublicSponsorLink;
      /** The URL named a role that's no longer on the link. */
      closedRole: boolean;
      /** Why this viewer can't ask, when they can't. */
      blocked: "own_employer" | "no_applicant_side" | null;
    }
  | { kind: "role"; link: PublicSponsorLink; role: PublicLinkRole };

/** The role a URL slug names: exact slug first, else the job-id prefix (a
 * renamed title keeps the same job). */
export function findRole(
  roles: readonly PublicLinkRole[],
  slug: string | null | undefined,
): PublicLinkRole | null {
  if (!slug) return null;
  const exact = roles.find((r) => r.slug === slug);
  if (exact) return exact;
  const prefix = roleSlugPrefix(slug);
  if (!prefix) return null;
  return (
    roles.find(
      (r) =>
        roleSlugPrefix(r.slug) === prefix ||
        r.job_id.replace(/-/g, "").toLowerCase().startsWith(prefix),
    ) ?? null
  );
}

export function screenState(args: {
  loading: boolean;
  error: unknown;
  data: LoadedLink | undefined;
  roleSlug: string | null;
}): LinkScreen {
  const { loading, error, data, roleSlug } = args;
  if (data) {
    const { link } = data;
    if (link.viewer?.is_self || link.viewer?.reason === "self") {
      return { kind: "self", link };
    }
    const reason = link.viewer?.can_request === false ? link.viewer.reason : null;
    const blocked =
      reason === "own_employer" || reason === "no_applicant_side" ? reason : null;
    const role = findRole(link.roles, roleSlug);
    // A link to one role opens on that role — unless there's nothing the
    // viewer could do there, where the sponsor view explains why.
    if (role && !blocked) return { kind: "role", link, role };
    return {
      kind: "sponsor",
      link,
      closedRole: !!roleSlug && !role,
      blocked,
    };
  }
  if (error) {
    const failure = loadFailure(error);
    if (failure === "not_found") return { kind: "not_found" };
    if (failure === "session") {
      return { kind: "error", failure, message: sessionErrorMessage(error) ?? undefined };
    }
    return { kind: "error", failure };
  }
  void loading;
  return { kind: "loading" };
}

/** `link_opened.state` for analytics. */
export function openedState(screen: LinkScreen): string {
  switch (screen.kind) {
    case "role":
    case "sponsor":
      if (screen.kind === "sponsor" && screen.blocked) return screen.blocked;
      if (screen.kind === "sponsor" && screen.closedRole) return "closed_role";
      return screen.link.state;
    case "error":
      return screen.failure;
    default:
      return screen.kind;
  }
}

// ── Asking ──────────────────────────────────────────────────────────────

export type RoleAskState =
  | "can_ask"
  | "requested"
  | "matched"
  | "paused"
  | "full"
  | "blocked";

export function roleAskState(
  link: PublicSponsorLink,
  role: PublicLinkRole,
): RoleAskState {
  if (role.matched) return "matched";
  if (role.requested) return "requested";
  if (link.viewer?.can_request === false) return "blocked";
  if (link.state === "paused") return "paused";
  if (link.state === "full") return "full";
  return "can_ask";
}

export interface RequestFailure {
  /** Analytics code. */
  code: string;
  /** Shown inline on the screen the person is on. */
  message: string;
  /** What the screen should now believe. */
  effect:
    | { type: "retry" } // nothing changed; keep the note, try again
    | { type: "mark_requested" }
    | { type: "link_state"; state: "paused" | "full" }
    | { type: "reload" }; // the role or link is gone; refetch
}

export function requestFailure(
  e: unknown,
  firstName: string,
  company: string | null,
): RequestFailure {
  const err = linkError(e);
  const session = err ? null : sessionErrorMessage(e);
  if (session) {
    return { code: "session", message: session, effect: { type: "retry" } };
  }
  if (!err) {
    return {
      code: "network",
      message: "Couldn't send. Check your connection and try again.",
      effect: { type: "retry" },
    };
  }
  switch (err.code) {
    case "already_requested":
      return {
        code: "already_requested",
        message: `You've already asked ${firstName} about this role.`,
        effect: { type: "mark_requested" },
      };
    case "full":
      return {
        code: "full",
        message: `${firstName} has a full plate right now. Check back soon.`,
        effect: { type: "link_state", state: "full" },
      };
    case "paused":
      return {
        code: "paused",
        message: `${firstName} isn't taking requests right now. Check back soon.`,
        effect: { type: "link_state", state: "paused" },
      };
    case "self":
      return {
        code: "self",
        message: "That's your own link.",
        effect: { type: "reload" },
      };
    case "own_employer":
      return {
        code: "own_employer",
        message: company
          ? `You already work at ${company}, so ${firstName} can't refer you there.`
          : `${firstName} can't refer you at your own company.`,
        effect: { type: "reload" },
      };
    case "no_applicant_side":
      return {
        code: "no_applicant_side",
        message: "Switch to your job search to ask for a referral.",
        effect: { type: "reload" },
      };
    case "note_objectionable":
    case "note_too_long":
      // The note itself was refused; the request can go through once
      // it's reworded, so say so instead of blaming the server.
      return {
        code: err.code,
        message:
          err.code === "note_too_long"
            ? "Your note is too long. Shorten it and try again."
            : err.message || "Please rephrase your note.",
        effect: { type: "retry" },
      };
    default:
      break;
  }
  if (err.status === 400 && err.message) {
    // Any other validation error: the server's message is written for people.
    return { code: err.code ?? "http_400", message: err.message, effect: { type: "retry" } };
  }
  if (err.status === 404) {
    return {
      code: "not_found",
      message: `This role isn't on ${firstName}'s link anymore.`,
      effect: { type: "reload" },
    };
  }
  if (err.status === 429) {
    return {
      code: "rate_limited",
      message: "Too many tries. Give it a minute, then try again.",
      effect: { type: "retry" },
    };
  }
  return {
    code: err.status >= 500 ? "server" : `http_${err.status}`,
    message: "Something went wrong on our side. Try again in a moment.",
    effect: { type: "retry" },
  };
}

/** Apply a failure's effect to the cached link (pure). */
export function applyFailure(
  data: LoadedLink,
  jobId: string,
  failure: RequestFailure,
): LoadedLink {
  const { effect } = failure;
  if (effect.type === "mark_requested") {
    return {
      ...data,
      link: {
        ...data.link,
        roles: data.link.roles.map((r) =>
          r.job_id === jobId ? { ...r, requested: true } : r,
        ),
      },
    };
  }
  if (effect.type === "link_state") {
    return { ...data, link: { ...data.link, state: effect.state } };
  }
  return data;
}

/** After a successful ask (pure). */
export function markRequested(data: LoadedLink, jobId: string, matched: boolean): LoadedLink {
  return {
    ...data,
    link: {
      ...data.link,
      roles: data.link.roles.map((r) =>
        r.job_id === jobId ? { ...r, requested: true, matched: r.matched || matched } : r,
      ),
    },
  };
}

// ── Copy ────────────────────────────────────────────────────────────────

export const NOTE_MAX = 500;

export function firstNameOf(link: PublicSponsorLink): string {
  const f = (link.sponsor?.first_name || "").trim();
  if (f) return f;
  const p = (link.sponsor?.public_name || "").trim().split(/\s+/)[0];
  return p || "They";
}

/** "Product Design Lead · Lumen" */
export function sponsorLine(link: PublicSponsorLink): string {
  return joinFacts([link.sponsor?.title, link.sponsor?.company]);
}

/** One line under a role row: "New York · Hybrid · $165–190k". */
export function roleLine(role: PublicLinkRole): string {
  return joinFacts([shortLocation(role.location), role.work_mode, role.salary]);
}

/** What a role's status reads as, on its row and its card. */
export function roleStatusLabel(state: RoleAskState): string | null {
  switch (state) {
    case "requested":
      return "You asked";
    case "matched":
      return "Connected";
    default:
      return null;
  }
}

/** The banner for a link that isn't taking requests. */
export function closedBanner(link: PublicSponsorLink): string | null {
  if (link.state === "paused" || link.state === "full") {
    return "Not taking requests right now · Check back soon";
  }
  return null;
}

export function blockedCopy(
  blocked: "own_employer" | "no_applicant_side",
  link: PublicSponsorLink,
): string {
  const first = firstNameOf(link);
  if (blocked === "own_employer") {
    const company = link.sponsor?.company;
    return company
      ? `You already work at ${company}, so ${first} can't refer you there. You can still look around.`
      : `${first} can't refer you at your own company.`;
  }
  return "Switch to your job search to ask for a referral.";
}

// ── The job card ────────────────────────────────────────────────────────

export function roleFacts(link: PublicSponsorLink, role: PublicLinkRole): JobFacts {
  const company = (link.sponsor?.company || "").trim();
  const where = joinFacts([role.work_mode, shortLocation(role.location)]);
  const ledger: StatCell[] = [];
  if (role.salary) ledger.push({ label: "Salary", value: role.salary });
  if (where) ledger.push({ label: "Where", value: where });
  const level = shortLevel(role.level);
  if (level) ledger.push({ label: "Level", value: level });
  if (role.employment_type) ledger.push({ label: "Type", value: role.employment_type });
  const first = firstNameOf(link);
  const intro = (link.intro || "").trim();
  return {
    id: role.job_id,
    title: role.title,
    company,
    logoUrl: "",
    subline: joinFacts([company, shortLocation(role.location)]),
    brief: "",
    sponsor: {
      name: link.sponsor?.public_name || first,
      firstName: first,
      detail: "Via their link",
      image: link.sponsor?.photo_url || "",
      canRefer: true,
      verified: !!link.sponsor?.verified,
      userId: null,
    },
    unsponsored: false,
    ledger,
    fitLine: null,
    fitStrong: false,
    skillsMatched: [],
    skillsOther: [],
    needs: [],
    quote: intro ? { question: "", answer: intro } : null,
    moreQuotes: [],
    insights: [],
    perks: [],
    fullRead: [],
    companyDescription: "",
    sourceUrl: "",
  };
}
