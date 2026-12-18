/**
 * Profile-pack API response transform.
 *
 * Single source of truth for turning a raw GET /api/profiles/pack/ row into
 * the shape HomeView's sponsor deck renders. Previously this transform was
 * copy-pasted three times in HomeView (initial load, error-retry, and the
 * "No Applicants" Refresh action) and had drifted — the Refresh copy set
 * raw untransformed rows, rendering "?" avatars with no name/skills/prompts.
 * Every load/retry/refresh path must go through this function instead of
 * re-implementing it.
 */

/** Safely parse a field that may be a JSON string, already-parsed array, or absent. */
function parseJsonArray(value: unknown): unknown[] {
  if (!value) return [];
  if (Array.isArray(value)) return value;
  if (typeof value === "string") {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

import type {
    PublicProfileEducation,
    PublicProfileExperience,
} from "@/lib/api";

/** One insight prompt as rendered on the applicant deck card. */
export interface ProfilePrompt {
  question?: string;
  answer?: string;
}

/**
 * HomeView's lazily-fetched enrichment for a sponsor-side deck card — the
 * heavier resume sections GET /api/profiles/pack/ omits, fetched per
 * applicant from the public-profile endpoint and cached by USER_ID.
 */
export interface EnrichedApplicantProfile {
  experiences: PublicProfileExperience[];
  education: PublicProfileEducation[];
  certifications: { name?: string; organization?: string; year?: string }[];
  languages: { language?: string; proficiency?: string }[];
  achievements: string;
  prompts: ProfilePrompt[];
  bio: string;
  /** applicant_profile.SKILLS from the public profile — overrides the
   * pack row's skills when non-empty. */
  skills?: string[];
  // Sponsor deck v2 (components/home/sponsor/facts.ts). All optional so
  // older cache entries and other screens are unaffected; most are not
  // shipped by the backend yet (BACKEND_CHANGES_NEEDED §Sponsor deck v2).
  /** YEARS_EXPERIENCE parsed as a number; null when absent/unparseable. */
  yearsExperience?: number | null;
  currentRole?: string | null;
  /** WORK_PREFERENCES ("Remote", "Hybrid", "Full-time", …). */
  workPreferences?: string[];
  /** TARGET_COMP_* — shape mirrors CompRange in components/home/sponsor/model.ts
   * (inlined to keep types/ free of component imports). */
  targetComp?: {
    min: number | null;
    max: number | null;
    currency: string | null;
  } | null;
  startAvailability?: string | null;
  level?: string | null;
  city?: string | null;
  state?: string | null;
}

/**
 * HomeView's "Meet your sponsor" back-face enrichment for an applicant-side
 * sponsored job card, cached by the sponsor's user id.
 */
export interface EnrichedSponsorProfile {
  bio: string;
  insights: ProfilePrompt[];
  companiesCanReferTo: string[];
  verified: boolean;
}

/**
 * The loose "who am I looking at" payload handed to the public-profile
 * overlay (MainApp → Applicant/SponsorPublicProfileView). Callers pass
 * whatever they have on hand — a conversation row (otherParticipant), a
 * deck card (USER_ID), or a minimal { userId } — and the views resolve the
 * id and seed the header from whichever fields are present, then fetch the
 * full profile themselves.
 */
export interface PublicProfileUserData {
  USER_ID?: string;
  userId?: string;
  name?: string;
  role?: string;
  company?: string;
  appliedRole?: string;
  skills?: string[] | string;
  profileImageUrl?: string | null;
  otherParticipant?: {
    id?: string;
    name?: string;
    role?: string;
    company?: string;
    profileImageUrl?: string | null;
  };
  jobContext?: {
    jobTitle?: string;
    company?: string;
  };
  // Callers pass richer objects (full conversation rows, deck cards) —
  // tolerate extra fields without another cast at every call site.
  [key: string]: unknown;
}

export interface ProfilePackRow {
  USER_ID: string;
  FIRST_NAME?: string | null;
  LAST_NAME?: string | null;
  LOCATION?: string | null;
  SKILLS?: string | string[] | null;
  POSITIONS?: string | string[] | null;
  BIO?: string | null;
  REASON?: string | null;
  INSIGHTS?: string | ProfilePrompt[] | null;
  PHOTO_URL?: string | null;
  HAS_LIKED_JOB?: boolean;
  /** Sponsor Links: how this person asked — through the sponsor's link,
   * from the deck, or not at all (null). Additive; older servers omit it. */
  // "invite" is allowed by the schema (reserved); only "link" changes the card.
  LIKE_SOURCE?: "link" | "deck" | "invite" | null;
  /** The note they wrote when asking through the link (≤ 500 chars). */
  LIKE_NOTE?: string | null;
  // The pack endpoint ships more columns than the card reads; keep the row
  // open but force consumers to narrow before using extra fields.
  [key: string]: unknown;
}

/** UI-shaped applicant deck card, as HomeView's sponsor view expects. */
export interface ProfileDeckCard {
  id: string;
  USER_ID: string;
  name: string;
  location: string;
  skills: string[];
  desiredRole: string;
  bio: string;
  prompts: ProfilePrompt[];
  image: string;
  company: string;
  // Raw row fields spread through by the transform (see `...profile` below).
  [key: string]: unknown;
}

export function transformProfilePackRow(profile: ProfilePackRow): ProfileDeckCard {
  // Backend contract: SKILLS/POSITIONS are string arrays and INSIGHTS is a
  // prompt-object array (JSON-encoded or pre-parsed). The casts assert that
  // contract rather than validating each element — same runtime behavior as
  // before, now visible in the types.
  const skills = parseJsonArray(profile.SKILLS) as string[];
  const positions = parseJsonArray(profile.POSITIONS) as string[];
  const prompts = parseJsonArray(profile.INSIGHTS) as ProfilePrompt[];

  const bio: string =
    profile.BIO || profile.REASON || "Looking for new opportunities";

  return {
    ...profile, // Keep all original fields
    id: profile.USER_ID,
    name: `${profile.FIRST_NAME || ""} ${profile.LAST_NAME || ""}`.trim(),
    location: profile.LOCATION || "",
    skills,
    desiredRole: positions[0] || "Open to opportunities",
    bio,
    prompts,
    image: profile.PHOTO_URL || "",
    company: "", // Applicants don't have company
  };
}

export function transformProfilePackRows(
  profiles: ProfilePackRow[],
): ProfileDeckCard[] {
  return (profiles || []).map(transformProfilePackRow);
}
