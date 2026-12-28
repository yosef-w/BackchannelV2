// The Referrals tab badge: how many rows sit under "Your move".
//
// Built with the same buildReferralRows() the list uses, from the same
// React Query entries, so the number on the tab is always exactly the
// number of rows the person finds when they open it — never "3" on the
// tab and two things inside.
//
// Conversations come from the inbox's own cache while that tab is on screen
// (its sockets keep it current, and a thread clears the instant it's read).
// Off screen those sockets are closed and the cache stands still, so then
// it's whichever is newer: that cache or this hook's light poll.

import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { getConversations } from "@/lib/api";
import {
  interestedApplicantsQuery,
  interestedSponsorsQuery,
  referralsQuery,
  sponsorRequestsQuery,
  waitlistedJobsQuery,
} from "../matches/matchesQueries";
import {
  buildReferralRows,
  threadFromRow,
  type ReferralRole,
  type ThreadLike,
} from "./referralRows";

export interface InboxSnapshot {
  rows: ThreadLike[];
  updatedAt: number;
  /** The Referrals tab is mounted, so its sockets are feeding the cache. */
  live: boolean;
}

/** MessagesView's list cache, if it exists for any user id. */
export function readInbox(client: QueryClient): InboxSnapshot | null {
  const query = client
    .getQueryCache()
    .findAll({ queryKey: ["conversations", "list"] })
    .find((q) => Array.isArray(q.state.data));
  return query
    ? {
        rows: query.state.data as ThreadLike[],
        updatedAt: query.state.dataUpdatedAt,
        live: query.getObserversCount() > 0,
      }
    : null;
}

/** Which copy of the conversations the badge counts. */
export function pickConversations(
  inbox: InboxSnapshot | null,
  polled: ThreadLike[] | undefined,
  polledAt: number,
): ThreadLike[] {
  if (inbox && (inbox.live || !polled || inbox.updatedAt >= polledAt)) {
    return inbox.rows;
  }
  return polled ?? [];
}

const sameSnapshot = (a: InboxSnapshot | null, b: InboxSnapshot | null) =>
  a === b ||
  (!!a &&
    !!b &&
    a.rows === b.rows &&
    a.updatedAt === b.updatedAt &&
    a.live === b.live);

export function useReferralsActionCount(
  role: ReferralRole,
  enabled: boolean,
): number {
  const client = useQueryClient();
  const applicant = role === "applicant";

  const { data: polled, dataUpdatedAt: polledAt } = useQuery({
    queryKey: ["conversations", "referralsBadge", role] as const,
    enabled,
    staleTime: 30_000,
    refetchInterval: 60_000,
    queryFn: async (): Promise<ThreadLike[]> => {
      try {
        const res = await getConversations({ limit: 50, offset: 0 });
        return (res.conversations || []).map((c) => threadFromRow(c, role));
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.includes("Not found") || msg.includes("404")) return [];
        throw err;
      }
    },
  });

  const [inbox, setInbox] = useState<InboxSnapshot | null>(() =>
    readInbox(client),
  );
  useEffect(() => {
    let alive = true;
    const unsubscribe = client.getQueryCache().subscribe((event) => {
      const key = event?.query?.queryKey;
      if (!Array.isArray(key) || key[0] !== "conversations" || key[1] !== "list")
        return;
      if (
        event.type !== "updated" &&
        event.type !== "added" &&
        event.type !== "removed" &&
        // The tab opening or closing changes whether the cache is live.
        event.type !== "observerAdded" &&
        event.type !== "observerRemoved"
      )
        return;
      // Can fire inside another component's render — defer the setState.
      queueMicrotask(() => {
        if (!alive) return;
        const next = readInbox(client);
        setInbox((prev) => (sameSnapshot(prev, next) ? prev : next));
      });
    });
    return () => {
      alive = false;
      unsubscribe();
    };
  }, [client]);

  const { data: referrals = [] } = useQuery({
    ...referralsQuery(role),
    enabled,
  });
  const { data: interestedSponsors = [] } = useQuery({
    ...interestedSponsorsQuery(role),
    enabled: enabled && applicant,
  });
  const { data: waitlistedJobs = [] } = useQuery({
    ...waitlistedJobsQuery(role),
    enabled: enabled && applicant,
  });
  const { data: interestedApplicants = [] } = useQuery({
    ...interestedApplicantsQuery(role),
    enabled: enabled && !applicant,
  });
  const { data: sponsorRequests = [] } = useQuery({
    ...sponsorRequestsQuery(role),
    enabled: enabled && !applicant,
  });

  const conversations = useMemo(
    () => pickConversations(inbox, polled, polledAt),
    [inbox, polled, polledAt],
  );
  return useMemo(() => {
    if (!enabled) return 0;
    return buildReferralRows({
      role,
      conversations,
      // Neither ever produces an action row on its own.
      matches: [],
      likedJobs: [],
      referrals,
      interestedSponsors,
      waitlistedJobs,
      interestedApplicants,
      sponsorRequests,
      now: Date.now(),
    }).filter((r) => r.group === "action").length;
  }, [
    enabled,
    role,
    conversations,
    referrals,
    interestedSponsors,
    waitlistedJobs,
    interestedApplicants,
    sponsorRequests,
  ]);
}
