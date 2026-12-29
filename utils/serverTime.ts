// Server times. Most columns are UTC but arrive with no zone marker
// ("2026-12-29T01:30:00"), which `new Date()` reads as local time: an
// evening referral in New York would be dated tomorrow.

/** Milliseconds for a server time; 0 when missing or unreadable. */
export function toMs(iso?: string | null): number {
  if (!iso || typeof iso !== "string") return 0;
  const t = iso.trim().replace(" ", "T");
  // A bare day has no zone to convert: it's that day wherever you are.
  if (/^\d{4}-\d{2}-\d{2}$/.test(t)) return Date.parse(`${t}T00:00:00`) || 0;
  const zoned = /Z$|[+-]\d{2}:?\d{2}$/i.test(t) || !t.includes("T");
  const ms = Date.parse(zoned ? t : `${t}Z`);
  return Number.isFinite(ms) ? ms : 0;
}

/** "Dec 28", with the year when it isn't this one; "" when unreadable. */
export function formatServerDate(
  iso?: string | null,
  now: Date = new Date(),
): string {
  const ms = toMs(iso);
  if (!ms) return "";
  const d = new Date(ms);
  return d.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    ...(d.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }),
  });
}

/** Whole calendar days between two moments on this phone's clock, so 11 pm
 * last night is yesterday at 9 am. Never negative. */
export function calendarDaysAgo(ms: number, now: number = Date.now()): number {
  const dayStart = (t: number) => {
    const d = new Date(t);
    return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  };
  return Math.max(0, Math.round((dayStart(now) - dayStart(ms)) / 86_400_000));
}
