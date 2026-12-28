// yourRoles — what each of a sponsor's roles says on My Roles, kept pure so
// the wording and the order are tested in one place (docs/MY_ROLES_TAB.md).
//
// A sponsor opens My Roles to answer three questions: is anyone waiting on
// me, has anyone asked, and is there another role here I'd vouch for? Each
// card is one sentence that answers the first two for its role, with at most
// one button. The roles that need you come first.
//
// Nothing here mentions a closing date: the server stores EXPIRES_AT but
// never closes a role on it, so any date shown would be a false promise.

import { currencyPrefix, formatPay, payRange } from "@/utils/pay";
import { calendarDaysAgo, toMs } from "@/utils/serverTime";
import type { Job } from "@/types/jobs";

const DAY_MS = 86_400_000;

export type RoleState = "waiting" | "new" | "quiet" | "answered";

export function roleState(job: Job, now: number): RoleState {
  const pending = job.pendingApplicants ?? 0;
  if (pending > 0) return "waiting";
  const created = toMs(job.createdAt);
  const total = job.applicants ?? 0;
  if (total > 0) return "answered";
  if (created && now - created < 2 * DAY_MS) return "new";
  return "quiet";
}

const RANK: Record<RoleState, number> = {
  waiting: 0,
  new: 1,
  quiet: 2,
  answered: 3,
};

/** Roles that need you first; within a group, more people waiting first,
 * then the newest. Stable otherwise. */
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
      const d = toMs(b.job.createdAt) - toMs(a.job.createdAt);
      return d || a.i - b.i;
    })
    .map((x) => x.job);
}

export function postedAgo(iso: string | null | undefined, now: number): string {
  const ms = toMs(iso);
  if (!ms) return "";
  const days = calendarDaysAgo(ms, now);
  if (days === 0) return "posted today";
  if (days === 1) return "posted yesterday";
  if (days < 14) return `posted ${days} days ago`;
  if (days < 60) return `posted ${Math.round(days / 7)} weeks ago`;
  const months = Math.round(days / 30.4);
  if (months < 12) return `posted ${months} months ago`;
  const years = Math.max(1, Math.floor(days / 365));
  return `posted ${years} ${years === 1 ? "year" : "years"} ago`;
}

/** "New York · posted 12 days ago" — what the sponsor needs, not the
 * listing's full detail (pay and work style live in Edit details). */
export function roleMeta(job: Job, now: number): string {
  const city = (job.location || "").split(",")[0].trim();
  const line = [city, postedAgo(job.createdAt, now)].filter(Boolean).join(" · ");
  return line.charAt(0).toUpperCase() + line.slice(1);
}

export interface RoleLine {
  state: RoleState;
  /** The card's one sentence. */
  text: string;
  /** "Review" on a waiting role; null when there's nothing to do. */
  action: "review" | null;
  tone: "ink" | "go" | "muted";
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
        text: "No one has asked yet",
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

/** Pay units as schema.org spells them → how many make a year. */
export const UNIT_TO_YEAR: Record<string, number> = {
  HOUR: 2080,
  DAY: 260,
  WEEK: 52,
  MONTH: 12,
  YEAR: 1,
};

const UNIT_IN_TEXT: [RegExp, number][] = [
  [/(\/|\bper\b|\ban?\b)\s*(hour|hr|h)\b|\bhourly\b/i, UNIT_TO_YEAR.HOUR],
  [/(\/|\bper\b|\ba\b)\s*day\b|\bdaily\b/i, UNIT_TO_YEAR.DAY],
  [/(\/|\bper\b|\ba\b)\s*(week|wk)\b|\bweekly\b/i, UNIT_TO_YEAR.WEEK],
  [/(\/|\bper\b|\ba\b)\s*(month|mo)\b|\bmonthly\b/i, UNIT_TO_YEAR.MONTH],
];

/** "$140k–$170k", "$120,000 - $150,000", "150k", "$45/hr" → whole amounts a
 * year. Null when there's no number to read. A lone figure is the minimum,
 * unless it says "up to". */
export function parsePayRange(text: string): { min: number | null; max: number | null } | null {
  const perYear = UNIT_IN_TEXT.find(([re]) => re.test(text))?.[1];
  // What follows a "+" comes on top of the salary ("$150k + $20k signing").
  const base = text.match(/^[^+]*\d[^+]*/)?.[0] ?? text;
  const nums = [...base.matchAll(/\d[\d,.]*(?:\s*[kK](?![a-zA-Z])|[mM](?![a-zA-Z/]))?/g)]
    .filter((m) => {
      // "10-15% bonus", "$20k signing", "4 weeks PTO" and "401k match" are
      // perks or hours, not the salary.
      const after = base.slice(m.index + m[0].length);
      return (
        !/^\s*([-\u2013\u2014]\s*\d[\d.]*\s*)?(%|percent\b)/i.test(after) &&
        !/^\s*(sign(ing|-on| on)|bonus|equity|stock|rsus?|hours|hrs|days|weeks|months|years|yrs)\b/i.test(after) &&
        !/^401\s*k?$/i.test(m[0].trim())
      );
    })
    .map(([raw]) => {
      const unit = /m/i.test(raw) ? 1_000_000 : /k/i.test(raw) ? 1000 : 0;
      const n = Number(raw.replace(/[^\d.]/g, "").replace(/\.$/, ""));
      if (!Number.isFinite(n) || n <= 0) return null;
      if (perYear) return Math.round((unit ? n * unit : n) * perYear);
      return Math.round(unit ? n * unit : n < 1000 ? n * 1000 : n);
    })
    .filter((n): n is number => n !== null);
  if (!nums.length) return null;
  const [a, b] = nums;
  if (b === undefined) {
    return /\b(up to|max|maximum|under)\b/i.test(text) ? { min: null, max: a } : { min: a, max: null };
  }
  return { min: Math.min(a, b), max: Math.max(a, b) };
}

const CURRENCY_CODES =
  /(?:^|[^a-z])(USD|EUR|GBP|CAD|AUD|NZD|CHF|SEK|NOK|DKK|PLN|INR|SGD|HKD|JPY|BRL|MXN|ILS|AED|ZAR)(?![a-z])/i;

/** The currency a pay text names, or null when it doesn't ("$" could be
 * any of several dollars, so it doesn't count as naming one). */
export function parseCurrency(text: string): string | null {
  const code = text.match(CURRENCY_CODES)?.[1];
  if (code) return code.toUpperCase();
  if (text.includes("\u20AC")) return "EUR";
  if (text.includes("\u00A3")) return "GBP";
  return null;
}

/** Whole amounts → "$140k–$170k" for the pay field. */
export const payText = formatPay;

/** The same with nothing rounded: "$152,500–$187,400". */
export function fullPayText(
  min: number | null | undefined,
  max: number | null | undefined,
  currency?: string | null,
): string {
  const p = currencyPrefix(currency);
  return payRange(min, max, (n) => `${p}${String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ",")}`);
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
