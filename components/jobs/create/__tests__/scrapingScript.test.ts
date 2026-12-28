/** The script that reads a posting's JSON-LD, run against a stand-in page. */
jest.mock("react-native-webview", () => ({ WebView: () => null }));
jest.mock("@/components/ui/icons", () => new Proxy({}, { get: () => () => null }));
import { JOB_SCRAPING_SCRIPT } from "../CreateJobFetchingScreen";

function scrape(ld: unknown) {
  const doc = {
    querySelectorAll: () => [{ textContent: JSON.stringify(ld) }],
    querySelector: () => null,
    body: { innerText: "page text" },
  };
  const postMessage = jest.fn();
  const win = { ReactNativeWebView: { postMessage }, location: { href: "https://a.co/1" } };
  // eslint-disable-next-line no-new-func
  new Function("document", "window", JOB_SCRAPING_SCRIPT)(doc, win);
  return JSON.parse(postMessage.mock.calls[0][0]).data.structured;
}
const posting = {
  "@type": "JobPosting",
  title: "PM",
  hiringOrganization: { "@type": "Organization", name: "Acme" },
  jobLocation: { address: { addressLocality: "Austin", addressRegion: "TX", addressCountry: "US" } },
};

it("reads a plain posting", () => {
  expect(scrape(posting)).toMatchObject({ title: "PM", company: "Acme", location: "Austin, TX, US" });
});

it("finds a posting inside an @graph, or with several types", () => {
  expect(scrape({ "@graph": [{ "@type": "WebPage" }, posting] })?.title).toBe("PM");
  expect(scrape([null, { ...posting, "@type": ["JobPosting", "Thing"] }])?.title).toBe("PM");
});

it("reads a country given as an object, and plain-text address and company", () => {
  expect(
    scrape({
      ...posting,
      jobLocation: [{ address: { addressLocality: "Paris", addressCountry: { "@type": "Country", name: "France" } } }],
    }).location,
  ).toBe("Paris, France");
  expect(
    scrape({ ...posting, hiringOrganization: "Acme", jobLocation: { address: "Austin, TX" } }),
  ).toMatchObject({ company: "Acme", location: "Austin, TX" });
});

it("doesn't call a currency pay", () => {
  expect(
    scrape({ ...posting, baseSalary: { currency: "USD", value: { "@type": "QuantitativeValue" } } }).salary,
  ).toBeNull();
});
