// profileSteps — the Profile tab's "one step at a time" logic, kept pure so
// the order, the copy and the freshness rule are tested in one place.
//
// The Profile tab is something you finish once (2026-12 redesign): your
// card on top, edited by tapping the part you want to change; a single
// "Up next" step until the card is complete; then nothing, except an
// occasional freshness check months later. Pillars: an applicant's card is
// their pitch (a sponsor decides from it alone); a sponsor's card is their
// open door (applicants decide whether to ask from it). Every step should
// make that yes easier with as little typing as possible.

export type ProfileRole = "applicant" | "sponsor";

export type StepKey =
  | "resume" // applicant, no résumé yet: one upload fills experience, education, skills
  | "photo"
  | "bio"
  | "prompts"
  | "city"
  | "basics" // name / title / email
  | "skills"
  | "background"; // applicant: experience or education still missing after a résumé

export interface StepInput {
  role: ProfileRole;
  /** Field keys from checkProfileCompleteness().missingFields. */
  missing: string[];
  promptsAnswered: number;
  hasResume: boolean;
}

/** Prompts it takes for a card to count as full. */
export const PROMPTS_NEEDED = 2;

const BASICS = ["firstName", "lastName", "role", "email"];

/**
 * The steps still to do, most valuable first. A missing résumé leads for
 * applicants because one upload answers three gaps at once; then what a
 * sponsor sees first (photo, bio), then what gives them something to open
 * with (prompts), then the quick ones.
 */
export function profileSteps(input: StepInput): StepKey[] {
  const has = (k: string) => input.missing.includes(k);
  const steps: StepKey[] = [];
  const applicant = input.role === "applicant";
  const resumeFirst =
    applicant &&
    !input.hasResume &&
    (has("experiences") || has("entries") || has("skills"));
  if (resumeFirst) steps.push("resume");
  if (has("profileImage")) steps.push("photo");
  if (has("bio")) steps.push("bio");
  if (input.promptsAnswered < PROMPTS_NEEDED) steps.push("prompts");
  if (has("city")) steps.push("city");
  if (BASICS.some(has)) steps.push("basics");
  if (!resumeFirst && has("skills")) steps.push("skills");
  if (applicant && !resumeFirst && (has("experiences") || has("entries"))) {
    steps.push("background");
  }
  return steps;
}

/** The one progress figure on the card: required fields plus prompts. */
export function profileProgress(
  role: ProfileRole,
  missingCount: number,
  promptsAnswered: number,
): { done: number; total: number } {
  // checkProfileCompleteness: 8 checks for everyone, +2 (experience,
  // education) for applicants. Prompts count as one more.
  const total = (role === "applicant" ? 10 : 8) + 1;
  const missing = missingCount + (promptsAnswered < PROMPTS_NEEDED ? 1 : 0);
  return { done: Math.max(0, total - missing), total };
}

export interface BioContext {
  role: ProfileRole;
  title?: string | null;
  company?: string | null;
  years?: string | number | null;
  latestCompany?: string | null;
  skills?: string[] | null;
}

const clean = (s?: string | null) => (s || "").trim();

