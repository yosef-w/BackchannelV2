// What the sheets a sponsor opens from a card say about someone, read the
// same way the card reads it so the two can't disagree.

import type { PublicProfileResponse } from "@/lib/api";
import { experienceSpanYears } from "../home/dossierFacts";
import { enrichedFromPublicProfile } from "../home/sponsor/enrichedProfile";
import { referralCandidate } from "../messages/referralCandidate";

/** The job they hold now. Many people list it without a CURRENT_ROLE. */
export function currentRoleText(
  profile: PublicProfileResponse | null | undefined,
): string {
  if (!profile) return "";
  return referralCandidate({
    CURRENT_ROLE: profile.applicant_profile?.CURRENT_ROLE,
    PROFESSIONAL_EXPERIENCES: enrichedFromPublicProfile(profile).experiences,
  }).currentRole;
}

/** Counted from their job dates, else the figure their résumé gave. */
export function experienceYears(
  profile: PublicProfileResponse | null | undefined,
): number | null {
  if (!profile) return null;
  const { experiences, yearsExperience } = enrichedFromPublicProfile(profile);
  const span = experienceSpanYears(experiences);
  if (span !== null) return span;
  return yearsExperience != null && yearsExperience >= 0
    ? Math.floor(yearsExperience)
    : null;
}

/** "Under a year", "1 year", "8 years"; "" when it isn't known. */
export function experienceYearsText(
  profile: PublicProfileResponse | null | undefined,
): string {
  const years = experienceYears(profile);
  if (years === null) return "";
  if (years <= 0) return "Under a year";
  return years === 1 ? "1 year" : `${years} years`;
}
