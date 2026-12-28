// Job text as people should read it. Boards hand out descriptions full of tags
// and titles with "&amp;" in them, and listings saved by older app versions
// still carry both, so this runs wherever a listing is read, not just where one
// is created.

/**
 * Clean rich/HTML-ish job text so UI surfaces render human-readable copy.
 * We keep line breaks for long-form fields and collapse noisy whitespace.
 */
export function cleanJobText(raw: string | null | undefined): string {
  if (!raw) return "";
  const withBreaks = raw
    .replace(/<\s*br\s*\/?\s*>/gi, "\n")
    .replace(/<\s*\/\s*(p|div|li|h1|h2|h3|h4|h5|h6)\s*>/gi, "\n")
    .replace(/<\s*li[^>]*>/gi, "- ");

  const noTags = withBreaks.replace(/<[^>]+>/g, " ");
  const decoded = noTags
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'");

  return decoded
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join("\n");
}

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

const TAGS = /<\/?[a-z][^>]*>|&lt;\/?[a-z]/i;

/** A stored description. Without tags only the entities change, so its own
 * paragraphs and spacing survive. */
export function listingText(raw: string | null | undefined): string {
  if (!raw) return "";
  return TAGS.test(raw) ? cleanListingText(raw) : decodeHtmlEntities(raw);
}

/** A stored title or company name. */
export function listingTitle(raw: string | null | undefined): string {
  return raw ? decodeHtmlEntities(raw).trim() : "";
}
