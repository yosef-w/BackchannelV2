import {
  checkListingCompany,
  companiesMatch,
  listedAtCompany,
  normalizeCompany,
} from "../listingCompany";

const bob = { ownCompany: "Duolingo", workEmail: "bob@duolingo.com" };

describe("listingCompany", () => {
  it("normalizes names", () => {
    expect(normalizeCompany("Duolingo, Inc.")).toBe("duolingo");
    expect(normalizeCompany("JPMorgan Chase & Co.")).toBe("jpmorgan chase and");
    expect(normalizeCompany("  ")).toBe("");
  });

  it("matches the same company across suffixes and extra words", () => {
    expect(companiesMatch("Duolingo", "Duolingo, Inc.")).toBe(true);
    expect(companiesMatch("Stripe", "Stripe Payments")).toBe(true);
    expect(companiesMatch("JPMorgan Chase", "JPMorgan Chase & Co.")).toBe(true);
    expect(companiesMatch("Stripe", "Stripes")).toBe(false);
    expect(companiesMatch("Duolingo", "Coursera")).toBe(false);
  });

  it("keeps roles at the sponsor's company and drops lookalikes", () => {
    for (const org of ["Meta", "META, Inc.", "Meta Platforms, Inc.", "Meta-Platforms"]) {
      expect(listedAtCompany(org, "Meta")).toBe(true);
    }
    for (const org of ["Metabase", "Metaphase Labs", "Cometa"]) {
      expect(listedAtCompany(org, "Meta")).toBe(false);
    }
    expect(listedAtCompany("The Walt Disney Company", "Disney")).toBe(true);
    expect(listedAtCompany("AT&T Inc.", "AT&T")).toBe(true);
    expect(listedAtCompany("Yahoo", "Yahoo!")).toBe(true);
    // Nothing to compare: keep.
    expect(listedAtCompany("Meta", "")).toBe(true);
    expect(listedAtCompany(null, "Meta")).toBe(true);
  });

  it("refuses a posting that names another company", () => {
    expect(
      checkListingCompany({
        ...bob,
        url: "https://www.linkedin.com/jobs/view/123",
        scrapedCompany: "Coursera",
        scrapedCompanySource: "posting",
      }),
    ).toEqual({ status: "other-company", detectedCompany: "Coursera" });
  });

  it("refuses a hiring-site link for another company", () => {
    expect(
      checkListingCompany({ ...bob, url: "https://boards.greenhouse.io/coursera/jobs/1" }),
    ).toEqual({ status: "other-company", detectedCompany: null });
    expect(
      checkListingCompany({ ...bob, url: "https://coursera.wd5.myworkdayjobs.com/en-US/x/job/1" }),
    ).toEqual({ status: "other-company", detectedCompany: null });
    expect(
      checkListingCompany({ ...bob, url: "careers.coursera.org/jobs/1" }).status,
    ).toBe("other-company");
  });

  it("allows the sponsor's own company by link, email domain or posting", () => {
    expect(checkListingCompany({ ...bob, url: "https://boards.greenhouse.io/duolingo/jobs/1" }).status).toBe("ok");
    expect(checkListingCompany({ ...bob, url: "https://careers.duolingo.com/jobs/1" }).status).toBe("ok");
    expect(checkListingCompany({ ...bob, url: "https://jobs.lever.co/duolingo/abc" }).status).toBe("ok");
    expect(
      checkListingCompany({
        ownCompany: "JPMorgan Chase",
        workEmail: "a@jpmchase.com",
        url: "https://careers.jpmorgan.com/us/en/jobs/1",
      }).status,
    ).toBe("ok");
    // The posting says Duolingo even though the link is a general board.
    expect(
      checkListingCompany({
        ...bob,
        url: "https://www.linkedin.com/jobs/view/123",
        scrapedCompany: "Duolingo, Inc.",
        scrapedCompanySource: "posting",
      }).status,
    ).toBe("ok");
  });

  it("lets the link win when the page names the job board", () => {
    expect(
      checkListingCompany({
        ...bob,
        url: "https://boards.greenhouse.io/duolingo/jobs/1",
        scrapedCompany: "Greenhouse",
        scrapedCompanySource: "site",
      }).status,
    ).toBe("ok");
  });

  it("never refuses on the page's display name alone", () => {
    expect(
      checkListingCompany({
        ...bob,
        url: "https://www.linkedin.com/jobs/view/123",
        scrapedCompany: "LinkedIn",
        scrapedCompanySource: "site",
      }).status,
    ).toBe("ok");
  });

  it("needs a company on file before anything can be posted", () => {
    expect(checkListingCompany({ ownCompany: " ", url: "https://x.com" }).status).toBe("no-company");
  });
});
