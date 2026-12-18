// pendingSponsorLink — a sponsor's link (https://backchannel.it.com/r/<handle>
// [/<role-slug>]) the person opened but can't act on yet.
//
// The /r/... routes only ever write here; the authenticated shell reads it
// and opens the sponsor sheet (components/openLink/SponsorLinkHost).
// That split is what lets one link survive every way it can arrive:
//
//   - signed in, app running  → written, the route steps back, the shell
//     (already underneath) opens the sheet straight away;
//   - cold start              → written, the route hands over to the normal
//     launch routing (splash → home), the shell opens it once Home is up;
//   - signed out              → written to storage, kept through sign-in or
//     sign-up and the whole questionnaire (even an app restart in between),
//     opened when the new account first reaches Home;
//   - mid-onboarding          → written, the route steps back into the
//     questionnaire, opened when it finishes.
//
// Unlike lib/referrer.ts (first touch wins, for attribution), the LATEST
// link wins here: it's what the person wants to do now. Kept for 7 days —
// a link opened last month shouldn't pop up out of nowhere.

import AsyncStorage from "@react-native-async-storage/async-storage";
import { create } from "zustand";

const KEY = "@bc/pendingSponsorLink";
// Mirrors lib/sponsorLinks HANDLE_MIN/MAX — not imported, so this module
// (pulled into every logout path via sessionTeardown) stays free of the
// API client.
const HANDLE_MIN = 3;
const HANDLE_MAX = 30;
export const PENDING_LINK_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export interface PendingSponsorLink {
  /** Lowercase handle, already validated. */
  handle: string;
  /** "senior-product-designer-1a2b3c4d" when the link named a role. */
  roleSlug: string | null;
  /** The `?s=` attribution tag ("share", "qr", …) — analytics only. */
  ref: string | null;
  /** When it was opened (ms). */
  savedAt: number;
}

const HANDLE_RE = /^[a-z0-9](?:[a-z0-9]|-(?=[a-z0-9]))*$/;
/**
 * Title words, then the first 8 hex chars of the job id. Only the suffix
 * matters (it's how the server finds the role, like parse_role_slug); the
 * title part may hold anything a slug can — underscores included, which
 * older server slugs (Django slugify) kept.
 */
const ROLE_SLUG_RE = /^(?:[a-z0-9_-]*-)?[0-9a-f]{8}$/;
const ROLE_PREFIX_RE = /(?:^|-)([0-9a-f]{8})$/;
const REF_RE = /^[a-z0-9_-]{1,24}$/;

const first = (v: unknown): unknown => (Array.isArray(v) ? v[0] : v);

/** A handle as typed in a URL → its canonical form, or null if it can't be one. */
export function parseHandle(raw: unknown): string | null {
  const v = first(raw);
  if (typeof v !== "string") return null;
  let h: string;
  try {
    h = decodeURIComponent(v);
  } catch {
    h = v;
  }
  // "@yosef" and trailing dots/slashes are common when a link is pasted
  // out of a sentence ("my link: backchannel.it.com/r/yosef.").
  h = h.trim().toLowerCase().replace(/^@/, "").replace(/[./]+$/, "");
  if (h.length < HANDLE_MIN || h.length > HANDLE_MAX) return null;
  return HANDLE_RE.test(h) ? h : null;
}

/** A role segment → its slug, or null (also for things like "card.jpg"). */
export function parseRoleSlug(raw: unknown): string | null {
  const v = first(raw);
  if (typeof v !== "string") return null;
  const s = v.trim().toLowerCase().replace(/\/+$/, "");
  return s.length <= 120 && ROLE_SLUG_RE.test(s) ? s : null;
}

export function parseRef(raw: unknown): string | null {
  const v = first(raw);
  if (typeof v !== "string") return null;
  const s = v.trim().toLowerCase();
  return REF_RE.test(s) ? s : null;
}

