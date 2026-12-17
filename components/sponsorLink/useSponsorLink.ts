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

export function useMySponsorLink(enabled = true) {
  const userId = useUserProfileStore((s) => s.userId);
  return useQuery({
    queryKey: sponsorLinkKeys.me(userId),
    queryFn: getMySponsorLink,
    enabled,
    staleTime: 30_000,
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
  if (!d) return { kind: "hidden" }; // loading, feature off, or no cache + error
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
 * Optimistic edits to the cached link. Each call applies the change at
 * once, sends it, adopts the server's link on success, and on failure puts
 * the previous value back and says why in a toast. Resolves true/false.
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
      const before = readLink(qc, key)?.link ?? null;
      if (opts.optimistic !== false) {
        writeLink(qc, key, (l) => ({ ...l, ...fields }));
      }
      try {
        const next = await updateSponsorLink(fields);
        // The PATCH answers with the full link — keep what the server says.
        if (next && typeof next === "object" && "handle" in next) {
          writeLink(qc, key, () => next);
        }
        trackLinkSettingsChanged({ field: opts.field ?? Object.keys(fields).join(",") });
        return true;
      } catch (e) {
        if (before) writeLink(qc, key, (l) => ({ ...l, ...pick(before, fields) }));
        if (!opts.quiet) showToast(linkErrorMessage(e), "error");
        if (isNotFound(e)) qc.invalidateQueries({ queryKey: sponsorLinkKeys.all });
        return false;
      }
    },
    [qc, key, showToast],
  );

  const setRole = useCallback(
    async (jobId: string, show: boolean): Promise<boolean> => {
      const flip = (v: boolean) =>
        writeLink(qc, key, (l) => ({
          ...l,
          roles: l.roles.map((r) => (r.job_id === jobId ? { ...r, show_on_link: v } : r)),
        }));
      flip(show);
      try {
        await setRoleOnLink(jobId, show);
        trackLinkSettingsChanged({ field: "role" });
        return true;
      } catch (e) {
        flip(!show);
        showToast(linkErrorMessage(e), "error");
        return false;
      }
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

/** The previous values of just the patched fields, for rollback. */
function pick(link: SponsorLink, fields: SponsorLinkPatch): SponsorLinkPatch {
  const out: Record<string, unknown> = {};
  for (const k of Object.keys(fields)) out[k] = (link as unknown as Record<string, unknown>)[k];
  return out as SponsorLinkPatch;
}
