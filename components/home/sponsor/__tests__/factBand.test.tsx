import React from "react";
import { render } from "@testing-library/react-native";
import { ConnectionStrip } from "../../shared/CardParts";
import { fadeStops, PHOTO_MIN } from "../ApplicantHeroCard";
import { BAND_LIST_MAX, factBandLayout, fitsColumns } from "../factBandLayout";
import { FactBand } from "../FactBand";
import { DetailsSection } from "../ProfileSections";
import type { StatCell } from "../model";

// lucide's ESM deep imports aren't transformed by jest — stub every icon,
// as the other smoke tests do.
jest.mock("@/components/ui/icons", () => {
  const stub = () => null;
  return new Proxy({}, { get: () => stub });
});
jest.mock("expo-haptics", () => ({
  impactAsync: jest.fn(() => Promise.resolve()),
  ImpactFeedbackStyle: { Light: "light", Medium: "medium" },
}));

const FOUR: StatCell[] = [
  { label: "Experience", value: "6 years" },
  { label: "Comp", value: "$140–160K" },
  { label: "Work style", value: "Hybrid" },
  { label: "Seeking", value: "Actively looking" },
];

describe("factBandLayout", () => {
  it("iPhone 17 width: three columns, the fourth goes to the record", () => {
    const l = factBandLayout(FOUR, 370, 1, false);
    expect(l.mode).toBe("columns");
    expect(l.shown.map((c) => c.label)).toEqual(["Experience", "Comp", "Work style"]);
    expect(l.overflow.map((c) => c.label)).toEqual(["Seeking"]);
  });

  it("a narrow phone steps down to two columns, never clips a label", () => {
    const l = factBandLayout(FOUR, 300, 1, false);
    expect(l.mode).toBe("columns");
    expect(l.shown).toHaveLength(2);
    expect(l.overflow).toHaveLength(2);
    // Nothing is lost: shown + overflow is every fact, in order.
    expect([...l.shown, ...l.overflow]).toEqual(FOUR);
  });

  it("larger text steps down before anything collides", () => {
    expect(fitsColumns(FOUR, 3, 370, 1)).toBe(true);
    expect(fitsColumns(FOUR, 3, 370, 1.35)).toBe(false);
    const l = factBandLayout(FOUR, 370, 1.35, false);
    expect(l.shown.length).toBeLessThan(3);
  });

  it("accessibility sizes get a short stacked list", () => {
    const l = factBandLayout(FOUR, 370, 2, true);
    expect(l.mode).toBe("list");
    expect(l.shown).toHaveLength(BAND_LIST_MAX);
    expect([...l.shown, ...l.overflow]).toEqual(FOUR);
  });

  it("a value with one long unbreakable word doesn't get a column too narrow for it", () => {
    const cells: StatCell[] = [
      { label: "Comp", value: "CHF 140–160K" },
      { label: "Work style", value: "Remote-first/hybrid" },
      { label: "Experience", value: "12 years" },
    ];
    const l = factBandLayout(cells, 370, 1, false);
    expect(l.shown.length).toBeLessThan(3);
  });

  it("no facts → no band; blank facts are ignored; a lone fact still shows", () => {
    expect(factBandLayout([], 370, 1, false).shown).toEqual([]);
    expect(factBandLayout([{ label: "Comp", value: "  " }], 370, 1, false).shown).toEqual([]);
    const one = factBandLayout([FOUR[0]], 200, 1, false);
    expect(one.shown).toEqual([FOUR[0]]);
    expect(one.overflow).toEqual([]);
  });
});

describe("fadeStops", () => {
  it("before layout: a safe default, clear in the top 40%", () => {
    const s = fadeStops(0, null);
    expect(s[0]).toEqual({ offset: 0.42, opacity: 0 });
    expect(s[s.length - 1].offset).toBe(1);
  });

  it("starts well above the name and darkens to the bottom edge", () => {
    const s = fadeStops(300, 220);
    expect(s[0].offset).toBeCloseTo(124 / 300);
    expect(s[0].opacity).toBe(0);
    expect(s[2].offset).toBeCloseTo(234 / 300);
    expect(s[3]).toEqual({ offset: 1, opacity: 0.74 });
  });

  it("stays strictly increasing when large text fills the photo", () => {
    const s = fadeStops(PHOTO_MIN, 4);
    for (let i = 1; i < s.length; i++) expect(s[i].offset).toBeGreaterThan(s[i - 1].offset);
    expect(s.every((x) => x.offset >= 0 && x.offset <= 1)).toBe(true);
  });
});

describe("FactBand", () => {
  it("columns: caps labels over values", () => {
    const r = render(<FactBand cells={FOUR.slice(0, 3)} mode="columns" />);
    expect(r.getByText("EXPERIENCE")).toBeTruthy();
    expect(r.getByText("$140–160K")).toBeTruthy();
    expect(r.queryByText("SEEKING")).toBeNull();
  });

  it("renders nothing without facts", () => {
    expect(render(<FactBand cells={[]} mode="columns" />).toJSON()).toBeNull();
  });
});

describe("DetailsSection", () => {
  it("lists the facts the band couldn't fit, each read as one line", () => {
    const r = render(<DetailsSection cells={[FOUR[3]]} />);
    expect(r.getByText("MORE DETAILS")).toBeTruthy();
    expect(r.getByLabelText("Seeking: Actively looking")).toBeTruthy();
  });

  it("renders nothing when everything fit on the card", () => {
    expect(render(<DetailsSection cells={[]} />).toJSON()).toBeNull();
  });
});

describe("ConnectionStrip mark", () => {
  it("says the verdict ahead of the title, and reads it in order", () => {
    const r = render(
      <ConnectionStrip
        lead={null}
        eyebrow="For your role"
        title="Fits 4 of 5"
        detail="Asked 2d ago"
        mark={{ text: "Strong match", tone: "go" }}
      />,
    );
    expect(r.getByText("Strong match · Fits 4 of 5")).toBeTruthy();
    expect(r.getByLabelText("For your role. Strong match. Fits 4 of 5. Asked 2d ago")).toBeTruthy();
  });
});
