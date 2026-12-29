// The one way a pay range is written. Sheets, cards and lists used to each
// have their own, and disagreed: "$0k" for an hourly rate, "$150k - $150k",
// "$80k EUR", or "Competitive" for a role whose minimum was known.

const SYMBOLS: Record<string, string> = { USD: "$", EUR: "€", GBP: "£" };

/** "$" / "€" / "£", or the code itself ("CAD ") when a symbol is ambiguous. */
export function currencyPrefix(currency?: string | null): string {
  const code = (currency || "").trim().toUpperCase() || "USD";
  return SYMBOLS[code] ?? `${code} `;
}

/** A usable amount; the server can send null, 0, NaN or a numeric string. */
function amount(n: unknown): number | null {
  const v = typeof n === "string" ? Number(n) : n;
  return typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null;
}

/** Joins whichever ends are known; "" when neither is. */
export function payRange(
  min: number | null | undefined,
  max: number | null | undefined,
  write: (n: number) => string,
): string {
  const lo = amount(min);
  const hi = amount(max);
  if (lo && hi) {
    const [a, b] = [write(Math.min(lo, hi)), write(Math.max(lo, hi))];
    return a === b ? a : `${a}–${b}`;
  }
  if (lo) return `${write(lo)}+`;
  if (hi) return `Up to ${write(hi)}`;
  return "";
}

const trimZeros = (s: string) => s.replace(/\.?0+$/, "");

function compact(n: number): string {
  // 999,500 and up would round to "1000k".
  if (n >= 999_500) return `${trimZeros((n / 1_000_000).toFixed(2))}M`;
  return `${Math.round(n / 1000)}k`;
}

const hourly = (n: number) =>
  Number.isInteger(n) ? String(n) : n.toFixed(2);

/**
 * "$140k–$170k", "$140k+", "Up to $170k", "$45–$60/hr", or "" when the
 * posting gives no pay, so the caller leaves the fact out: never invent
 * "Competitive". Amounts under 1,000 are an hourly rate.
 */
export function formatPay(
  min: number | null | undefined,
  max: number | null | undefined,
  currency?: string | null,
): string {
  const p = currencyPrefix(currency);
  const top = amount(max) ?? amount(min);
  if (!top) return "";
  return top < 1000
    ? `${payRange(min, max, (n) => `${p}${hourly(n)}`)}/hr`
    : payRange(min, max, (n) => `${p}${compact(n)}`);
}
