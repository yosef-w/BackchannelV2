import { getRelativeTime } from "../relativeTime";
import { calendarDaysAgo, formatServerDate, toMs } from "../serverTime";

describe("server times", () => {
  it("reads a zone-less time as UTC, whichever separator it uses", () => {
    const ms = Date.UTC(2026, 11, 29, 1, 30);
    expect(toMs("2026-12-29T01:30:00")).toBe(ms);
    expect(toMs("2026-12-29 01:30:00")).toBe(ms);
    expect(toMs("2026-12-29T01:30:00Z")).toBe(ms);
    expect(toMs("NaT")).toBe(0);
    expect(toMs(undefined)).toBe(0);
  });

  it("adds the year only when it isn't this one", () => {
    const now = new Date(2026, 11, 28);
    expect(formatServerDate("2026-06-15T12:00:00", now)).toBe("Jun 15");
    expect(formatServerDate("2025-06-15T12:00:00", now)).toBe("Jun 15, 2025");
    expect(formatServerDate(null, now)).toBe("");
  });

  it("counts calendar days, not 24-hour spans", () => {
    const morning = new Date(2026, 11, 28, 9).getTime();
    expect(calendarDaysAgo(new Date(2026, 11, 27, 23).getTime(), morning)).toBe(1);
    expect(calendarDaysAgo(new Date(2026, 11, 28, 0, 5).getTime(), morning)).toBe(0);
    expect(calendarDaysAgo(morning + 60_000, morning)).toBe(0);
  });

  it("moves to years after twelve months", () => {
    const ago = (days: number) =>
      getRelativeTime(new Date(Date.now() - days * 86_400_000).toISOString());
    expect(ago(364)).toBe("12mo ago");
    expect(ago(800)).toBe("2y ago");
  });
});

it("keeps a bare day on that day in any time zone", () => {
  const now = new Date(2026, 11, 28, 9);
  expect(formatServerDate("2026-12-28", now)).toBe("Dec 28");
  expect(calendarDaysAgo(toMs("2026-12-28"), now.getTime())).toBe(0);
});
