// useCheckInReferrals — what the shell needs to know about referrals: the
// counts behind the TopBar's check-in icon, and the reminder to check in.
//
// Reads the same cached list as the Referrals tab, so a referral just made,
// updated or withdrawn anywhere shows here straight away, and a failed
// refresh keeps the last good list instead of hiding the icon.

import { cancelCheckInNudges, scheduleCheckInNudges } from "@/lib/checkInNudges";
import { getLocalCheckInStages } from "@/utils/checkInStageCache";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo } from "react";
import { isStale, lastCheckInTimes } from "../checkin/checkInSession";
import { referralsQuery } from "../matches/matchesQueries";
import { stageInfo } from "../referrals/referralRows";
import type { UserType } from "./ShellContext";

export function useCheckInReferrals(userType: UserType, enabled: boolean) {
  const { data: referrals } = useQuery({ ...referralsQuery(userType), enabled });
  const times = useMemo(() => lastCheckInTimes(referrals ?? []), [referrals]);

  // One pending reminder per role; scheduling replaces the last one, so this
  // is safe to repeat. Undefined means "not loaded", which says nothing about
  // whether there are referrals: cancelling then would lose a real reminder.
  useEffect(() => {
    if (!referrals) return;
    if (!referrals.length) {
      cancelCheckInNudges(userType);
      return;
    }
    getLocalCheckInStages().then((stages) => {
      scheduleCheckInNudges(userType, referrals, times, stages);
    });
  }, [referrals, times, userType]);

  // Finished ones aren't in the sheet, so counting them badged an icon that
  // opened on nothing.
  const live = (referrals ?? []).filter(
    (r) => (r.status || "").toUpperCase() === "REFERRED" && !stageInfo(r).closed,
  );
  return {
    referralCount: referrals?.length ?? 0,
    activeReferralCount: live.length,
    staleReferralCount: live.filter((r) => isStale(r, times)).length,
  };
}
