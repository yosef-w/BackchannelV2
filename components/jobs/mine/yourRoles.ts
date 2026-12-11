// yourRoles — what each of a sponsor's roles says on My Roles, kept pure so
// the wording and the order are tested in one place (docs/MY_ROLES_TAB.md).
//
// A sponsor opens My Roles to answer three questions: is anyone waiting on
// me, is anything about to close, and is there another role here I'd
// vouch for? Each card is one sentence that answers the first two for its
// role, with at most one button. The roles that need you come first.

import type { Job } from "@/types/jobs";

const DAY_MS = 86_400_000;
/** A role closing within this many days says so. */
export const CLOSING_SOON_DAYS = 7;

export type RoleState = "waiting" | "closing" | "new" | "quiet" | "answered";

/** ISO → epoch ms; zone-less timestamps are read as UTC. 0 if unreadable. */
export function isoMs(iso?: string | null): number {
  if (!iso) return 0;
  const t = iso.trim();
  const zoned = /Z$/i.test(t) || /[+-]\d{2}:?\d{2}$/.test(t) || !t.includes("T");
  const ms = Date.parse(zoned ? t : `${t}Z`);
  return Number.isNaN(ms) ? 0 : ms;
}

export function daysUntil(iso: string | null | undefined, now: number): number | null {
  const ms = isoMs(iso);
  if (!ms) return null;
  return Math.ceil((ms - now) / DAY_MS);
}

export function roleState(job: Job, now: number): RoleState {
  const pending = job.pendingApplicants ?? 0;
  if (pending > 0) return "waiting";
  const left = daysUntil(job.expiresAt, now);
  if (left !== null && left >= 0 && left <= CLOSING_SOON_DAYS) return "closing";
  const created = isoMs(job.createdAt);
  const total = job.applicants ?? 0;
  if (total > 0) return "answered";
  if (created && now - created < 2 * DAY_MS) return "new";
  return "quiet";
}

const RANK: Record<RoleState, number> = {
  waiting: 0,
  closing: 1,
  new: 2,
  quiet: 3,
  answered: 4,
};

/** Roles that need you first; within a group, more people waiting first,
 * then the soonest to close, then the newest. Stable otherwise. */
