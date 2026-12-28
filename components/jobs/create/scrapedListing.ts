// scrapedListing — turning what a job page says into what the server stores.
//
// Two halves: cleaning what the scraper found (pay in any unit or currency,
// HTML-escaped text) for the review screen, and building the publish payload
// from what the sponsor confirmed. Pure, so both can be tested directly.

import { cleanJobText } from "@/components/jobs/jobTransforms";
import { fullPayText, parseCurrency, parsePayRange, UNIT_TO_YEAR } from "../mine/yourRoles";

const NAMED_ENTITIES: Record<string, string> = {
  nbsp: " ",
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  rsquo: "\u2019",
  lsquo: "\u2018",
  rdquo: "\u201D",
  ldquo: "\u201C",
  ndash: "\u2013",
  mdash: "\u2014",
  hellip: "\u2026",
  bull: "\u2022",
  middot: "\u00B7",
  trade: "\u2122",
  reg: "\u00AE",
  copy: "\u00A9",
  euro: "\u20AC",
  pound: "\u00A3",
  eacute: "\u00E9",
  aacute: "\u00E1",
  iacute: "\u00ED",
  oacute: "\u00F3",
  uacute: "\u00FA",
  ntilde: "\u00F1",
  uuml: "\u00FC",
  ouml: "\u00F6",
  auml: "\u00E4",
};

/** "You&rsquo;ll &#38; I" → "You’ll & I". Unknown entities are left alone. */
export function decodeHtmlEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, body: string) => {
    if (body[0] !== "#") return NAMED_ENTITIES[body.toLowerCase()] ?? whole;
    const code = /^#x/i.test(body) ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
  });
}

/** A posting's description as plain text. Some boards escape the whole
 * thing ("&lt;p&gt;Hi&lt;/p&gt;"), so those are unescaped before the tags
 * come off; everywhere else tags go first, so "pay &lt; 100" survives. */
export function cleanListingText(raw: string | null | undefined): string {
  if (!raw) return "";
  const escaped = !/<\/?[a-z]/i.test(raw) && /&lt;\/?[a-z]/i.test(raw);
  return decodeHtmlEntities(cleanJobText(escaped ? decodeHtmlEntities(raw) : raw));
}

type Scraped = Record<string, string | null | undefined> | null | undefined;

/** The posting's pay as yearly dollars-and-cents text ("$93,600–$124,800"),
 * ready to edit. Falls back to whatever text the page had. */
export function scrapedPay(structured: Scraped): string {
  const min = Number(structured?.salaryMin) || 0;
  const max = Number(structured?.salaryMax) || 0;
  if (!min && !max) return structured?.salary || "";
  const unit = (structured?.salaryUnit || "").toUpperCase();
  const named = Object.keys(UNIT_TO_YEAR).find((u) => unit.startsWith(u));
  // No unit and a number this small can only be an hourly rate.
  const perYear = UNIT_TO_YEAR[named ?? ((max || min) < 1000 ? "HOUR" : "YEAR")];
  return fullPayText(
    min ? Math.round(min * perYear) : null,
    max ? Math.round(max * perYear) : null,
    structured?.salaryCurrency,
  );
}

export interface ListingFields {
  title: string;
  location: string;
  salary: string;
  type: string;
  description: string;
}

/** The listing in the names POST /api/jobs/create-from-url/ reads. */
export function buildStructured(
  fields: ListingFields,
  company: string,
  scraped: Scraped,
): Record<string, string | number | boolean | null> {
  const pay = parsePayRange(fields.salary);
  const hybrid = /\bhybrid\b/i.test(fields.location);
  const remote = !hybrid && (/\bremote\b/i.test(fields.location) || scraped?.remote === "true");
  return {
    title: fields.title || null,
    company: company.trim() || null,
    location: fields.location || null,
    description: fields.description || null,
    employment_type: fields.type || null,
    salary: fields.salary || null,
    ...(pay && {
      salary_min: pay.min,
      salary_max: pay.max,
      salary_currency: parseCurrency(fields.salary) ?? "USD",
    }),
    ...(remote && { remote_option: true, work_arrangement: "Remote" }),
    ...(hybrid && { work_arrangement: "Hybrid" }),
    datePosted: scraped?.datePosted ?? null,
  };
}
