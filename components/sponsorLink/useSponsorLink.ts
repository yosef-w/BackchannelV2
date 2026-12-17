// Sponsor Links, sponsor side: the one query behind the Account card, the
// settings screen and the web-requests screen, plus the optimistic patch
// helpers they share.
//
// Feature-off rule (docs: Sponsor Links contract): a 404 from
// GET /api/sponsor-link/ means the server flag is off, and the app renders
// NOTHING. A network error or 5xx with nothing cached also renders nothing:
// while the flag is off in prod we can't tell "server down" from "feature
// off", and a "Couldn't load your referral link" card would announce a
// feature nobody has. With cached data, a failed refetch keeps the card.

import { useCallback, useMemo } from "react";
import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import {
  getMySponsorLink,
  isNotFound,
  linkError,
  sessionErrorMessage,
  setRoleOnLink,
  updateSponsorLink,
  type MySponsorLinkResponse,
  type SponsorLink,
  type SponsorLinkPatch,
} from "@/lib/sponsorLinks";
import { trackLinkSettingsChanged } from "@/lib/analytics/mixpanel";
import { useToastStore } from "@/stores/useToastStore";
import { useUserProfileStore } from "@/stores/useUserProfileStore";

export const sponsorLinkKeys = {
  all: ["sponsor-link"] as const,
  me: (userId: string | null) => ["sponsor-link", "me", userId ?? "anon"] as const,
  webRequests: (userId: string | null) =>
    ["sponsor-link", "web-requests", userId ?? "anon"] as const,
};

/** Don't retry a 404 (feature off) or any 4xx; retry a flaky network twice. */
export function retryLinkQuery(failureCount: number, error: unknown): boolean {
  const e = linkError(error);
  if (e && e.status >= 400 && e.status < 500) return false;
  return failureCount < 2;
}

/** What GET /api/sponsor-link/ means when it 404s: the feature is off. */
export const LINK_UNAVAILABLE: MySponsorLinkResponse = {
  eligible: false,
  reason: null,
  link: null,
  unavailable: true,
};

/** How long a "feature off" answer is trusted before asking again. */
export const UNAVAILABLE_STALE_MS = 30 * 60_000;

/**
 * GET the sponsor's link, with a 404 (flag off) turned into a cached
 * LINK_UNAVAILABLE answer instead of an error. An error is always stale,
 * so it was re-asked on every mount and every return to the app — each
 * one a failed request in the logs and a Mixpanel "API Error" — for every
 * sponsor, for as long as the flag is off.
 */
export async function fetchMySponsorLink(): Promise<MySponsorLinkResponse> {
  try {
    return await getMySponsorLink();
  } catch (e) {
    if (isNotFound(e)) return LINK_UNAVAILABLE;
    throw e;
  }
}

export function useMySponsorLink(enabled = true) {
  const userId = useUserProfileStore((s) => s.userId);
  return useQuery({
    queryKey: sponsorLinkKeys.me(userId),
    queryFn: fetchMySponsorLink,
    enabled,
    staleTime: (q) => (q.state.data?.unavailable ? UNAVAILABLE_STALE_MS : 30_000),
    // Kept while nothing shows it too (leaving the Account tab), so the
    // answer isn't dropped and re-asked after the default 5 minutes.
    gcTime: UNAVAILABLE_STALE_MS,
    retry: retryLinkQuery,
  });
}

export type LinkCardState =
  | { kind: "hidden" }
  | { kind: "locked" }
  | { kind: "create"; suggested: string | null }
  | { kind: "ready"; link: SponsorLink };

/** What the Account card shows, from the query's current snapshot. Pure. */
export function cardStateFrom(q: {
  data?: MySponsorLinkResponse | undefined;
  error?: unknown;
}): LinkCardState {
  const d = q.data;
  if (!d || d.unavailable) return { kind: "hidden" }; // loading, feature off, or no cache + error
  if (d.link) return { kind: "ready", link: d.link };
  if (!d.eligible) {
    // Only a missing work-email verification is something they can fix here.
    return d.reason === "verify_work_email" ? { kind: "locked" } : { kind: "hidden" };
  }
  return { kind: "create", suggested: d.suggested_handle ?? null };
}

/** A link's state for analytics / the status chip. */
export function linkMode(link: SponsorLink): "active" | "paused" | "off" | "full" {
  if (link.status === "off") return "off";
  if (link.status === "paused") return "paused";
  return link.open_count >= link.max_open ? "full" : "active";
}

/**
 * Plain-language message for a failed link call. Offline and server
 * errors get their own line; field errors use the server's codes.
 */
export function linkErrorMessage(e: unknown, fallback = "Couldn't save that. Try again."): string {
  const err = linkError(e);
  if (!err) {
    // The session couldn't be refreshed: say that, not "offline".
    const session = sessionErrorMessage(e);
    if (session) return session;
    // fetch() rejects with a TypeError when there's no connection; our
    // client turns timeouts into AbortErrors.
    return "You're offline, or the connection dropped. Try again in a moment.";
  }
  switch (err.code) {
    case "handle_taken":
      return "That handle is taken.";
    case "handle_reserved":
      return "That handle is reserved.";
    case "handle_invalid":
      return "Letters, numbers and dashes only.";
    case "intro_too_long":
      return "Your intro is over 280 characters.";
    default:
      break;
  }
  if (err.status >= 500) return "Something went wrong on our side. Try again in a moment.";
  if (err.status === 404) return "Your referral link isn't available right now.";
  return err.message || fallback;
}

