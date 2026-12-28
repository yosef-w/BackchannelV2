// Shared "time ago" formatter — originally local to MatchesView, pulled out
// so the new Matches row components (and anything else) can use the same
// wording instead of re-implementing date math.

import { calendarDaysAgo, toMs } from "./serverTime";

/** Counted in calendar days, so 11 pm last night is "Yesterday". A time
 * slightly in the future (clock skew) reads "Today". */
export function getRelativeTime(dateStr: string): string {
  const ms = toMs(dateStr);
  if (!ms) return "";
  const days = calendarDaysAgo(ms);
  if (days === 0) return "Today";
  if (days === 1) return "Yesterday";
  if (days < 7) return `${days}d ago`;
  if (days < 35) return `${Math.floor(days / 7)}w ago`;
  if (days < 365) return `${Math.max(1, Math.floor(days / 30))}mo ago`;
  return `${Math.floor(days / 365)}y ago`;
}
