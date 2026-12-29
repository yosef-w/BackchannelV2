// Answers offered in more than one place. Sign-up and Edit profile have to
// offer the same ones, or an answer given in one can't be seen or changed in
// the other.

export const WORK_PREFERENCE_OPTIONS = [
  "Remote",
  "Hybrid",
  "On-site",
  "Full-time",
  "Part-time",
  "Contract",
  "Open to Relocation",
  "Startup Stage",
  "Enterprise",
  "Series A–C",
] as const;

/** How long a sponsor has been at their company. */
export const TENURE_OPTIONS = [
  "< 1 year",
  "1-3 years",
  "3-5 years",
  "5+ years",
] as const;
