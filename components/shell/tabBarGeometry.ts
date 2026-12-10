// The floating tab bar's geometry (components/shell/FloatingTabBar.tsx),
// kept out of the component so it can be unit-tested without the icon set.

import { Layout } from "@/lib/responsive";

export const BAR_HEIGHT = 62;

// ── Lens geometry ──────────────────────────────────────────────────────────
// The capsule's hairline border sits INSIDE its 62pt, so the row (and the
// lens inside it) has 60pt to work with. The lens keeps LENS_MARGIN from
// the capsule's inner edge on every side — top/bottom directly, and at the
// two ends via ROW_PAD + LENS_INSET — so its 25pt radius runs concentric
// with the capsule's 30pt inner radius.
export const BAR_BORDER = 1;
export const INNER_HEIGHT = BAR_HEIGHT - BAR_BORDER * 2;
export const LENS_MARGIN = 5;
export const ROW_PAD = 2;
export const LENS_INSET = LENS_MARGIN - ROW_PAD;
export const LENS_HEIGHT = INNER_HEIGHT - LENS_MARGIN * 2;
// Tabs are equal slots. A slot never grows past this, so with fewer tabs
// (applicants have three) the capsule tightens around them instead of
// stretching each slot — and the lens — into a long bar.
export const TAB_SLOT_MAX = 96;

/** Where the lens sits for the `index`-th of `count` tabs, in a row
 * `rowWidth` wide (row-relative x, as the absolutely-positioned lens
 * measures it). */
export function lensFrame(rowWidth: number, count: number, index: number) {
  if (rowWidth <= 0 || count <= 0 || index < 0 || index >= count) return null;
  const slot = (rowWidth - ROW_PAD * 2) / count;
  return { x: ROW_PAD + index * slot + LENS_INSET, width: slot - LENS_INSET * 2 };
}

/** The capsule's width: equal slots of at most TAB_SLOT_MAX, never wider
 * than 90% of the window or Layout.tabBarMaxWidth. */
export function capsuleWidthFor(windowWidth: number, count: number) {
  return Math.min(
    windowWidth * 0.9,
    Layout.tabBarMaxWidth,
    count * TAB_SLOT_MAX + (ROW_PAD + BAR_BORDER) * 2,
  );
}
