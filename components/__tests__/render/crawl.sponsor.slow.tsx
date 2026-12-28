/**
 * Presses every button the sponsor side can reach in two taps, on every tab.
 * Nothing may throw, log an error, or put something odd on screen.
 * Go deeper with CRAWL_DEPTH=3 CRAWL_MAX=300 (slow, and heavy on memory).
 */
// Takes minutes, so the normal run leaves it out. To run it:
//   npx jest --runInBand --testMatch="**/render/crawl.*.slow.tsx"
import { crawl } from "./crawler";
import { openApp, type Tab } from "./harness";

afterEach(() => jest.useRealTimers());
const depth = Number(process.env.CRAWL_DEPTH ?? 2);
const max = Number(process.env.CRAWL_MAX ?? 60);

describe.each(["home", "messages", "jobs", "profile"] as Tab[])("%s tab", (tab) => {
  it.each(["typical", "sparse", "messy", "scraped", "empty", "failed"] as const)(
    "survives every tap with %s data",
    async (dataset) => {
      const { walked, wrong } = await crawl(() => openApp(tab, dataset, "sponsor"), { depth, max });
      expect(wrong).toEqual([]);
      expect(walked).toBeGreaterThan(3);
    },
    900_000,
  );
});
