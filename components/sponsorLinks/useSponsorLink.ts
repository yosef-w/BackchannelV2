// useSponsorLink — loads one sponsor link for the sheet and owns the ask.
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

export const sponsorLinkKey = (handle: string, side: string | null) =>
  ["sponsorLink", handle, side ?? "none"] as const;

export type AskResult =
  | { ok: true; matched: boolean }
  | { ok: false; failure: RequestFailure };

export function useSponsorLink(handle: string, side: string | null, enabled = true) {
  const queryClient = useQueryClient();
  const key = sponsorLinkKey(handle, side);
  const query = useQuery({
    queryKey: key,
    queryFn: () => loadLink(handle),
    enabled,
    // A link is cheap to re-read and its state (paused, full) changes:
    // refresh when the sheet comes back, never show a stale "can ask".
    staleTime: 15_000,
    // Retry a network blip once; a 404 is an answer, not a failure.
    retry: (count, error) => count < 1 && loadFailure(error) !== "not_found",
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
