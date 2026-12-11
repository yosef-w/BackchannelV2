// The door in the B: geometry for the launch animation (LaunchDoor.tsx).
//
// The logo mark is ONE outline. Its door is a notch cut up from the
// bottom of the B: the outline climbs the door frame (x = 53.5), runs
// along the top of the doorway to the tip at (141, 73.5), comes back to
// the top of the door's free edge (101.5, 88.25) and drops to its foot
// (101.5, 248.75), which hangs a little below the frame because the
// door has swung toward the viewer.
//
// Opening the door = sliding those three points from the hinge line out
// to where the real logo has them. At progress 0 they all sit on the
// frame, the notch has no area, and the mark reads as a solid, closed B.
// At progress 1 the string is the shipped logo path, byte for byte
// (see __tests__/launchDoorPath.test.ts), so the animation lands exactly
// on the brand mark with no swap or cross-fade.

import { MARK } from "@/assets/brand/BackChannelLogo";

/** The door's three moving points as they appear in MARK (open state). */
const DOOR_SEGMENT = "L141.00 73.50L101.50 88.25L101.50 248.75";
/** Everything up to and including the climb to the top of the frame. */
const FRAME_TOP = "L53.50 40.75";

const splitAt = MARK.indexOf(FRAME_TOP + DOOR_SEGMENT);
if (splitAt < 0) {
  // Fail loudly in dev/tests if the logo vector is ever re-exported with
  // different numbers — the morph would otherwise silently draw garbage.
  throw new Error("launchDoorPath: MARK no longer contains the door segment");
}
const HEAD = MARK.slice(0, splitAt + FRAME_TOP.length);
const TAIL = MARK.slice(splitAt + FRAME_TOP.length + DOOR_SEGMENT.length);

// Hinge-side (closed) and logo (open) positions of each moving point.
// Closed: the tip and the free edge's top fold onto the frame's top
// corner, the foot onto the frame's foot (53.5, 235.25).
const TIP = { x0: 53.5, y0: 40.75, x1: 141, y1: 73.5 };
const EDGE_TOP = { x0: 53.5, y0: 40.75, x1: 101.5, y1: 88.25 };
const EDGE_FOOT = { x0: 53.5, y0: 235.25, x1: 101.5, y1: 248.75 };

/** viewBox that fits the mark in every state (open foot is the lowest point). */
export const MARK_VIEWBOX = { width: 202.75, height: 248.75 } as const;

/**
 * SVG path for the mark with the door `p` of the way open (0 = closed B,
 * 1 = the logo). A worklet so it runs on the UI thread every frame.
 */
export function doorPath(p: number): string {
  "worklet";
  const t = p < 0 ? 0 : p > 1 ? 1 : p;
  const pt = (s: { x0: number; y0: number; x1: number; y1: number }) =>
    "L" +
    (s.x0 + (s.x1 - s.x0) * t).toFixed(2) +
    " " +
    (s.y0 + (s.y1 - s.y0) * t).toFixed(2);
  return HEAD + pt(TIP) + pt(EDGE_TOP) + pt(EDGE_FOOT) + TAIL;
}
