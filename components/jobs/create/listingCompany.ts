// listingCompany — a sponsor can only post roles at their own company.
//
// A new listing always carries the sponsor's company (never what the page
// or the sponsor typed), and a pasted link that is clearly for another
// company is stopped before the sponsor fills anything in. The server
// enforces the same rule (docs/BACKEND_CHANGES_NEEDED.md); this is the
// part that keeps a sponsor from being surprised by it.
//
// Deliberately conservative: a link is only refused when something points
// to another company AND nothing points to theirs. The weak signal (a
// page's display name, often "LinkedIn" or "Greenhouse") never refuses on
// its own, and parent/sister companies are out of scope for now.
//
// Pure, no runtime imports, so it can be unit tested directly.

/** Where the scraped company name came from. */
export type CompanySource = "posting" | "site" | null;

export interface ListingCompanyInput {
  /** The sponsor's company, from their sponsor profile. */
  ownCompany: string;
  /** The sponsor's work email, when they have one. */
  workEmail?: string | null;
  /** The link they pasted. */
  url: string;
  /** The company the page names, if the scrape found one. */
  scrapedCompany?: string | null;
  /** "posting" = the job's own structured data (reliable); "site" = the
   * page's display name (weak — often the job board itself). */
  scrapedCompanySource?: CompanySource;
}

export type ListingCompanyCheck =
  | { status: "ok" }
  | { status: "no-company" }
  | { status: "other-company"; detectedCompany: string | null };

const SUFFIX_RE =
  /[\s,]+(inc|llc|corp|corporation|ltd|limited|co|company|lp|plc|gmbh|sa|ag|nv|se)\.?$/i;