function list(items: string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

/**
 * A two-line starter bio built only from what the person already told us,
 * so nothing in it is made up. Shown in an editable box; never saved
 * without them tapping Save. Null when there's too little to go on.
 */
export function bioStarter(c: BioContext): string | null {
  const title = clean(c.title);
  if (!title) return null;
  if (c.role === "sponsor") {
    const company = clean(c.company);
    return `${title}${company ? ` at ${company}` : ""}. Happy to talk about how our team hires and what we look for.`;
  }
  const yearsNum = Number(String(c.years ?? "").replace(/[^\d.]/g, ""));
  const years = yearsNum >= 1 ? Math.round(yearsNum) : 0;
  const latest = clean(c.latestCompany);
  let first = title;
  if (years)
    first += ` with ${years} year${years === 1 ? "" : "s"} of experience`;
  if (latest) first += `${years ? "," : ""} most recently at ${latest}`;
  first += ".";
  const skills = (c.skills ?? []).map(clean).filter(Boolean).slice(0, 3);
  const second = skills.length >= 2 ? ` I work with ${list(skills)}.` : "";
  return first + second;
}

// ── Freshness: the only time a complete profile speaks up ────────────────

export const FRESHNESS_DAYS = 180;
const DAY_MS = 86_400_000;

export type FreshnessNudge = "resume" | "role";

/**
 * Months after the card was last touched or confirmed, ask once whether
 * it's still true. Applicants with a résumé are asked about the résumé
 * (one upload refreshes the rest); everyone else about their title.
 * `confirmedAt` is recorded the first time a complete card is seen, so a
 * brand-new account is never nudged on day one.
 */
export function freshnessNudge(args: {
  role: ProfileRole;
  isComplete: boolean;
  hasResume: boolean;
  resumeUpdatedAt?: number | null;
  confirmedAt?: number | null;
  now: number;
}): FreshnessNudge | null {
  if (!args.isComplete) return null;
  const anchor = Math.max(args.resumeUpdatedAt || 0, args.confirmedAt || 0);
  if (!anchor) return null;
  if (args.now - anchor < FRESHNESS_DAYS * DAY_MS) return null;
  return args.role === "applicant" && args.hasResume ? "resume" : "role";
}

/** "8 months ago" style age for the nudge's fact line. */
export function ageInWords(from: number, now: number): string {
  const days = Math.max(0, Math.floor((now - from) / DAY_MS));
  if (days < 45) return `${Math.max(1, days)} day${days === 1 ? "" : "s"} ago`;
  const months = Math.round(days / 30.4);
  if (months < 12) return `${months} months ago`;
  const years = Math.floor(months / 12);
  return `over ${years === 1 ? "a year" : `${years} years`} ago`;
}

// ── Copy ────────────────────────────────────────────────────────────────

export interface StepCopy {
  eyebrow: string;
  headline: string;
  facts: string;
  explain: string;
}

/** What each step says. The card adds the controls that finish it. */
export function stepCopy(
  step: StepKey,
  role: ProfileRole,
  ctx: { promptsAnswered?: number; missingBasics?: string[] } = {},
): StepCopy {
  const applicant = role === "applicant";
  const them = applicant ? "sponsor" : "applicant";
  switch (step) {
    case "resume":
      return {
        eyebrow: "Start here",
        headline: "Let your résumé do the typing.",
        facts: "Fills experience, education and skills in one go",
        explain:
          "Upload a PDF and we fill in the rest in about a minute. Change anything after.",
      };
    case "photo":
      return {
        eyebrow: "Add a photo",
        headline: "Put a face to your name.",
        facts: `The first thing a ${them} sees on your card`,
        explain: applicant
          ? "Head and shoulders, good light, just you."
          : "Applicants choose who to ask from your card. A face makes asking you feel easy.",
      };
    case "bio":
      return {
        eyebrow: "Your bio",
        headline: "Say who you are in two lines.",
        facts: applicant
          ? "Sponsors read this first"
          : "Applicants read this first",
        explain:
          "We started one from your profile. Edit it right here, then save.",
      };
    case "prompts": {
      const n = ctx.promptsAnswered ?? 0;
      return {
        eyebrow: n ? "One more prompt" : "Answer a prompt",
        headline: applicant
          ? "Give them something to open with."
          : "Show them who they'd be asking.",
        facts: `${n} of 3 answered`,
        explain: applicant
          ? "A short answer to a prompt gives a sponsor an easy way to start the conversation."
          : "Applicants read these to decide whether to ask you. One good answer goes a long way.",
      };
    }
    case "city":
      return {
        eyebrow: "Where you're based",
        headline: "Where are you based?",
        facts: "Change it any time",
        explain: applicant
          ? "Sponsors look for people near their office or open to remote."
          : "Applicants like knowing where you are.",
      };
    case "basics": {
      const labels = (ctx.missingBasics ?? []).map((l) => l.toLowerCase());
      return {
        eyebrow: "The basics",
        headline: labels.length
          ? `Add your ${list(labels)}.`
          : "Finish your basics.",
        facts: "Shown at the top of your card",
        explain: "Takes a few seconds, and your card can't show without it.",
      };
    }
    case "skills":
      return {
        eyebrow: applicant ? "Your skills" : "How you can help",
        headline: applicant
          ? "What are you great at?"
          : "What can you help with?",
        facts: "Pick a few. Used for matching",
        explain: applicant
          ? "Skills decide which roles and sponsors you're matched with."
          : "Applicants see these, and they shape who's matched with you.",
      };
    case "background":
      return {
        eyebrow: "Your background",
        headline: "Finish your experience and education.",
        facts: "Sponsors look here before they vouch",
        explain:
          "Upload your résumé again to fill it in, or add an entry by hand.",
      };
  }
}

/**
 * The step queue: steps in value order, anything snoozed ("Not now")
 * moved to the back in snooze order, and a step the person asked for (by
 * tapping that part of their card) pulled to the front.
 */
export function orderSteps(
  steps: StepKey[],
  snoozed: readonly StepKey[],
  pinned?: StepKey | null,
): StepKey[] {
  const later = snoozed.filter((k) => steps.includes(k));
  const queue = [...steps.filter((k) => !later.includes(k)), ...later];
  const at = pinned ? queue.indexOf(pinned) : -1;
  if (at > 0) queue.unshift(...queue.splice(at, 1));
  return queue;
}

/** ISO → epoch ms, reading a zone-less timestamp as UTC (0 if unreadable). */
export function isoToMs(iso?: string | null): number {
  if (!iso) return 0;
  const t = iso.trim();
  const zoned =
    /Z$/i.test(t) || /[+-]\d{2}:?\d{2}$/.test(t) || !t.includes("T");
  const ms = Date.parse(zoned ? t : `${t}Z`);
  return Number.isNaN(ms) ? 0 : ms;
}
