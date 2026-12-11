/**
 * The launch door morph must land EXACTLY on the shipped logo — the film
 * ends on the real mark with no swap, so any drift here would show as a
 * visibly wrong B for the rest of the intro.
 */
import { MARK } from "@/assets/brand/BackChannelLogo";
import { doorPath } from "../launchDoorPath";

describe("doorPath", () => {
  it("is the real logo mark, byte for byte, when fully open", () => {
    expect(doorPath(1)).toBe(MARK);
  });

  it("collapses the door notch onto the frame when closed (a solid B)", () => {
    const closed = doorPath(0);
    expect(closed).toContain(
      "L53.50 40.75L53.50 40.75L53.50 40.75L53.50 235.25L163.60 225.06",
    );
    expect(closed).not.toContain("L141.00 73.50");
  });

  it("clamps progress outside 0…1", () => {
    expect(doorPath(-0.5)).toBe(doorPath(0));
    expect(doorPath(1.2)).toBe(doorPath(1));
  });

  it("moves the door's free edge monotonically to the right", () => {
    const edgeX = (p: number) => {
      // The free edge's foot is the third moving point.
      const m = doorPath(p).match(
        /L53\.50 40\.75L[\d.]+ [\d.]+L[\d.]+ [\d.]+L([\d.]+) /,
      );
      return Number(m?.[1]);
    };
    expect(edgeX(0)).toBeCloseTo(53.5);
    expect(edgeX(0.5)).toBeCloseTo(77.5);
    expect(edgeX(1)).toBeCloseTo(101.5);
  });
});
