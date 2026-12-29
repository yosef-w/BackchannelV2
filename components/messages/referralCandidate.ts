// The candidate's background as the signing screen and the referral packet
// show it. Résumé-filled profiles store rows in a different shape from ones
// edited in the app, so both go through utils/profileEntries first.

import {
  filledEntries,
  normalizeEducation,
  normalizeExperience,
} from "@/utils/profileEntries";

interface CandidateFields {
  CURRENT_ROLE?: string | null;
  PROFESSIONAL_EXPERIENCES?: unknown;
  EDUCATION_ENTRIES?: unknown;
}

export interface EntryLine {
  title: string;
  meta: string;
}

const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const join = (parts: string[], by: string) => parts.filter(Boolean).join(by);

export function referralCandidate(ap: CandidateFields | null | undefined) {
  const experiences = filledEntries(
    list(ap?.PROFESSIONAL_EXPERIENCES).map(normalizeExperience),
  );
  const education = filledEntries(
    list(ap?.EDUCATION_ENTRIES).map(normalizeEducation),
  );
  return {
    // Only a role they really hold, never the job they want: this goes into
    // the company's portal.
    currentRole:
      ap?.CURRENT_ROLE || experiences.find((e) => e.current)?.jobTitle || "",
    experiences: experiences.map(
      (e): EntryLine => ({
        title: e.jobTitle || "Role",
        meta: join([e.company, e.current ? "Current" : e.endDate], " · "),
      }),
    ),
    education: education.map((e): EntryLine => {
      const degree = join([e.degree, e.major], " in ");
      return {
        title: degree || e.university || "Education",
        meta: degree ? e.university : "",
      };
    }),
  };
}

/** Sign-up saves only LOCATION; city and state come from later edits. */
export function candidateLocation(
  profile:
    | { LOCATION?: string | null; CITY?: string | null; STATE?: string | null }
    | null
    | undefined,
): string {
  return (
    profile?.LOCATION?.trim() ||
    join([profile?.CITY || "", profile?.STATE || ""], ", ")
  );
}
