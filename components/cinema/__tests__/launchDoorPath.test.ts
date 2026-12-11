/**
 * The launch door morph must start on a clean, sealed B (it has to match
 * the native splash image) and land EXACTLY on the shipped logo, since
 * the film ends on the real mark with no swap.
 */
import { MARK } from "@/assets/brand/BackChannelLogo";
import { doorPath, MAX_SWING, SEALED_PATH, swing } from "../launchDoorPath";

const points = (d: string) =>
  [...d.matchAll(/(-?\d+\.\d+) (-?\d+\.\d+)/g)].map((m) => [Number(m[1]), Number(m[2])]);

describe("doorPath", () => {
  it("is the real logo mark, byte for byte, when fully open", () => {
    expect(doorPath(1)).toBe(MARK);
  });

  it("is the sealed B when closed: no notch, a dead-level base", () => {
    expect(doorPath(0)).toBe(SEALED_PATH);
    expect(SEALED_PATH).not.toContain("L141.00 73.50");
    expect(SEALED_PATH).not.toContain("L53.50 40.75");
    // Nothing hangs below the base line: no dip at the bottom-left.
    expect(Math.max(...points(SEALED_PATH).map(([, y]) => y))).toBe(233.25);
    // The base runs level from the stem to where the lower bowl starts.
    expect(SEALED_PATH).toContain("L46.37 233.25L53.50 233.25L144.96 233.25");
  });

  it("keeps the same outline (same point count) for every open state", () => {
    const n = points(MARK).length;
    for (const p of [0.01, 0.3, 0.7, 1.02]) expect(points(doorPath(p))).toHaveLength(n);
  });

  it("clamps progress below 0 and past the spring's reach", () => {
    expect(doorPath(-0.5)).toBe(doorPath(0));
    expect(doorPath(5)).toBe(doorPath(MAX_SWING));
  });

  it("moves the door's free edge monotonically to the right", () => {
    const edgeX = (p: number) => {
      // The free edge's foot is the third point after the frame top.
      const m = doorPath(p).match(
        /L53\.50 40\.75L[\d.]+ [\d.]+L[\d.]+ [\d.]+L([\d.]+) /,
      );
      return Number(m?.[1]);
    };
    expect(edgeX(0.001)).toBeCloseTo(53.55, 1);
    expect(edgeX(0.5)).toBeCloseTo(77.5);
    expect(edgeX(0.999)).toBeCloseTo(101.45, 1);
  });
});

describe("swing", () => {
  it("starts shut, passes open by a few percent, and comes to rest open", () => {
    expect(swing(0)).toBe(0);
    expect(swing(1)).toBe(1);
    let peak = 0;
    for (let x = 0; x <= 1; x += 0.01) peak = Math.max(peak, swing(x));
    expect(peak).toBeGreaterThan(1.01);
    expect(peak).toBeLessThan(MAX_SWING);
    expect(swing(0.98)).toBeCloseTo(1, 2);
  });
});
