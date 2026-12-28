import {
  currentExperience,
  filledEntries,
  isBlankEntry,
  keepBlankDrafts,
  normalizeCertification,
  normalizeEducation,
  normalizeExperience,
  normalizeLanguage,
} from "../profileEntries";

const blankJob = {
  id: "2",
  jobTitle: "",
  company: " ",
  startDate: "",
  endDate: "",
  current: true,
  description: "",
};

describe("rows written by the résumé reader", () => {
  it("reads title and the combined dates", () => {
    expect(
      normalizeExperience({ title: "Nurse", company: "Mercy", dates: "Jan 2022 – Present", description: "" }),
    ).toMatchObject({ jobTitle: "Nurse", company: "Mercy", startDate: "Jan 2022", endDate: "", current: true });
    expect(normalizeExperience({ title: "Aide", company: "Mercy", dates: "2019 - 2022" })).toMatchObject({
      startDate: "2019",
      endDate: "2022",
      current: false,
    });
  });
  it("splits every way a range is written, and one an older app saved as the start date", () => {
    const read = (v: object) => {
      const { startDate, endDate, current } = normalizeExperience({ jobTitle: "Aide", company: "Mercy", ...v });
      return [startDate, endDate, current];
    };
    expect(read({ dates: "Jan 2020-Present" })).toEqual(["Jan 2020", "", true]);
    expect(read({ dates: "06/2019-08/2021" })).toEqual(["06/2019", "08/2021", false]);
    expect(read({ dates: "2019-01 - 2022-03" })).toEqual(["2019-01", "2022-03", false]);
    expect(read({ dates: "2019-01" })).toEqual(["2019-01", "", false]);
    expect(read({ startDate: "June 2019 to Present", endDate: "" })).toEqual(["June 2019", "", true]);
    expect(read({ startDate: "2019", endDate: "Present" })).toEqual(["2019", "", true]);
  });
  it("reads school and the last year of a range", () => {
    expect(normalizeEducation({ degree: "BS", school: "UT", year: "2016 - 2020" })).toMatchObject({
      university: "UT",
      graduationYear: "2020",
    });
  });
  it("reads plain-string certifications and languages", () => {
    expect(normalizeCertification("AWS Architect").name).toBe("AWS Architect");
    expect(normalizeLanguage("Spanish (Fluent)")).toEqual({ language: "Spanish", proficiency: "Fluent" });
    expect(normalizeLanguage("Spanish - Fluent")).toEqual({ language: "Spanish", proficiency: "Fluent" });
    expect(normalizeLanguage("Serbo-Croatian")).toEqual({ language: "Serbo-Croatian", proficiency: "" });
  });
  it("leaves rows edited in the app alone", () => {
    const edited = { ...blankJob, jobTitle: "PM", company: "Acme", startDate: "2020", current: false, endDate: "2021" };
    expect(normalizeExperience(edited)).toEqual(edited);
  });
});

describe("blank rows", () => {
  it("counts a row as blank whatever its id or switch says", () => {
    expect(isBlankEntry(blankJob)).toBe(true);
    expect(filledEntries([blankJob, { ...blankJob, company: "Acme" }])).toHaveLength(1);
  });
  it("keeps an empty new row on screen until the saved rows really change", () => {
    const job = { ...blankJob, id: "1", jobTitle: "PM" };
    const local = [job, blankJob];
    expect(keepBlankDrafts(local, [{ ...job }])).toBe(local);
    const other = [{ ...job, jobTitle: "Designer" }];
    expect(keepBlankDrafts(local, other)).toBe(other);
  });
});

it("prefers the job marked current over the first one listed", () => {
  expect(currentExperience([{ current: false, c: "Old" }, { current: true, c: "New" }])).toMatchObject({ c: "New" });
});

it.each([
  ["Jan 2022 – Present", "Jan 2022", "", true],
  ["2019 - 2022", "2019", "2022", false],
  ["2019-2022", "2019", "2022", false],
  ["2019-Present", "2019", "", true],
  ["2019-01 - 2022-03", "2019-01", "2022-03", false],
  ["June 2018 to May 2020", "June 2018", "May 2020", false],
  ["2021", "2021", "", false],
])("reads résumé dates %s", (dates, startDate, endDate, current) => {
  expect(normalizeExperience({ title: "Engineer", dates })).toMatchObject({
    startDate,
    endDate,
    current,
  });
});
