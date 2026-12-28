// The rows behind a profile's experience, education, certifications and
// languages, in one shape.
//
// The server stores two shapes in the same columns and returns them raw:
//   - rows edited in the app:  { jobTitle, company, startDate, … }
//   - rows the résumé reader wrote: { title, company, dates, … },
//     { degree, school, year }, and plain strings for certifications and
//     languages.
// Every screen that shows someone's rows should read them through here, or
// a résumé-filled profile shows up with no job titles and no schools.

export interface ExperienceRow {
  id?: string;
  jobTitle: string;
  company: string;
  startDate: string;
  endDate: string;
  current: boolean;
  description: string;
}
export interface EducationRow {
  id?: string;
  degree: string;
  major: string;
  university: string;
  graduationYear: string;
  gpa: string;
}
export interface CertificationRow {
  name: string;
  organization: string;
  year: string;
}
export interface LanguageRow {
  language: string;
  proficiency: string;
}

const text = (v: unknown): string =>
  typeof v === "string" ? v : typeof v === "number" ? String(v) : "";
const row = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" ? (v as Record<string, unknown>) : {};

// "Jan 2022 – Present", "2019 - 2022", "June 2019 to Present". A bare hyphen
// only counts right after a year and before another date, so "2019-01 -
// 2022-03" keeps its months.
const RANGE =
  /\s+(?:-|to)\s+|\s*[\u2013\u2014]\s*|(?<=\d{4})-(?=\d{4}$|[A-Za-z]|\d{1,2}\/)/i;

export function normalizeExperience(raw: unknown): ExperienceRow {
  const r = row(raw);
  let startDate = text(r.startDate);
  let endDate = text(r.endDate);
  let current = r.current === true;
  // Also a whole range saved as the start date, which earlier versions of
  // the app did to "June 2019 to Present".
  const range = startDate ? (endDate || current ? "" : startDate) : text(r.dates);
  const [from = "", to = ""] = range.split(RANGE);
  if (to || !startDate) {
    startDate = from.trim();
    endDate = to.trim();
  }
  if (/^(present|current|currently|now|today)$/i.test(endDate.trim())) {
    current = true;
    endDate = "";
  }
  return {
    ...r,
    jobTitle: text(r.jobTitle) || text(r.title),
    company: text(r.company),
    startDate,
    endDate,
    current,
    description: text(r.description),
  };
}

export function normalizeEducation(raw: unknown): EducationRow {
  const r = row(raw);
  // The résumé reader may give a range ("2016 - 2020"): the last year is
  // the graduation year.
  const years = text(r.year).match(/\d{4}/g);
  return {
    ...r,
    degree: text(r.degree),
    major: text(r.major),
    university: text(r.university) || text(r.school),
    graduationYear:
      text(r.graduationYear) || years?.[years.length - 1] || text(r.year),
    gpa: text(r.gpa),
  };
}

export function normalizeCertification(raw: unknown): CertificationRow {
  if (typeof raw === "string") {
    return { name: raw.trim(), organization: "", year: "" };
  }
  const r = row(raw);
  return {
    name: text(r.name),
    organization: text(r.organization),
    year: text(r.year),
  };
}

export function normalizeLanguage(raw: unknown): LanguageRow {
  if (typeof raw === "string") {
    // "Spanish (Fluent)" or "Spanish - Fluent"; "Serbo-Croatian" is one word.
    const m = raw.trim().match(/^(.+?)\s*(?:\((.+)\)|\s[\u2013\u2014-]\s(.+))$/);
    return m
      ? { language: m[1].trim(), proficiency: (m[2] || m[3]).trim() }
      : { language: raw.trim(), proficiency: "" };
  }
  const r = row(raw);
  return { language: text(r.language), proficiency: text(r.proficiency) };
}

/** Nothing typed yet: a row someone added and left empty. */
export function isBlankEntry(entry: object): boolean {
  return Object.entries(entry).every(
    ([key, value]) =>
      key === "id" || typeof value !== "string" || !value.trim(),
  );
}

/** The rows worth saving or showing. */
export function filledEntries<T extends object>(entries: T[]): T[] {
  return entries.filter((e) => !isBlankEntry(e));
}

/**
 * What an editor should list after the saved rows change: its own list
 * while that still matches (so a row just added and still empty stays on
 * screen), else the saved one.
 */
export function keepBlankDrafts<T extends object>(local: T[], saved: T[]): T[] {
  return JSON.stringify(filledEntries(local)) === JSON.stringify(saved)
    ? local
    : saved;
}

/** The job someone holds now: the one marked current, else the first. */
export function currentExperience<T extends { current?: boolean }>(
  rows: T[],
): T | undefined {
  return rows.find((r) => r.current) ?? rows[0];
}