export function orderRoles(jobs: Job[], now: number): Job[] {
  return jobs
    .map((job, i) => ({ job, i, state: roleState(job, now) }))
    .sort((a, b) => {
      const r = RANK[a.state] - RANK[b.state];
      if (r) return r;
      if (a.state === "waiting") {
        const d = (b.job.pendingApplicants ?? 0) - (a.job.pendingApplicants ?? 0);
        if (d) return d;
      }
      if (a.state === "closing") {
        const d = isoMs(a.job.expiresAt) - isoMs(b.job.expiresAt);
        if (d) return d;
      }
      const d = isoMs(b.job.createdAt) - isoMs(a.job.createdAt);
      return d || a.i - b.i;
    })
    .map((x) => x.job);
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function shortDate(iso: string | null | undefined): string {
  const ms = isoMs(iso);
  if (!ms) return "";
  const d = new Date(ms);
  return `${MONTHS[d.getMonth()]} ${d.getDate()}`;
}

export function postedAgo(iso: string | null | undefined, now: number): string {
  const ms = isoMs(iso);
  if (!ms) return "";
  const days = Math.max(0, Math.floor((now - ms) / DAY_MS));
  if (days === 0) return "posted today";
  if (days === 1) return "posted yesterday";
  if (days < 14) return `posted ${days} days ago`;
  if (days < 60) return `posted ${Math.round(days / 7)} weeks ago`;
  return `posted ${Math.round(days / 30.4)} months ago`;
}

/** "New York · posted 12 days ago" — what the sponsor needs, not the
 * listing's full detail (pay and work style live in Edit details). */
export function roleMeta(job: Job, now: number): string {
  const city = (job.location || "").split(",")[0].trim();
  return [city, postedAgo(job.createdAt, now)].filter(Boolean).join(" · ");
}

export interface RoleLine {
  state: RoleState;
  /** The card's one sentence. */
  text: string;
  /** "Review" on a waiting role; null when there's nothing to do. */
  action: "review" | null;
  tone: "ink" | "go" | "warn" | "muted";
}

/**
 * The card's sentence. `names` are first names of the people waiting (from
 * the applicants call, when it has landed), so it can say "Maya and 2 more
 * want your referral" instead of a bare count.
 */
export function roleLine(job: Job, now: number, names: string[] = []): RoleLine {
  const state = roleState(job, now);
  const pending = job.pendingApplicants ?? 0;
  const total = job.applicants ?? 0;
  switch (state) {
    case "waiting": {
      const first = names[0];
      let text: string;
      if (first) {
        text =
          pending === 1
            ? `${first} wants your referral`
            : `${first} and ${pending - 1} more want your referral`;
      } else {
        text =
          pending === 1
            ? "1 person wants your referral"
            : `${pending} people want your referral`;
      }
      return { state, text, action: "review", tone: "ink" };
    }
    case "closing": {
      const asked = total === 1 ? "1 asked so far" : `${total} asked so far`;
      return {
        state,
        text: `Closes ${shortDate(job.expiresAt)} · ${total ? asked : "no one yet"}`,
        action: null,
        tone: "warn",
      };
    }
    case "new":
      return {
        state,
        text: "Live. We'll tell you when someone asks.",
        action: null,
        tone: "go",
      };
    case "answered":
      return {
        state,
        text:
          total === 1
            ? "1 asked · you've answered everyone"
            : `${total} asked · you've answered everyone`,
        action: null,
        tone: "muted",
      };
    default:
      return {
        state,
        text: job.expiresAt
          ? `No one yet · open until ${shortDate(job.expiresAt)}`
          : "No one yet",
        action: null,
        tone: "muted",
      };
  }
}

/** The header's one line under "Your roles." */
export function rolesSubline(count: number, company: string): string {
  const at = company.trim() ? ` at ${company.trim()}` : "";
  if (count === 0) return `Roles${at} you'd refer for.`;
  return count === 1
    ? `1 role${at} with your name on it.`
    : `${count} roles${at} with your name on them.`;
}

// ── Sponsoring: how the sponsor knows the role ──────────────────────────
// The server's relationship values stay as they were; the chips are the
// friendlier words for them.
export const RELATIONSHIPS: { label: string; value: string }[] = [
  { label: "On the team", value: "Team Member" },
  { label: "Hiring manager", value: "Hiring Manager" },
  { label: "Elsewhere at the company", value: "Other" },
];

// ── Stopping: one tap on a reason ───────────────────────────────────────
export const STOP_REASONS: { value: string; label: string }[] = [
  { value: "role_filled", label: "It's been filled" },
  { value: "posting_expired", label: "The posting closed" },
  { value: "cannot_refer", label: "I can't refer for it anymore" },
  { value: "poor_applicant_fit", label: "Not the right applicants" },
  { value: "wrong_role", label: "I added it by mistake" },
  { value: "other", label: "Something else" },
];

// ── Edit details ────────────────────────────────────────────────────────

/** "$140k–$170k", "$120,000 - $150,000", "150k" → whole dollars. Null when
 * there's no number to read. A lone figure is the minimum. */
export function parsePayRange(text: string): { min: number | null; max: number | null } | null {
  const nums = (text.match(/\d[\d,.]*\s*[kK]?/g) || [])
    .map((raw) => {
      const k = /k/i.test(raw);
      const n = Number(raw.replace(/[^\d.]/g, ""));
      if (!Number.isFinite(n) || n <= 0) return null;
      return Math.round(k || n < 1000 ? n * 1000 : n);
    })
    .filter((n): n is number => n !== null);
  if (!nums.length) return null;
  const [a, b] = nums;
  if (b === undefined) return { min: a, max: null };
  return { min: Math.min(a, b), max: Math.max(a, b) };
}

/** Whole dollars → "$140k–$170k" for the pay field. */
export function payText(min: number | null | undefined, max: number | null | undefined): string {
  const k = (n: number) => `$${Math.round(n / 1000)}k`;
  if (min && max) return `${k(min)}–${k(max)}`;
  if (min) return `${k(min)}+`;
  if (max) return `Up to ${k(max)}`;
  return "";
}

export const JOB_TYPES: { label: string; value: string }[] = [
  { label: "Full-time", value: "FULL_TIME" },
  { label: "Part-time", value: "PART_TIME" },
  { label: "Contract", value: "CONTRACTOR" },
  { label: "Internship", value: "INTERN" },
];

/** The chip for a stored type ("FULL_TIME", "Full-time", "full time"…). */
export function jobTypeValue(type: string | null | undefined): string | null {
  const t = (type || "").toLowerCase().replace(/[^a-z]/g, "");
  if (!t) return null;
  if (t.startsWith("full")) return "FULL_TIME";
  if (t.startsWith("part")) return "PART_TIME";
  if (t.startsWith("contract")) return "CONTRACTOR";
  if (t.startsWith("intern")) return "INTERN";
  return null;
}
