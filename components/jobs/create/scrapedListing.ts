// scrapedListing — turning what a job page says into what the server stores.
//
// Two halves: cleaning what the scraper found (pay in any unit or currency,
// HTML-escaped text) for the review screen, and building the publish payload
// from what the sponsor confirmed. Pure, so both can be tested directly.

export { cleanListingText, decodeHtmlEntities } from "@/utils/listingText";
import { decodeHtmlEntities } from "@/utils/listingText";
import { fullPayText, parseCurrency, parsePayRange, UNIT_TO_YEAR } from "../mine/yourRoles";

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
  // The page's own "remote" only holds while its place does: someone who
  // changed Where to a city was correcting it.
  const samePlace =
    fields.location.trim() === decodeHtmlEntities(scraped?.location || "").trim();
  const remote =
    !hybrid &&
    (/\bremote\b/i.test(fields.location) || (scraped?.remote === "true" && samePlace));
  // A currency we have no symbol for still shows as its code in the field.
  const pageCurrency = scraped?.salaryCurrency?.trim().toUpperCase();
  const keptCurrency =
    pageCurrency && fields.salary.toUpperCase().includes(pageCurrency) ? pageCurrency : null;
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
      salary_currency: parseCurrency(fields.salary) ?? keptCurrency ?? "USD",
    }),
    ...(remote && { remote_option: true, work_arrangement: "Remote" }),
    ...(hybrid && { work_arrangement: "Hybrid" }),
    datePosted: scraped?.datePosted ?? null,
  };
}