function readLink(qc: QueryClient, key: readonly unknown[]): MySponsorLinkResponse | undefined {
  return qc.getQueryData<MySponsorLinkResponse>(key);
}

function writeLink(
  qc: QueryClient,
  key: readonly unknown[],
  update: (link: SponsorLink) => SponsorLink,
) {
  qc.setQueryData<MySponsorLinkResponse>(key, (prev) =>
    prev && prev.link ? { ...prev, link: update(prev.link) } : prev,
  );
}

/**
 * Settings writes go out one at a time, in the order they were made, so a
 * slow answer can never land after (and undo) a later change. Shared by
 * every editor on screen (the handle field and the rest of settings).
 */
let writeChain: Promise<unknown> = Promise.resolve();
export function enqueueLinkWrite<T>(task: () => Promise<T>): Promise<T> {
  const run = writeChain.then(task, task);
  writeChain = run.catch(() => undefined);
  return run;
}

/** Fields the server derives from a patch and that we take back with it. */
function derivedFrom(server: SponsorLink, fields: SponsorLinkPatch, cached: SponsorLink): Partial<SponsorLink> {
  const out: Partial<SponsorLink> = {};
  if ("handle" in fields) {
    out.url = server.url;
    // Role URLs move with the handle; whether each role shows is ours.
    const urls = new Map(server.roles.map((r) => [r.job_id, r.url]));
    out.roles = cached.roles.map((r) => (urls.has(r.job_id) ? { ...r, url: urls.get(r.job_id) as string } : r));
  }
  if ("name_display" in fields) out.public_name = server.public_name;
  return out;
}

/**
 * Optimistic edits to the cached link. Each call applies the change at
 * once, queues the write behind any earlier one, and on success merges
 * back only what it changed (plus what the server derives from it, e.g.
 * the url after a handle change) — so one save's answer never overwrites a
 * different field changed meanwhile. On failure it puts the previous value
 * back, unless a later change has already replaced it, and says why in a
 * toast. Resolves true/false.
 */
export function useLinkEditor() {
  const qc = useQueryClient();
  const userId = useUserProfileStore((s) => s.userId);
  const showToast = useToastStore((s) => s.showToast);
  const key = useMemo(() => sponsorLinkKeys.me(userId), [userId]);

  const patch = useCallback(
    async (
      fields: SponsorLinkPatch,
      opts: { field?: string; quiet?: boolean; optimistic?: boolean } = {},
    ): Promise<boolean> => {
      // A refetch in flight would land on top of the optimistic value.
      await qc.cancelQueries({ queryKey: key });
      const before = readLink(qc, key)?.link ?? null;
      const optimistic = opts.optimistic !== false;
      if (optimistic) writeLink(qc, key, (l) => ({ ...l, ...fields }));
      return enqueueLinkWrite(async () => {
        try {
          const next = await updateSponsorLink(fields);
          if (next && typeof next === "object" && "handle" in next) {
            writeLink(qc, key, (l) => ({
              ...l,
              ...pick(next, fields),
              ...derivedFrom(next, fields, l),
            }));
          } else if (!optimistic) {
            writeLink(qc, key, (l) => ({ ...l, ...fields }));
          }
          trackLinkSettingsChanged({ field: opts.field ?? Object.keys(fields).join(",") });
          return true;
        } catch (e) {
          if (before && optimistic) {
            writeLink(qc, key, (l) => {
              // Roll back only the fields still showing this change.
              const back: Record<string, unknown> = {};
              const cur = l as unknown as Record<string, unknown>;
              const mine = fields as Record<string, unknown>;
              const prev = before as unknown as Record<string, unknown>;
              for (const k of Object.keys(fields)) if (cur[k] === mine[k]) back[k] = prev[k];
              return { ...l, ...back };
            });
          }
          if (!opts.quiet) showToast(linkErrorMessage(e), "error");
          if (isNotFound(e)) qc.invalidateQueries({ queryKey: sponsorLinkKeys.all });
          return false;
        }
      });
    },
    [qc, key, showToast],
  );

  const setRole = useCallback(
    async (jobId: string, show: boolean): Promise<boolean> => {
      const set = (v: boolean, onlyIf?: boolean) =>
        writeLink(qc, key, (l) => ({
          ...l,
          roles: l.roles.map((r) =>
            r.job_id === jobId && (onlyIf === undefined || r.show_on_link === onlyIf)
              ? { ...r, show_on_link: v }
              : r,
          ),
        }));
      await qc.cancelQueries({ queryKey: key });
      set(show);
      return enqueueLinkWrite(async () => {
        try {
          const res = await setRoleOnLink(jobId, show);
          // Adopt the server's answer for this role only.
          if (res && typeof res.show_on_link === "boolean") set(res.show_on_link, show);
          trackLinkSettingsChanged({ field: "role" });
          return true;
        } catch (e) {
          set(!show, show);
          showToast(linkErrorMessage(e), "error");
          return false;
        }
      });
    },
    [qc, key, showToast],
  );

  /** Swap in a link the server just returned (create). */
  const adopt = useCallback(
    (link: SponsorLink) => {
      qc.setQueryData<MySponsorLinkResponse>(key, (prev) => ({
        eligible: true,
        reason: null,
        suggested_handle: null,
        ...(prev ?? {}),
        link,
      }));
    },
    [qc, key],
  );

  return { patch, setRole, adopt, queryKey: key };
}

/** The values of just the patched fields, from a link. */
function pick(link: SponsorLink, fields: SponsorLinkPatch): SponsorLinkPatch {
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(fields)) out[k] = (link as unknown as Record<string, unknown>)[k];
  return out as SponsorLinkPatch;
}
