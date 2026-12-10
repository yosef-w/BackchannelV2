import {
  BAR_BORDER,
  BAR_HEIGHT,
  LENS_HEIGHT,
  LENS_MARGIN,
  capsuleWidthFor,
  lensFrame,
} from "../tabBarGeometry";

// The row sits inside the capsule's border.
const rowWidthFor = (capsule: number) => capsule - BAR_BORDER * 2;

describe("capsuleWidthFor", () => {
  it("fills 90% of a phone with four tabs", () => {
    // iPhone 17: 402pt wide.
    expect(capsuleWidthFor(402, 4)).toBeCloseTo(361.8);
  });

  it("tightens around three tabs instead of stretching them", () => {
    expect(capsuleWidthFor(402, 3)).toBe(3 * 96 + 6);
  });

  it("never passes the iPad cap", () => {
    expect(capsuleWidthFor(1024, 4)).toBeLessThanOrEqual(390);
  });
});

describe("lensFrame", () => {
  const row = rowWidthFor(capsuleWidthFor(402, 4));

  it("is the same size on every tab", () => {
    const widths = [0, 1, 2, 3].map((i) => lensFrame(row, 4, i)!.width);
    expect(new Set(widths.map((w) => w.toFixed(3))).size).toBe(1);
  });

  it("is a wide pill, not the old near-circle", () => {
    const { width } = lensFrame(row, 4, 0)!;
    expect(width).toBeGreaterThan(80);
    expect(width).toBeGreaterThan(LENS_HEIGHT * 1.5);
  });

  it("keeps the same margin at both ends as above and below", () => {
    const first = lensFrame(row, 4, 0)!;
    const last = lensFrame(row, 4, 3)!;
    expect(first.x).toBeCloseTo(LENS_MARGIN);
    expect(row - (last.x + last.width)).toBeCloseTo(LENS_MARGIN);
    // And vertically: centred in the 60pt inside the border.
    expect((BAR_HEIGHT - BAR_BORDER * 2 - LENS_HEIGHT) / 2).toBe(LENS_MARGIN);
  });

  it("has no frame before layout or for a route without a tab", () => {
    expect(lensFrame(0, 4, 1)).toBeNull();
    expect(lensFrame(row, 4, -1)).toBeNull();
    expect(lensFrame(row, 4, 4)).toBeNull();
  });
});
