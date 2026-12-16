import { factLabel } from "../factLabel";

describe("factLabel", () => {
  it("maps raw feed employment types", () => {
    expect(factLabel("FULLTIME")).toBe("Full-time");
    expect(factLabel("full_time")).toBe("Full-time");
    expect(factLabel("CONTRACTOR")).toBe("Contract");
    expect(factLabel("Part-time")).toBe("Part-time");
  });
  it("sentence-cases shouting and snake_case, leaves human casing alone", () => {
    expect(factLabel("MID_LEVEL")).toBe("Mid level");
    expect(factLabel("SENIOR")).toBe("Senior");
    expect(factLabel("Senior IC")).toBe("Senior IC");
    expect(factLabel("  Entry level ")).toBe("Entry level");
  });
});
