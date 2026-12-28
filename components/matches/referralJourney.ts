import { stageInfo } from "../referrals/referralRows";
import type { JourneyStep } from "./JobSheetKit";
import type { Referral } from "./matchesQueries";

/**
 * The step after "Referred" on a referral's timeline, from the latest
 * reported stage. It used to say "Hiring team review: In progress" for
 * every referral, including ones already hired or closed.
 */
export function afterReferredStep(
  referral: Pick<Referral, "status" | "checkInStage">,
): JourneyStep {
  const stage = stageInfo(referral);
  if (stage.closed) return { label: stage.label, state: "done" };
  if (stage.step === 2) {
    return { label: stage.label, sub: "Interviewing", state: "active" };
  }
  if (stage.step === 3) return { label: stage.label, state: "active" };
  return { label: "Hiring team review", sub: "No update yet", state: "active" };
}
