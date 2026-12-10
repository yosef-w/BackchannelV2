// The Referrals tab badge: how many rows sit under "Action needed".
//
// Built with the same buildReferralRows() the list uses, from the same
// React Query entries, so the number on the tab is always exactly the
// number of rows the person finds when they open it — never "3" on the
// tab and two things inside.
//
// Conversations come from the inbox's own live cache once the tab has been
// opened this session (kept current by its sockets, cleared the instant a
// thread is read), and from a light poll before that.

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

/** MessagesView's live list cache, if it exists for any user id. */
function readInboxList(client: QueryClient): ThreadLike[] | null {
  const entries = client.getQueriesData<ThreadLike[]>({
    queryKey: ["conversations", "list"],
  });
  const live = entries.find(([, data]) => Array.isArray(data));
  return live ? (live[1] as ThreadLike[]) : null;
}

export function useReferralsActionCount(
  role: ReferralRole,
  enabled: boolean,
): number {
  const client = useQueryClient();
  const applicant = role === "applicant";

  const { data: polled = [] } = useQuery({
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

  const [fromInbox, setFromInbox] = useState<ThreadLike[] | null>(() =>
    readInboxList(client),
  );
  useEffect(() => {
    let alive = true;
    const unsubscribe = client.getQueryCache().subscribe((event) => {
      const key = event?.query?.queryKey;
      if (!Array.isArray(key) || key[0] !== "conversations" || key[1] !== "list")
        return;
      if (event.type !== "updated" && event.type !== "added" && event.type !== "removed")
        return;
      // Can fire inside another component's render — defer the setState.
      queueMicrotask(() => {
        if (alive) setFromInbox(readInboxList(client));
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

  const conversations = fromInbox ?? polled;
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
