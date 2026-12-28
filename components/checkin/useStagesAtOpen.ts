import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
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

/**
 * Where each referral stands, read fresh when a check-in sheet opens and
 * then held for the whole pass: a refetch mid-pass (every answer triggers
 * one) must not drop a card out from under the person.
 *
 * Null while loading. An empty map means the stages couldn't be read, and
 * the sheet then hides its bulk answer rather than guess.
 */
export function useStagesAtOpen(
  visible: boolean,
  role: "applicant" | "sponsor",
): Record<string, ReportedStage> | null {
  const queryClient = useQueryClient();
  const [stages, setStages] = useState<Record<string, ReportedStage> | null>(null);
  useEffect(() => {
    if (!visible) {
      setStages(null);
      return;
    }
    let alive = true;
    queryClient
      .fetchQuery({ ...referralsQuery(role), staleTime: 0, retry: false })
      .catch(
        () =>
          queryClient.getQueryData<Referral[]>(matchesScreenKeys.referrals(role)) ??
          [],
      )
      .then((rows) => {
        if (alive) setStages(byId(rows));
      });
    return () => {
      alive = false;
    };
  }, [visible, role, queryClient]);
  return stages;
}
