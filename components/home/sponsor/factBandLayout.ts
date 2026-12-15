// factBandLayout — which of the applicant's quick facts ride on the card's paper
// band, and how they're laid out (2026-12-15, "photo plus a fact band").
// Pure, so the edge cases are testable without rendering.
//
// The band sits under the photo and shows up to three facts side by side:
// small caps labels over serif values, like the job card's ledger. It must
// never truncate a label or break a value mid-word, so we measure the text
// (real glyph widths of DM Sans caps and DM Serif values) against the
// measured column width
// and step down: three columns → two → a stacked list (accessibility text
// sizes always get the list). Facts that don't make the band aren't dropped:
// the card's record lists them under "More details" (DetailsSection).

import type { StatCell } from "./model";

export type FactBandMode = "columns" | "list";

export interface FactBandLayout {
  mode: FactBandMode;
  /** Shown on the band, in order. Empty → no band at all. */
  shown: StatCell[];
  /** The rest, for the record below the card. */
  overflow: StatCell[];
}

/** Most facts the band ever shows; the rest go to the record. */
export const BAND_MAX = 3;
/** List mode keeps the band short enough to leave the photo its room. */
export const BAND_LIST_MAX = 2;

// ── Metrics (kept in step with FactBand's styles) ─────────────────────────
export const BAND_PAD_X = 6;
export const CELL_PAD_X = 14;
export const LABEL_SIZE = 12;
export const LABEL_TRACKING = 1.2;
export const VALUE_SIZE = 18;
/** Labels stop growing here (FontScale.label). */
const LABEL_MAX_SCALE = 1.5;
/** A little slack so an estimate that's slightly short never clips. */
const SAFETY = 4;

// Advance widths in em, read from the bundled font files with fontTools
// (DMSans_500Medium for the caps labels, DMSerifDisplay_400Regular for the
// values). Kerning is ignored, which only ever makes an estimate wider.
// Anything not in the tables (accents, other scripts) is counted as wide.
const CAPS_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789 /&-.,'+()";
const CAPS_EM = [0.678, 0.614, 0.724, 0.694, 0.571, 0.542, 0.764, 0.691, 0.246, 0.514, 0.606, 0.537, 0.855, 0.703, 0.777, 0.591, 0.777, 0.606, 0.587, 0.572, 0.665, 0.68, 0.984, 0.624, 0.597, 0.552, 0.69, 0.328, 0.577, 0.594, 0.621, 0.614, 0.63, 0.535, 0.616, 0.63, 0.256, 0.403, 0.748, 0.552, 0.215, 0.202, 0.171, 0.559, 0.383, 0.383];

const SERIF_CHARS = " !\"#$%&'()*+,-./0123456789:;<=>?@ABCDEFGHIJKLMNOPQRSTUVWXYZ[\\]^_`abcdefghijklmnopqrstuvwxyz{|}~–—€£’·";
const SERIF_EM = [0.218, 0.333, 0.425, 0.557, 0.532, 0.871, 0.721, 0.223, 0.368, 0.368, 0.433, 0.541, 0.3, 0.332, 0.3, 0.342, 0.502, 0.35, 0.532, 0.532, 0.538, 0.532, 0.53, 0.489, 0.502, 0.532, 0.3, 0.3, 0.541, 0.541, 0.541, 0.506, 0.877, 0.65, 0.598, 0.603, 0.648, 0.555, 0.538, 0.656, 0.691, 0.301, 0.427, 0.654, 0.54, 0.791, 0.653, 0.67, 0.565, 0.67, 0.628, 0.521, 0.627, 0.649, 0.632, 0.921, 0.614, 0.59, 0.56, 0.342, 0.336, 0.342, 0.541, 0.532, 0.4, 0.518, 0.581, 0.494, 0.574, 0.507, 0.343, 0.531, 0.58, 0.28, 0.281, 0.582, 0.286, 0.871, 0.578, 0.545, 0.578, 0.565, 0.441, 0.436, 0.361, 0.567, 0.53, 0.781, 0.568, 0.536, 0.465, 0.338, 0.267, 0.338, 0.541, 0.532, 0.832, 0.532, 0.532, 0.215, 0.3];
const CAPS_FALLBACK = 0.8;
const SERIF_FALLBACK = 0.72;

function lookup(chars: string, em: number[]): Map<string, number> {
  const m = new Map<string, number>();
  [...chars].forEach((c, i) => m.set(c, em[i]));
  return m;
}
const CAPS = lookup(CAPS_CHARS, CAPS_EM);
const SERIF = lookup(SERIF_CHARS, SERIF_EM);

function capsWidth(text: string, size: number, tracking: number): number {
  const chars = [...text.toUpperCase()];
  const em = chars.reduce((sum, ch) => sum + (CAPS.get(ch) ?? CAPS_FALLBACK), 0);
  return em * size + Math.max(0, chars.length - 1) * tracking;
}

function serifWordWidth(word: string, size: number): number {
  let em = 0;
  for (const ch of word) em += SERIF.get(ch) ?? SERIF_FALLBACK;
  return em * size;
}

/** Widest unbreakable run in a value (values may wrap at spaces). */
function longestWord(value: string, size: number): number {
  return Math.max(0, ...value.split(/\s+/).map((w) => serifWordWidth(w, size)));
}

/** Can `cells` sit side by side in `columns` columns at this width? */
export function fitsColumns(
  cells: StatCell[],
  columns: number,
  cardWidth: number,
  fontScale: number,
): boolean {
  if (columns <= 0 || cells.length === 0) return false;
  const inner = (cardWidth - BAND_PAD_X * 2) / columns - CELL_PAD_X * 2 - SAFETY;
  const labelScale = Math.min(Math.max(fontScale, 1), LABEL_MAX_SCALE);
  const valueScale = Math.max(fontScale, 1);
  return cells.slice(0, columns).every(
    (c) =>
      capsWidth(c.label, LABEL_SIZE * labelScale, LABEL_TRACKING) <= inner &&
      longestWord(c.value, VALUE_SIZE * valueScale) <= inner,
  );
}

/**
 * Lays out the band. `stacked` is shouldStackForFontScale — at those sizes
 * columns are never readable, so it's the list straight away.
 */
export function factBandLayout(
  cells: StatCell[],
  cardWidth: number,
  fontScale: number,
  stacked: boolean,
): FactBandLayout {
  const usable = cells.filter((c) => c.label.trim() && c.value.trim());
  if (usable.length === 0) return { mode: "columns", shown: [], overflow: [] };
  if (!stacked) {
    for (let n = Math.min(BAND_MAX, usable.length); n >= 2; n--) {
      if (fitsColumns(usable, n, cardWidth, fontScale)) {
        return { mode: "columns", shown: usable.slice(0, n), overflow: usable.slice(n) };
      }
    }
    // A lone fact always fits a full-width column.
    if (usable.length === 1) return { mode: "columns", shown: usable, overflow: [] };
  }
  const n = Math.min(BAND_LIST_MAX, usable.length);
  return { mode: "list", shown: usable.slice(0, n), overflow: usable.slice(n) };
}
