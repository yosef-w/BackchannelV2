// quickCheckIn — the Up next card's one-tap status update.
//
// Same endpoints, local mirror, and analytics as the full check-in sheets
// (ApplicantCheckInModal / SponsorCheckInModal), for exactly one referral:
// applicants post a single check-in, sponsors send a batch of one. Throws on
// failure so the card can stay put and say so.

import {
  trackApplicantCheckInSubmitted,
  trackCheckInFailed,
  trackSponsorBatchCheckInSubmitted,
} from "@/lib/analytics/mixpanel";
import {
  submitApplicantCheckIn,
  submitSponsorBatchCheckIn,
  type ApplicantCheckInStage,
  type SponsorCheckInStage,
} from "@/lib/api";
import { saveLocalCheckInStage } from "@/utils/checkInStageCache";
import type { ReferralRole } from "./referralRows";

export async function submitQuickCheckIn(
  referralId: string,
  stage: string,
  role: ReferralRole,
): Promise<void> {
  try {
    if (role === "applicant") {
      await submitApplicantCheckIn(referralId, stage as ApplicantCheckInStage);
      trackApplicantCheckInSubmitted({ referralId, stage, hasNote: false });
    } else {
      const res = await submitSponsorBatchCheckIn([
        { referral_id: referralId, stage: stage as SponsorCheckInStage },
      ]);
      if (typeof res?.count === "number" && res.count < 1) {
        throw new Error("That update didn't go through. Try again.");
      }
      trackSponsorBatchCheckInSubmitted({ updateCount: 1 });
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    trackCheckInFailed({ role, reason: msg || "unknown" });
    throw err;
  }
  // Mirror locally so the row moves right away (checkInStageCache.ts).
  await saveLocalCheckInStage(referralId, stage);
}
