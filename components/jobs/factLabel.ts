// factLabel — a job fact (employment type, level) as a sentence-case pill
// label. Feeds send raw values like "FULLTIME" or "MID_LEVEL".

/** Fact pills are sentence case now (they used to be forced into tiny
 * caps, which hid raw feed values like "FULLTIME" or "MID_LEVEL"). */
const FACT_LABELS: Record<string, string> = {
  FULLTIME: "Full-time",
  FULL_TIME: "Full-time",
  PARTTIME: "Part-time",
  PART_TIME: "Part-time",
  CONTRACTOR: "Contract",
  CONTRACT: "Contract",
  INTERN: "Internship",
  INTERNSHIP: "Internship",
  TEMPORARY: "Temporary",
};
export function factLabel(raw: string): string {
  const v = raw.trim();
  const key = v.toUpperCase().replace(/[\s-]+/g, "_");
  if (FACT_LABELS[key]) return FACT_LABELS[key];
  if (FACT_LABELS[key.replace(/_/g, "")]) return FACT_LABELS[key.replace(/_/g, "")];
  // SHOUTING or snake_case from a feed → "Mid level"; anything already
  // cased by a person is left alone.
  if (v === v.toUpperCase() || v.includes("_")) {
    const words = v.replace(/_/g, " ").toLowerCase();
    return words.charAt(0).toUpperCase() + words.slice(1);
  }
  return v;
}
