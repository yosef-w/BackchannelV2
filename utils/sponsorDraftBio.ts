// The first-draft bio on the sponsor questionnaire's last step, written from
// the answers already given.

const TENURE: Record<string, string> = {
  "< 1 year": "Less than a year",
  "1-3 years": "1 to 3 years",
  "3-5 years": "3 to 5 years",
  "5+ years": "More than 5 years",
};

export function buildDraftBio(answers: Record<number, string>): string {
  const company = (answers[0] || "").trim();
  const title = (answers[1] || "").trim();
  const tenure = TENURE[(answers[2] || "").trim()];
  const openToRefer = (answers[3] || "").toLowerCase();
  const parts: string[] = [];
  if (title && company) parts.push(`${title} at ${company}.`);
  else if (company) parts.push(`Works at ${company}.`);
  else if (title) parts.push(`${title}.`);
  if (tenure) parts.push(`${tenure} at the company.`);
  if (openToRefer.includes("yes"))
    parts.push("Open to referring qualified candidates.");
  else if (openToRefer.includes("case"))
    parts.push("Open to referrals on a case-by-case basis.");
  return parts.join(" ");
}
