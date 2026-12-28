/**
 * Every tab, for both sides, against every shape of data the server can send:
 * nothing on screen may read like a bug.
 */
import { openApp, type Tab } from "./harness";
import { unexpected } from "./known";
import { DATASETS } from "./server";

afterEach(() => jest.useRealTimers());

const TABS: Record<"applicant" | "sponsor", Tab[]> = {
  applicant: ["home", "messages", "profile"],
  sponsor: ["home", "messages", "jobs", "profile"],
};

describe.each(["applicant", "sponsor"] as const)("%s", (role) => {
  describe.each(TABS[role])("%s tab", (tab) => {
    it.each(DATASETS)("reads cleanly with %s data", async (dataset) => {
      const app = await openApp(tab, dataset, role);
      expect(app.strings().filter((s) => s.from === "text").length).toBeGreaterThan(5);
      expect(unexpected(app.problems())).toEqual([]);
      expect([...new Set(app.errors)]).toEqual([]);
      expect(app.server.unknown).toEqual([]);
      app.close();
    });
  });
});