/** "Duolingo, Inc." → "duolingo"; "Meta Platforms" → "meta platforms". */
export function normalizeCompany(name: string | null | undefined): string {
  let s = (name || "").trim().toLowerCase();
  // Strip suffixes repeatedly ("Foo Holdings, Inc." keeps "holdings").
  for (let i = 0; i < 2; i++) s = s.replace(SUFFIX_RE, "").trim();
  return s
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

const compact = (s: string) => s.replace(/\s+/g, "");

/**
 * Same company, allowing for suffixes, spacing and one name being the
 * other plus more words ("Stripe" vs "Stripe Payments").
 */
export function companiesMatch(a: string | null | undefined, b: string | null | undefined): boolean {
  const x = normalizeCompany(a);
  const y = normalizeCompany(b);
  if (!x || !y) return false;
  if (x === y || compact(x) === compact(y)) return true;
  const [short, long] = x.length <= y.length ? [x, y] : [y, x];
  return long.startsWith(`${short} `);
}

/**
 * Is a role listed under this name at the sponsor's company? The server
 * finds open roles by substring, so "Meta" also returns "Metabase". Whole
 * words only: "Meta Platforms, Inc." and "The Meta Company" stay, "Metabase"
 * goes. With nothing to compare (no company, or a name in a script this
 * can't normalize) everything stays.
 */
export function listedAtCompany(organization: string | null | undefined, own: string | null | undefined): boolean {
  const org = normalizeCompany(organization);
  const mine = normalizeCompany(own);
  if (!org || !mine) return true;
  return ` ${org} `.includes(` ${mine} `) || compact(org) === compact(mine);
}

/** Does a one-word token (a link slug or domain label) name this company? */
function tokenMatches(token: string, company: string): boolean {
  const t = token.toLowerCase().replace(/[^a-z0-9]/g, "");
  const c = compact(normalizeCompany(company));
  if (!t || !c) return false;
  // "duolingo" ↔ "Duolingo"; "jpmorganchase" ↔ "JPMorgan Chase"; a slug
  // that is the company plus a suffix ("stripejobs", "metacareers"); or
  // the start of a longer name ("jpmorgan" for "JPMorgan Chase"). Leaning
  // permissive is fine here: this only decides whether to warn.
  return (
    t === c ||
    (t.startsWith(c) && c.length >= 3) ||
    (c.startsWith(t) && t.length >= 4)
  );
}

/** Hiring sites whose link carries the company as a path segment. */
const PATH_SLUG_HOSTS = [
  "boards.greenhouse.io",
  "job-boards.greenhouse.io",
  "jobs.lever.co",
  "jobs.ashbyhq.com",
  "jobs.smartrecruiters.com",
  "apply.workable.com",
];

/** Hiring sites whose link carries the company as the first subdomain. */
const SUBDOMAIN_SLUG_SUFFIXES = [
  ".myworkdayjobs.com",
  ".bamboohr.com",
  ".breezy.hr",
  ".recruitee.com",
  ".teamtailor.com",
];

/** General job boards: the link says nothing about whose job it is. */
const GENERIC_HOSTS = [
  "linkedin.com",
  "indeed.com",
  "glassdoor.com",
  "ziprecruiter.com",
  "wellfound.com",
  "angel.co",
  "builtin.com",
  "monster.com",
  "dice.com",
  "simplyhired.com",
  "google.com",
  "workatastartup.com",
  "ycombinator.com",
  "otta.com",
  "welcometothejungle.com",
  "levels.fyi",
  "greenhouse.io",
  "lever.co",
  "ashbyhq.com",
  "smartrecruiters.com",
  "workable.com",
  "myworkdayjobs.com",
];

const hostIs = (host: string, domain: string) =>
  host === domain || host.endsWith(`.${domain}`);

/** The main name in a hostname: careers.duolingo.com → "duolingo". */
function hostName(host: string): string | null {
  const parts = host.split(".").filter(Boolean);
  if (parts.length < 2) return null;
  // Handle two-part public suffixes like co.uk / com.au.
  const sld = parts[parts.length - 2];
  if (parts.length >= 3 && ["co", "com", "org", "net", "ac"].includes(sld) && parts[parts.length - 1].length === 2) {
    return parts[parts.length - 3];
  }
  return sld;
}

interface UrlSignal {
  /** The company-ish token the link carries, if any. */
  token: string | null;
  host: string;
}

function readUrl(url: string): UrlSignal | null {
  let parsed: URL;
  try {
    parsed = new URL(/^https?:\/\//i.test(url) ? url : `https://${url}`);
  } catch {
    return null;
  }
  const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
  if (PATH_SLUG_HOSTS.includes(host)) {
    const slug = parsed.pathname.split("/").filter(Boolean)[0] ?? null;
    return { token: slug, host };
  }
  const sub = SUBDOMAIN_SLUG_SUFFIXES.find((s) => host.endsWith(s));
  if (sub) return { token: host.slice(0, -sub.length).split(".")[0] || null, host };
  if (GENERIC_HOSTS.some((d) => hostIs(host, d))) return { token: null, host };
  return { token: hostName(host), host };
}

/** The domain of a work email: "bob@duolingo.com" → "duolingo.com". */
function emailDomain(email: string | null | undefined): string | null {
  const at = (email || "").lastIndexOf("@");
  if (at < 0) return null;
  return (email || "").slice(at + 1).trim().toLowerCase() || null;
}

/**
 * Is this link a role at the sponsor's own company? See the file header
 * for the rule. "no-company" = the sponsor has no company on file, so
 * nothing can be posted until they add one.
 */
export function checkListingCompany(input: ListingCompanyInput): ListingCompanyCheck {
  const own = (input.ownCompany || "").trim();
  if (!normalizeCompany(own)) return { status: "no-company" };

  const link = readUrl(input.url);
  const domain = emailDomain(input.workEmail);

  // Anything pointing to the sponsor's own company wins outright.
  const linkIsOwn =
    !!link &&
    ((!!link.token && tokenMatches(link.token, own)) ||
      (!!domain && hostIs(link.host, domain)) ||
      (!!link.token && !!domain && hostName(domain) === link.token.toLowerCase()));
  const postingIsOwn = !!input.scrapedCompany && companiesMatch(input.scrapedCompany, own);
  if (linkIsOwn || postingIsOwn) return { status: "ok" };

  // Then: does anything reliable point somewhere else?
  const postingIsOther =
    input.scrapedCompanySource === "posting" &&
    !!normalizeCompany(input.scrapedCompany);
  const linkIsOther = !!link?.token;
  if (postingIsOther || linkIsOther) {
    return {
      status: "other-company",
      detectedCompany: postingIsOther ? (input.scrapedCompany || "").trim() : null,
    };
  }
  // Nothing either way (a LinkedIn link with no structured data): allow.
  // The listing still carries the sponsor's company, and the server checks.
  return { status: "ok" };
}
