import {
    formatPostedDate,
    formatSalary,
    parseEmploymentType,
    parseHighlights,
    parseLocations,
    parseSkills,
    transformJobApiResponse,
    workArrangementLabel,
    type JobApiResponse,
} from "../jobs";

// parseLocations / parseSkills / parseHighlights share one implementation:
// JSON first, then Python-style list strings like "['a', 'b']".
describe("JSON-ish array parsers", () => {
  it("parses double-quoted JSON arrays", () => {
    expect(parseLocations('["NYC", "Remote"]')).toEqual(["NYC", "Remote"]);
    expect(parseSkills('["React", "SQL"]')).toEqual(["React", "SQL"]);
    expect(parseHighlights('["Equity"]')).toEqual(["Equity"]);
  });

  it("parses Python-style single-quoted list strings", () => {
    expect(parseLocations("['San Francisco', 'Austin']")).toEqual([
      "San Francisco",
      "Austin",
    ]);
  });

  it("keeps lists whose items have an apostrophe", () => {
    expect(parseLocations('["Coeur d\'Alene, ID"]')).toEqual(["Coeur d'Alene, ID"]);
    expect(parseSkills('["Master\'s degree", "SQL"]')).toEqual(["Master's degree", "SQL"]);
    expect(parseHighlights(`["Children's care", '401k']`)).toEqual(["Children's care", "401k"]);
  });

  it("returns [] for malformed input or non-arrays", () => {
    expect(parseLocations("not json")).toEqual([]);
    expect(parseSkills('{"a": 1}')).toEqual([]);
    expect(parseHighlights("")).toEqual([]);
  });
});

describe("parseEmploymentType", () => {
  it("claims nothing when the posting gives no type", () => {
    expect(parseEmploymentType(null)).toBe("");
    expect(parseEmploymentType("")).toBe("");
    expect(parseEmploymentType("[]")).toBe("");
  });

  it("takes the first of a comma list", () => {
    expect(parseEmploymentType("FULL_TIME, CONTRACTOR")).toBe("Full-Time");
  });

  it("converts SNAKE_CASE array strings to Title-case", () => {
    expect(parseEmploymentType("['FULL_TIME']")).toBe("Full-Time");
    expect(parseEmploymentType('["PART_TIME"]')).toBe("Part-Time");
  });

  it("handles bare (non-array) values", () => {
    expect(parseEmploymentType("CONTRACT")).toBe("Contract");
    expect(parseEmploymentType("FULL_TIME")).toBe("Full-Time");
  });

  it("takes the first entry of a multi-value array", () => {
    expect(parseEmploymentType("['FULL_TIME', 'CONTRACT']")).toBe(
      "Full-Time",
    );
  });
});

describe("workArrangementLabel", () => {
  it("says what the posting says", () => {
    expect(workArrangementLabel("Hybrid", true, "Austin, TX")).toBe("Hybrid");
    expect(workArrangementLabel("Remote Solely", true, "")).toBe("Remote");
    expect(workArrangementLabel("On-site", false, "Austin, TX")).toBe("On-site");
  });

  it("only trusts the remote flag alone when no place is named", () => {
    expect(workArrangementLabel("", true, "")).toBe("Remote");
    expect(workArrangementLabel(null, true, "New York, NY")).toBe("");
    expect(workArrangementLabel(null, false, "New York, NY")).toBe("");
  });
});

describe("transformJobApiResponse", () => {
  it("leaves out a salary and place the posting doesn't give", () => {
    const job = transformJobApiResponse({
      ID: 1,
      LOCATIONS_DERIVED: "[]",
      AI_KEY_SKILLS: "[]",
      AI_JOB_HIGHLIGHTS: "[]",
      EMPLOYMENT_TYPE: null,
      REMOTE_DERIVED: true,
    } as unknown as JobApiResponse);
    expect(job).toMatchObject({ salary: "", location: "", type: "", workArrangement: "Remote" });
  });
});

describe("formatSalary", () => {
  it("formats a full range in thousands", () => {
    expect(formatSalary(90000, 120000, "USD")).toBe("$90k - $120k");
  });

  it("formats min-only as a floor and max-only as a ceiling", () => {
    expect(formatSalary(150000, null, "USD")).toBe("$150k+");
    expect(formatSalary(null, 80000, "USD")).toBe("Up to $80k");
  });

  it("keeps an hourly rate whole", () => {
    expect(formatSalary(45, 60, "USD")).toBe("$45 - $60");
  });

  it("falls back when neither bound is present", () => {
    expect(formatSalary(null, null, "USD")).toBe("Salary not specified");
  });

  it("uses the raw currency code for non-USD and empty for null currency", () => {
    expect(formatSalary(90000, 120000, "EUR")).toBe("EUR90k - EUR120k");
    expect(formatSalary(90000, 120000, null)).toBe("90k - 120k");
  });
});

describe("formatPostedDate", () => {
  const NOW = new Date("2026-07-07T12:00:00Z");

  beforeAll(() => {
    jest.useFakeTimers();
    jest.setSystemTime(NOW);
  });
  afterAll(() => {
    jest.useRealTimers();
  });

  const hoursAgo = (h: number) =>
    new Date(NOW.getTime() - h * 60 * 60 * 1000).toISOString();

  it("formats the recency ladder: just now -> hours -> days -> weeks", () => {
    expect(formatPostedDate(hoursAgo(0.5))).toBe("Just now");
    expect(formatPostedDate(hoursAgo(5))).toBe("5h ago");
    expect(formatPostedDate(hoursAgo(3 * 24))).toBe("3d ago");
    expect(formatPostedDate(hoursAgo(14 * 24))).toBe("2w ago");
  });

  it("falls back to a short date past 30 days", () => {
    expect(formatPostedDate("2026-01-15T12:00:00Z")).toMatch(/Jan 15/);
  });
});