/** Route params → a link worth remembering, or null for a mangled one. */
export function parseLinkParams(
  // Only these are read; anything else in the query (e.g. ?view=web, which
  // the site uses to keep a link in the browser) is ignored on purpose.
  params: { handle?: unknown; role?: unknown; s?: unknown; [other: string]: unknown },
  now: number = Date.now(),
): PendingSponsorLink | null {
  const handle = parseHandle(params.handle);
  if (!handle) return null;
  return {
    handle,
    roleSlug: parseRoleSlug(params.role),
    ref: parseRef(params.s),
    savedAt: now,
  };
}

/** The 8-hex job-id prefix at the end of a role slug. */
export function roleSlugPrefix(slug: string | null | undefined): string | null {
  if (!slug) return null;
  const m = ROLE_PREFIX_RE.exec(slug.toLowerCase());
  return m ? m[1] : null;
}

export function isExpired(link: PendingSponsorLink, now: number = Date.now()): boolean {
  return !(now - link.savedAt < PENDING_LINK_TTL_MS && now >= link.savedAt - 60_000);
}

function revive(raw: string | null, now: number): PendingSponsorLink | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw);
    if (!v || typeof v !== "object") return null;
    const handle = parseHandle(v.handle);
    if (!handle || typeof v.savedAt !== "number") return null;
    const link: PendingSponsorLink = {
      handle,
      roleSlug: parseRoleSlug(v.roleSlug),
      ref: parseRef(v.ref),
      savedAt: v.savedAt,
    };
    return isExpired(link, now) ? null : link;
  } catch {
    return null;
  }
}

// ── Storage ─────────────────────────────────────────────────────────────

export async function readPendingLink(
  now: number = Date.now(),
): Promise<PendingSponsorLink | null> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    const link = revive(raw, now);
    if (raw && !link) await AsyncStorage.removeItem(KEY).catch(() => {});
    return link;
  } catch {
    return null;
  }
}

async function writePendingLink(link: PendingSponsorLink): Promise<void> {
  try {
    await AsyncStorage.setItem(KEY, JSON.stringify(link));
  } catch {
    // The in-memory copy still carries this session.
  }
}

/**
 * The ask went through: forget the stored copy so a relaunch doesn't open
 * the sheet again, but keep the in-memory one — the sheet is still showing
 * "Sent". Only removes the record if it's still this link (a newer link
 * saved meanwhile stays).
 */
export async function forgetStoredPendingLink(link: PendingSponsorLink): Promise<void> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    if (!raw) return;
    const v = JSON.parse(raw);
    if (v && v.handle === link.handle && v.savedAt === link.savedAt) {
      await AsyncStorage.removeItem(KEY);
    }
  } catch {
    // Worst case the sheet reopens once on the next launch, saying "You asked".
  }
}

/** Per-device, so every "session over" path wipes it (sessionTeardown). */
export async function clearPendingSponsorLink(): Promise<void> {
  usePendingLinkStore.setState({ link: null });
  await AsyncStorage.removeItem(KEY).catch(() => {});
}

// ── Store ───────────────────────────────────────────────────────────────

interface PendingLinkState {
  link: PendingSponsorLink | null;
  hydrated: boolean;
  /** Remember a link (replaces any earlier one). */
  save: (link: PendingSponsorLink) => Promise<void>;
  /** Pull a link saved by an earlier launch into memory. */
  hydrate: () => Promise<void>;
  /** Done with it — sent, closed, or not actionable. */
  clear: () => Promise<void>;
}

export const usePendingLinkStore = create<PendingLinkState>((set, get) => ({
  link: null,
  hydrated: false,
  save: async (link) => {
    set({ link, hydrated: true });
    await writePendingLink(link);
  },
  hydrate: async () => {
    if (get().hydrated) return;
    const stored = await readPendingLink();
    // A link saved in memory while storage was being read wins.
    if (!get().link) set({ link: stored });
    set({ hydrated: true });
  },
  clear: clearPendingSponsorLink,
}));
