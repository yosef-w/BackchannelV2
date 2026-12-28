import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  matchesScreenKeys,
  referralsQuery,
  type Referral,
} from "../matches/matchesQueries";
import type { ReportedStage } from "./checkInSession";

const byId = (rows: Referral[]): Record<string, ReportedStage> =>
  Object.fromEntries(
    rows.map((r) => [
      r.referralId,
      { stage: r.checkInStage ?? null, updatedAt: r.checkInUpdatedAt ?? null },
    ]),
  );

export interface CheckInPass {
  /** Null while loading, and when the list couldn't be read at all. */
  referrals: Referral[] | null;
  /** Where each one stands, by referral id. */
  stages: Record<string, ReportedStage>;
  /** Couldn't be read, and there's no earlier copy to fall back on. Not the
   * same as having no referrals. */
  failed: boolean;
  retry: () => void;
}

/**
 * The referrals and where each one stands, read fresh when a check-in sheet
 * opens and then held for the whole pass: a refetch mid-pass (every answer
 * triggers one) must not drop a card out from under the person.
 */
export function useStagesAtOpen(
  visible: boolean,
  role: "applicant" | "sponsor",
): CheckInPass {
  const queryClient = useQueryClient();
  const [referrals, setReferrals] = useState<Referral[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    setReferrals(null);
    setFailed(false);
    if (!visible) return;
    let alive = true;
    queryClient
      .fetchQuery({ ...referralsQuery(role), staleTime: 0, retry: false })
      .catch(() =>
        queryClient.getQueryData<Referral[]>(matchesScreenKeys.referrals(role)),
      )
      .then((rows) => {
        if (!alive) return;
        if (rows) setReferrals(rows);
        else setFailed(true);
      });
    return () => {
      alive = false;
    };
  }, [visible, role, queryClient, attempt]);
  const stages = useMemo(() => byId(referrals ?? []), [referrals]);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  return { referrals, stages, failed, retry };
}
