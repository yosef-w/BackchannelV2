// usePublicLink — loads one sponsor link for the sheet and owns the ask.
//
// The query follows a renamed handle on its own (lib/sponsorLinkFlow
// loadLink), so everything downstream uses `data.handle`, never the URL's.
// The ask is guarded twice against a double submit: a ref (synchronous,
// survives a fast double tap before React re-renders) and `sending`.

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useRef, useState } from "react";
import { trackLinkRequestFailed, trackLinkRequestSent } from "@/lib/analytics/mixpanel";
import { requestThroughLink } from "@/lib/sponsorLinks";
import {
  applyFailure,
  firstNameOf,
  loadFailure,
  loadLink,
  markRequested,
  requestFailure,
  type LoadedLink,
  type RequestFailure,
} from "@/lib/sponsorLinkFlow";
import { matchesScreenKeys } from "@/components/matches/matchesQueries";
import { useLinkLikedJobs } from "@/lib/linkLikedJobs";

export const sponsorLinkKey = (handle: string, side: string | null) =>
  ["sponsorLink", handle, side ?? "none"] as const;

export type AskResult =
  | { ok: true; matched: boolean }
  | { ok: false; failure: RequestFailure };

export function usePublicLink(handle: string, side: string | null, enabled = true) {
  const queryClient = useQueryClient();
  const key = sponsorLinkKey(handle, side);
  const query = useQuery({
    queryKey: key,
    queryFn: () => loadLink(handle),
    enabled,
    // A link is cheap to re-read and its state (paused, full) changes:
    // refresh when the sheet comes back, never show a stale "can ask".
    staleTime: 15_000,
    // Retry a network blip once; a 404 is an answer, not a failure, and a
    // session that couldn't be refreshed won't be fixed by asking again.
    retry: (count, error) => {
      const f = loadFailure(error);
      return count < 1 && f !== "not_found" && f !== "session";
    },
  });

  const [sending, setSending] = useState(false);
  const inFlight = useRef(false);

  const ask = useCallback(
    async (jobId: string, note: string, ref: string | null): Promise<AskResult> => {
      const data = queryClient.getQueryData<LoadedLink>(key);
      if (!data || inFlight.current) {
        return {
          ok: false,
          failure: {
            code: "busy",
            message: "",
            effect: { type: "retry" },
          },
        };
      }
      inFlight.current = true;
      setSending(true);
      try {
        const res = await requestThroughLink(data.handle, jobId, note);
        // Never through lib/dailyLikeLimit: a link request doesn't spend
        // one of today's likes (the server doesn't count it either).
        queryClient.setQueryData<LoadedLink>(key, (prev) =>
          prev ? markRequested(prev, jobId, !!res?.matched) : prev,
        );
        // The Referrals tab's "Waiting to hear back" row, and the deck
        // (this role is liked now), refresh on their next read.
        queryClient.invalidateQueries({ queryKey: matchesScreenKeys.root }).catch(() => {});
        // Connected straight away: the conversation exists now, and the
        // Referrals list and its badge read ["conversations", …].
        if (res?.matched) {
          queryClient.invalidateQueries({ queryKey: ["conversations"] }).catch(() => {});
        }
        // The Home deck must not offer this role again (lib/linkLikedJobs).
        useLinkLikedJobs.getState().add(String(jobId));
        trackLinkRequestSent({ jobId, hasNote: !!note.trim(), ref });
        return { ok: true, matched: !!res?.matched };
      } catch (e) {
        const failure = requestFailure(
          e,
          firstNameOf(data.link),
          data.link.sponsor?.company ?? null,
        );
        trackLinkRequestFailed({ code: failure.code, jobId });
        queryClient.setQueryData<LoadedLink>(key, (prev) =>
          prev ? applyFailure(prev, jobId, failure) : prev,
        );
        if (failure.effect.type === "reload") {
          queryClient.invalidateQueries({ queryKey: key }).catch(() => {});
        }
        return { ok: false, failure };
      } finally {
        inFlight.current = false;
        setSending(false);
      }
    },
    // key is derived from handle + side
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [queryClient, handle, side],
  );

  return { ...query, ask, sending };
}
