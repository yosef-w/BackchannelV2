// Combining a profile typed on this phone with the one on the server.

import type { AutofillData } from "@/stores/useUserProfileStore";

export const blankProfileData = (): AutofillData => ({
  personal: {
    firstName: "",
    lastName: "",
    fullName: "",
    email: "",
    phone: "",
    portfolio: "",
    workEmail: "",
    address: { street: "", city: "", state: "", zip: "", country: "" },
  },
  professional: {
    title: "",
    company: "",
    currentRole: "",
    yearsExperience: "",
    summary: "",
    desiredSalary: "",
    availableStartDate: "",
    targetIndustry: "",
    seekingPosition: "",
    experiences: [],
    yearsAtCompany: "",
  },
  education: {
    degree: "",
    major: "",
    university: "",
    graduationYear: "",
    gpa: "",
    entries: [],
  },
  preferences: {
    workAuthorization: "",
    willingToRelocate: "",
    requiresSponsorship: "",
    securityClearance: "",
  },
  demographics: { gender: "", ethnicity: "", veteran: "", disability: "" },
  skills: [],
  insights: [],
  workPreferences: [],
  desiredRoles: [],
  resumeUrl: null,
  certifications: [],
  languages: [],
  achievements: "",
  sponsorCompanies: [],
  notificationPreferences: {},
});

type Dict = Record<string, unknown>;
const isDict = (v: unknown): v is Dict =>
  !!v && typeof v === "object" && !Array.isArray(v);
const same = (a: unknown, b: unknown) =>
  JSON.stringify(a ?? "") === JSON.stringify(b ?? "");

/** `value` with everything `shape` has: a missing or wrong-typed list, group
 * or text falls back to the blank one. Keys `shape` doesn't know are kept. */
function fill(shape: unknown, value: unknown): unknown {
  if (Array.isArray(shape)) return Array.isArray(value) ? value : shape;
  if (isDict(shape)) {
    const v = isDict(value) ? value : {};
    const out: Dict = { ...v };
    for (const key of Object.keys(shape)) out[key] = fill(shape[key], v[key]);
    return out;
  }
  if (typeof shape === "string") return typeof value === "string" ? value : shape;
  return value ?? shape;
}

/** A profile saved by an older version of the app, which may lack fields
 * added since (reading `.length` of one stopped every later load). */
export function withProfileDefaults(stored: unknown): AutofillData {
  return fill(blankProfileData(), stored) as AutofillData;
}

/** What makes two rows of a list the same entry. */
function rowKey(row: unknown): string {
  if (!isDict(row)) return String(row).trim().toLowerCase();
  const id = row.id ?? row.question ?? row.name ?? row.language;
  return typeof id === "string" && id.trim()
    ? id.trim().toLowerCase()
    : JSON.stringify(row);
}

function mergeList(base: unknown[], local: unknown[], server: unknown[]) {
  const localKeys = new Set(local.map(rowKey));
  const removed = new Set(
    base.map(rowKey).filter((key) => !localKeys.has(key)),
  );
  const changed = new Map(
    local
      .filter((row) => !base.some((b) => same(b, row)))
      .map((row) => [rowKey(row), row]),
  );
  const out: unknown[] = [];
  for (const row of server) {
    const key = rowKey(row);
    if (changed.has(key)) {
      out.push(changed.get(key));
      changed.delete(key);
    } else if (!removed.has(key)) {
      out.push(row);
    }
  }
  return [...out, ...changed.values()];
}

/**
 * Edits made before the profile had loaded, laid over the real one.
 * `base` is what was on screen before the edits (usually blank), `local`
 * what's there now. Only what differs between the two is the user's doing;
 * everything else is the server's. A list row added to an unseen list joins
 * it rather than replacing it.
 */
export function mergeUnseenEdits<T>(base: T, local: T, server: T): T {
  if (same(base, local)) return server;
  if (Array.isArray(local)) {
    return mergeList(
      Array.isArray(base) ? base : [],
      local,
      Array.isArray(server) ? server : [],
    ) as T;
  }
  if (isDict(local)) {
    const b: Dict = isDict(base) ? base : {};
    const s: Dict = isDict(server) ? server : {};
    const out: Dict = { ...s };
    for (const key of Object.keys(local)) {
      out[key] = mergeUnseenEdits(b[key], local[key], s[key]);
    }
    return out as T;
  }
  return local;
}
