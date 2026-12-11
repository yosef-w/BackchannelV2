// The door in the B: geometry for the launch animation (LaunchDoor.tsx).
//
// The logo mark is ONE outline. Its door is a notch cut up from the
// bottom of the B: the outline climbs the door frame (x = 53.5), runs
// along the top of the doorway to the tip at (141, 73.5), comes back to
// the top of the door's free edge (101.5, 88.25) and drops to its foot
// (101.5, 248.75), which hangs below the frame because the door has
// swung toward the viewer. The lower bowl is part of that door panel:
// its base tilts up to the right with it.
//
// Opening the door = moving every point of the door panel from its
// CLOSED position to where the real logo has it. Closed, the notch has
// no area, the base is dead level and the lower bowl mirrors the upper
// one, so the mark reads as a sealed, balanced B (the "Balanced" shape
// chosen 2026-12-11). Only moving the three notch points, as an earlier
// cut did, left the base sloped with a dip at the bottom-left.
//
// At progress 1 the string is the shipped logo path, byte for byte (see
// __tests__/launchDoorPath.test.ts), so the film lands exactly on the
// brand mark with no swap or cross-fade. The native splash image
// (assets/images/splash-door.png) is drawn from doorPath(0).

import { MARK } from "@/assets/brand/BackChannelLogo";

/** The open logo's outline points, in path order. */
const OPEN: number[] = (MARK.match(/-?\d+\.\d+/g) ?? []).map(Number);
if (OPEN.length !== 280 || !MARK.endsWith("Z")) {
  // Fail loudly in dev/tests if the logo vector is ever re-exported with
  // different points: the morph would otherwise silently draw garbage.
  throw new Error("launchDoorPath: MARK no longer has the expected 140 points");
}

// Point indices in the outline.
const FRAME_FOOT = 85; // bottom of the door frame
const FRAME_TOP = 86; // top of the frame: the only notch point that never moves
const NOTCH_END = 89; // the door's foot; 87–88 are the tip and edge top
const LAST = 139;

/**
 * Closed positions of the moving points: index 85, then 87…139 (door tip,
 * free edge, foot, then the lower bowl round to the waist).
 */
const CLOSED: readonly number[] = [
  53.50, 233.25, 53.50, 40.75, 53.50, 40.75, 53.50, 233.25,
  144.96, 233.25, 148.36, 233.09, 151.74, 232.67, 155.08, 232.02,
  158.37, 231.14, 161.60, 230.04, 164.75, 228.75, 167.82, 227.27,
  170.79, 225.61, 173.67, 223.78, 176.44, 221.80, 179.10, 219.67,
  181.64, 217.40, 184.06, 215.01, 186.34, 212.48, 188.50, 209.85,
  190.54, 207.12, 192.41, 204.27, 194.15, 201.35, 195.75, 198.34,
  197.19, 195.25, 198.48, 192.10, 199.60, 188.88, 200.58, 185.62,
  201.37, 182.31, 202.00, 178.96, 202.45, 175.58, 202.69, 172.19,
  202.72, 168.78, 202.53, 165.38, 202.14, 162.00, 201.56, 158.64,
  200.81, 155.32, 199.88, 152.04, 198.80, 148.81, 197.55, 145.64,
  196.15, 142.54, 194.60, 139.51, 192.89, 136.56, 191.05, 133.69,
  189.06, 130.93, 186.94, 128.26, 184.68, 125.71, 182.31, 123.27,
  179.79, 120.97, 177.17, 118.81, 174.43, 116.78, 171.58, 114.91,
  168.63, 113.21, 165.59, 111.68
];

/** viewBox that fits the mark in every state (open foot is the lowest point). */
export const MARK_VIEWBOX = { width: 202.75, height: 248.75 } as const;

const fmt = (x: number, y: number) => {
  "worklet";
  return "L" + x.toFixed(2) + " " + y.toFixed(2);
};

/** Points 0…84 never move: the stem, the top and the upper bowl. */
const HEAD = (() => {
  let s = "M" + OPEN[0].toFixed(2) + " " + OPEN[1].toFixed(2);
  for (let i = 1; i < FRAME_FOOT; i++) s += fmt(OPEN[i * 2], OPEN[i * 2 + 1]);
  return s;
})();
const FRAME_TOP_SEG = fmt(OPEN[FRAME_TOP * 2], OPEN[FRAME_TOP * 2 + 1]);

/** The closed B with the notch removed outright, so no hairline seam can render. */
export const SEALED_PATH = (() => {
  let s = HEAD + fmt(CLOSED[0], CLOSED[1]);
  // CLOSED[2…] starts at point 87; skip the notch (87…89), keep 90…139.
  for (let i = NOTCH_END + 1; i <= LAST; i++) {
    const k = (i - 86) * 2;
    s += fmt(CLOSED[k], CLOSED[k + 1]);
  }
  return s + "Z";
})();

/** Most a spring can carry the door past open before it settles. */
export const MAX_SWING = 1.1;

/**
 * SVG path for the mark with the door `p` of the way open: 0 is the
 * sealed B, 1 is the logo, a little past 1 is the spring overshoot.
 * A worklet so it runs on the UI thread every frame.
 */
export function doorPath(p: number): string {
  "worklet";
  if (p <= 0) return SEALED_PATH;
  if (p === 1) return MARK;
  const t = p > MAX_SWING ? MAX_SWING : p;
  const at = (i: number, k: number) =>
    fmt(
      CLOSED[k] + (OPEN[i * 2] - CLOSED[k]) * t,
      CLOSED[k + 1] + (OPEN[i * 2 + 1] - CLOSED[k + 1]) * t,
    );
  let s = HEAD + at(FRAME_FOOT, 0) + FRAME_TOP_SEG;
  for (let i = FRAME_TOP + 1; i <= LAST; i++) s += at(i, (i - 86) * 2);
  return s + "Z";
}

/**
 * The door's swing: a damped spring (damping ratio 0.76) that passes open
 * by about 2.5% and is at rest by the end of its window. Like a real door
 * meeting its stop, which is what reads as weight rather than a slide.
 */
export function swing(x: number): number {
  "worklet";
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  const z = 0.76;
  const w = 10;
  const wd = w * Math.sqrt(1 - z * z);
  return (
    1 -
    Math.exp(-z * w * x) * (Math.cos(wd * x) + ((z * w) / wd) * Math.sin(wd * x))
  );
}
