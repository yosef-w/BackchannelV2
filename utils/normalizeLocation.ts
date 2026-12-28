// normalizeLocation — turn whatever a user typed (or Google returned) for
// their location into one canonical "City, ST" string.
//
// Why: the app matches and displays on `location`, and the same city was
// reaching the backend in several shapes — Google Places' "San Francisco,
// California", the seed data's "San Francisco, CA", and free text like
// "san francisco", "SF", or "san francisco ca" from the manual-entry
// fallback. This funnels all of them to the US_CITIES spelling
// ("San Francisco, CA") when the city is known, and to a tidied
// "City, ST" otherwise. It never guesses: an ambiguous bare city
// ("Springfield" exists in five states) is returned as just the city.

import { US_CITIES, US_STATE_CODES } from "@/constants/locations";
import { cleanText, FIELD_LIMITS } from "@/lib/validation";

/** Case/punctuation-insensitive comparison key ("St. Louis" → "st louis"). */
const fold = (s: string): string =>
  s.toLowerCase().replace(/\./g, "").replace(/\s+/g, " ").trim();

// What people actually type for big cities. Each carries its state so a
// bare "sf" still lands on a fully qualified "San Francisco, CA".
// Deliberately excludes nicknames that are also real city names elsewhere
// (e.g. "Frisco" is a city in Texas).
const CITY_NICKNAMES: Record<string, { city: string; state: string }> = {
  sf: { city: "San Francisco", state: "CA" },
  "san fran": { city: "San Francisco", state: "CA" },
  nyc: { city: "New York", state: "NY" },
  "new york city": { city: "New York", state: "NY" },
  la: { city: "Los Angeles", state: "CA" },
  philly: { city: "Philadelphia", state: "PA" },
  vegas: { city: "Las Vegas", state: "NV" },
  dc: { city: "Washington", state: "DC" },
  "washington dc": { city: "Washington", state: "DC" },
  nola: { city: "New Orleans", state: "LA" },
  atl: { city: "Atlanta", state: "GA" },
  "chi-town": { city: "Chicago", state: "IL" },
  chitown: { city: "Chicago", state: "IL" },
};

const STATE_CODE_SET = new Set(Object.values(US_STATE_CODES));

// Built once: fold("city, st") → canonical entry, and fold(city) → every
// canonical entry with that city name (for the no-state lookup).
const canonicalByKey = new Map<string, string>();
const canonicalByCity = new Map<string, string[]>();
for (const entry of US_CITIES) {
  const [city, code] = entry.split(",").map((s) => s.trim());
  if (!city || !code) continue;
  canonicalByKey.set(fold(`${city}, ${code}`), entry);
  const list = canonicalByCity.get(fold(city)) ?? [];
  list.push(entry);
  canonicalByCity.set(fold(city), list);
}

/** "ca" / "CA" / "California" / "D.C." → "CA" / "DC"; null if unrecognized. */
function resolveStateCode(raw: string): string | null {
  const f = fold(raw);
  if (!f) return null;
  const upper = f.toUpperCase();
  if (upper.length === 2 && STATE_CODE_SET.has(upper)) return upper;
  return US_STATE_CODES[f] ?? null;
}

/** How many single-letter changes turn one word into the other. */
function editDistance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      next[j] = Math.min(
        row[j] + 1,
        next[j - 1] + 1,
        row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
    row = next;
  }
  return row[b.length];
}

/** "Calfornia" is CA misspelled; "UK", "Greece" and "Australia" aren't
 * states at all. */
function looksLikeState(raw: string, code: string): boolean {
  const typed = fold(raw);
  if (typed.length < 4) return false;
  const allowed = typed.length >= 8 ? 2 : 1;
  return Object.entries(US_STATE_CODES).some(
    ([name, c]) => c === code && editDistance(typed, name) <= allowed,
  );
}

/** Fixes "san francisco" and "SAN FRANCISCO"; leaves mixed case alone,
 * because "McLean" and "DeKalb" are spelled that way on purpose. */
function tidyCase(s: string): string {
  if (s !== s.toLowerCase() && s !== s.toUpperCase()) return s;
  // "UK", "BC": an abbreviation, not a word.
  if (s.length <= 3 && s === s.toUpperCase()) return s;
  return titleCase(s);
}

function titleCase(s: string): string {
  return s
    .split(" ")
    .filter(Boolean)
    .map((word) =>
      word
        .split("-")
        .map((part) =>
          part ? part[0].toUpperCase() + part.slice(1).toLowerCase() : part,
        )
        .join("-"),
    )
    .join(" ");
}

export function normalizeLocation(input: string): string {
  let text = cleanText(input, FIELD_LIMITS.location);
  if (!text) return "";

  // Drop a trailing country: Google's "San Francisco, CA, USA", or a typed
  // "Austin USA" / "Austin, United States". Then a ZIP: "Austin TX 78701".
  text = text
    .replace(/(?:,|\s)\s*(?:u\.?s\.?a?\.?|united states(?: of america)?)$/i, "")
    .replace(/[,\s]+$/, "")
    .replace(/[,\s]+\d{5}(?:-\d{4})?$/, "")
    .trim();

  const parts = text.split(",").map((p) => p.trim()).filter(Boolean);
  let cityRaw = parts[0] ?? "";
  const stateRaw = parts[1] ?? "";
  let code = stateRaw ? resolveStateCode(stateRaw) : null;

  if (!stateRaw) {
    // No comma — peel a trailing state off the end if there is one:
    // "san francisco ca", "portland oregon", "new york new york".
    const words = cityRaw.split(" ");
    for (const n of [2, 1]) {
      if (words.length > n) {
        const peeled = resolveStateCode(words.slice(-n).join(" "));
        if (peeled) {
          code = peeled;
          cityRaw = words.slice(0, -n).join(" ");
          break;
        }
      }
    }
  }

  const nickname = CITY_NICKNAMES[fold(cityRaw)];
  if (nickname) {
    cityRaw = nickname.city;
    code = code ?? nickname.state;
  }

  const city = tidyCase(cityRaw);
  if (!city) return "";

  if (code) {
    const known = canonicalByKey.get(fold(`${city}, ${code}`));
    if (known) return known;
    // Georgia is a country too, so an unlisted city keeps the full word.
    if (fold(stateRaw) === "georgia") return `${city}, Georgia`;
    return `${city}, ${code}`;
  }

  // A city the list knows in exactly one state gets that state, and so does
  // one whose state is misspelled ("San Francisco, Calfornia" → CA). Any
  // other second part is somewhere else: "Birmingham, UK" isn't in Alabama.
  const matches = canonicalByCity.get(fold(city));
  if (
    matches?.length === 1 &&
    (!stateRaw || looksLikeState(stateRaw, matches[0].split(",")[1].trim()))
  ) {
    return matches[0];
  }

  if (stateRaw) return `${city}, ${tidyCase(stateRaw)}`;
  return city;
}
