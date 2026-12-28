import {
  buildStructured,
  cleanListingText,
  decodeHtmlEntities,
  scrapedPay,
} from "../scrapedListing";

const fields = { title: "PM", location: "Austin, TX", salary: "", type: "", description: "" };

describe("scrapedPay", () => {
  it("turns an hourly rate into a year", () => {
    expect(
      scrapedPay({ salaryMin: "45", salaryMax: "60", salaryCurrency: "USD", salaryUnit: "HOUR" }),
    ).toBe("$93,600–$124,800");
  });
  it("keeps the currency and the exact figures", () => {
    expect(
      scrapedPay({ salaryMin: "60500", salaryMax: "80250", salaryCurrency: "EUR", salaryUnit: "YEAR" }),
    ).toBe("EUR 60,500–EUR 80,250");
  });
  it("reads a tiny number with no unit as hourly", () => {
    expect(scrapedPay({ salaryMin: "45" })).toBe("$93,600+");
  });
  it("falls back to the page's own text", () => {
    expect(scrapedPay({ salary: "Competitive" })).toBe("Competitive");
    expect(scrapedPay(null)).toBe("");
  });
});

describe("buildStructured", () => {
  it("sends the type under the name the server reads", () => {
    expect(buildStructured({ ...fields, type: "Internship" }, "Acme", null).employment_type).toBe("Internship");
  });
  it("sends pay as numbers with its currency", () => {
    expect(buildStructured({ ...fields, salary: "EUR 60,000–EUR 80,000" }, "Acme", null)).toMatchObject({
      salary_min: 60000,
      salary_max: 80000,
      salary_currency: "EUR",
    });
    expect(buildStructured({ ...fields, salary: "Up to $150k" }, "Acme", null)).toMatchObject({
      salary_min: null,
      salary_max: 150000,
      salary_currency: "USD",
    });
    expect(buildStructured({ ...fields, salary: "Competitive" }, "Acme", null)).not.toHaveProperty("salary_min");
  });
  it("marks a remote role remote, and says nothing when it can't tell", () => {
    expect(buildStructured({ ...fields, location: "Remote" }, "Acme", null)).toMatchObject({
      remote_option: true,
      work_arrangement: "Remote",
    });
    expect(buildStructured(fields, "Acme", { remote: "true" }).remote_option).toBe(true);
    const hybrid = buildStructured({ ...fields, location: "Austin (hybrid, 2 days remote)" }, "Acme", null);
    expect(hybrid.work_arrangement).toBe("Hybrid");
    expect(hybrid).not.toHaveProperty("remote_option");
    expect(buildStructured(fields, "Acme", null)).not.toHaveProperty("work_arrangement");
  });
});

describe("listing text", () => {
  it("decodes named and numeric entities, and leaves unknown ones", () => {
    expect(decodeHtmlEntities("You&rsquo;ll &#8211; R&amp;D &#x27;25 &bogus;")).toBe("You\u2019ll \u2013 R&D '25 &bogus;");
  });
  it("strips tags whether or not the board escaped them", () => {
    expect(cleanListingText("<p>You&rsquo;ll lead</p><p>R&amp;D</p>")).toBe("You\u2019ll lead\nR&D");
    expect(cleanListingText("&lt;p&gt;Hello&lt;/p&gt;")).toBe("Hello");
    expect(cleanListingText("<p>Teams &lt; 10 and &gt; 5</p>")).toBe("Teams < 10 and > 5");
  });
});
