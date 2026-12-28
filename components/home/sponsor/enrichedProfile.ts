// enrichedProfile — the one mapping from GET /api/profiles/<id>/public/
// into the EnrichedApplicantProfile the sponsor card reads. HomeView uses
// it for every applicant in the deck; ProfileView's Preview uses it on the
// signed-in applicant's OWN public profile, so the preview shows exactly
// the fields sponsors receive — and the gaps they don't — and can't drift
// from the deck.
//
// Pure, so it's testable. Every field tolerates the shapes the backend has
// actually sent (JSON-encoded strings, arrays, comma lists, absent).

import type { PublicProfileResponse } from "@/lib/api";
import type { EnrichedApplicantProfile, EnrichedSponsorProfile } from "@/types/profiles";
import {
  filledEntries,
  normalizeCertification,
  normalizeEducation,
  normalizeExperience,
  normalizeLanguage,
} from "@/utils/profileEntries";

/** A field that may be a JSON-encoded string, a real array, or absent. */
function parseVariant<T>(v: string | T[] | null | undefined): T[] {
  if (!v) return [];
  if (typeof v === "string") {
    try {
      const parsed = JSON.parse(v);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return Array.isArray(v) ? v : [];
}

/** String lists also arrive as a plain comma list ("Remote, Full-time"). */
function parseStringList(v: unknown): string[] {
  if (!v) return [];
  if (Array.isArray(v)) {
    return v
      .filter((x): x is string => typeof x === "string")
      .map((x) => x.trim())
      .filter(Boolean);
  }
  if (typeof v !== "string") return [];
  const trimmed = v.trim();
  if (trimmed.startsWith("[")) return parseStringList(parseVariant<string>(trimmed));
  return trimmed.split(",").map((x) => x.trim()).filter(Boolean);
}

/** A finite number from a loose backend value ("7", "5+", 7), else null. */
function looseNumber(v: unknown): number | null {
  const n = typeof v === "number" ? v : typeof v === "string" ? parseFloat(v) : NaN;
  return Number.isFinite(n) ? n : null;
}

export function enrichedFromPublicProfile(
  pub: PublicProfileResponse,
): EnrichedApplicantProfile {
  const ap: Partial<NonNullable<PublicProfileResponse["applicant_profile"]>> =
    pub.applicant_profile || {};
  return {
    // Rows the résumé reader wrote have other field names (profileEntries).
    experiences: filledEntries(
      parseVariant<unknown>(ap.PROFESSIONAL_EXPERIENCES).map(normalizeExperience),
    ),
    education: filledEntries(
      parseVariant<unknown>(ap.EDUCATION_ENTRIES).map(normalizeEducation),
    ),
    certifications: filledEntries(
      parseVariant<unknown>(ap.CERTIFICATIONS).map(normalizeCertification),
    ),
    languages: filledEntries(
      parseVariant<unknown>(ap.LANGUAGES).map(normalizeLanguage),
    ),
    achievements: ap.ACHIEVEMENTS || "",
    prompts: parseVariant(ap.INSIGHTS),
    bio: pub.BIO || "",
    skills: parseStringList(ap.SKILLS),
    // Sponsor deck v2 — optional; most aren't shipped yet and read as
    // null/[] until they are (the card omits those rows).
    yearsExperience: looseNumber(ap.YEARS_EXPERIENCE),
    currentRole: ap.CURRENT_ROLE || null,
    workPreferences: parseStringList(ap.WORK_PREFERENCES),
    targetComp:
      ap.TARGET_COMP_MIN != null || ap.TARGET_COMP_MAX != null
        ? {
            min: looseNumber(ap.TARGET_COMP_MIN),
            max: looseNumber(ap.TARGET_COMP_MAX),
            currency: ap.TARGET_COMP_CURRENCY || null,
          }
        : null,
    startAvailability: ap.START_AVAILABILITY || null,
    level: ap.SENIORITY_LEVEL || null,
    city: pub.CITY || null,
    state: pub.STATE || null,
  };
}

/** The sponsor side of the same endpoint, as applicants' role cards read it
 * (JobBriefCard's quote, "more from", verified mark). */
export function sponsorFromPublicProfile(
  pub: PublicProfileResponse,
): EnrichedSponsorProfile {
  const sp: Partial<NonNullable<PublicProfileResponse["sponsor_profile"]>> =
    pub.sponsor_profile || {};
  return {
    bio: pub.BIO || "",
    insights: parseVariant(sp.INSIGHTS),
    companiesCanReferTo: parseVariant(sp.COMPANIES_CAN_REFER_TO),
    // WORK_EMAIL_VERIFIED isn't on the public-profile payload yet — see
    // BACKEND_CHANGES_NEEDED.md §9. The badge stays hidden until the
    // backend exposes it; reading both casings defensively.
    verified: pub.WORK_EMAIL_VERIFIED === true || sp.WORK_EMAIL_VERIFIED === true,
  };
}
