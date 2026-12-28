/**
 * The daily deck reminder is a bounded rolling window, not a forever-repeating
 * trigger (lapsed users must go quiet). The window rule is pure, so it's
 * pinned here.
 */
jest.mock("@react-native-async-storage/async-storage", () =>
  require("@react-native-async-storage/async-storage/jest/async-storage-mock"),
);
const mockScheduled = new Map<string, any>();
jest.mock("expo-notifications", () => ({
  SchedulableTriggerInputTypes: { DATE: "date", TIME_INTERVAL: "timeInterval" },
  scheduleNotificationAsync: jest.fn(async (n: any) => {
    mockScheduled.set(n.identifier, n);
  }),
  cancelScheduledNotificationAsync: jest.fn(async (id: string) => {
    mockScheduled.delete(id);
  }),
}));

import {
  DAILY_DECK_WINDOW_DAYS,
  cancelDailyDeckReminder,
  nextDeckReminderDates,
  scheduleDailyDeckReminder,
  scheduleUnfinishedDeckReminder,
  unfinishedNudgeFits,
} from "../localNotifications";
import { useJobsStore } from "@/stores/useJobsStore";

describe("nextDeckReminderDates", () => {
  it("starts today when 9:00 hasn't happened yet", () => {
    const now = new Date(2026, 8, 26, 7, 30); // 7:30am
    const [first] = nextDeckReminderDates(now);
    expect(first.getDate()).toBe(26);
    expect(first.getHours()).toBe(9);
    expect(first.getMinutes()).toBe(0);
  });

  it("starts tomorrow once 9:00 has passed", () => {
    const now = new Date(2026, 8, 26, 9, 1);
    expect(nextDeckReminderDates(now)[0].getDate()).toBe(27);
  });

  it("is exactly the window length, on consecutive days", () => {
    const dates = nextDeckReminderDates(new Date(2026, 8, 26, 12, 0));
    expect(dates).toHaveLength(DAILY_DECK_WINDOW_DAYS);
    dates.slice(1).forEach((d, i) => {
      const gapDays = Math.round((d.getTime() - dates[i].getTime()) / 86400000);
      expect(gapDays).toBe(1);
    });
  });

  it("is bounded: nothing is scheduled past the window", () => {
    const now = new Date(2026, 8, 26, 12, 0);
    const last = nextDeckReminderDates(now).at(-1)!;
    const daysOut = (last.getTime() - now.getTime()) / 86400000;
    expect(daysOut).toBeLessThan(DAILY_DECK_WINDOW_DAYS + 1);
  });

  it("crosses a month boundary correctly", () => {
    const dates = nextDeckReminderDates(new Date(2026, 8, 29, 12, 0)); // Sep 29
    expect(dates.map((d) => d.getDate())).toEqual([30, 1, 2, 3, 4, 5, 6]);
  });
});

describe("what gets armed", () => {
  beforeEach(() => {
    mockScheduled.clear();
    useJobsStore.getState().reset();
  });
  const sponsorsOne = () =>
    useJobsStore.getState().addSponsoredJob({ jobId: "1", atsJobId: "", title: "PM", company: "Acme" });

  it("skips today once today's deck has been opened", () => {
    const now = new Date(2026, 8, 26, 7, 30);
    expect(nextDeckReminderDates(now, 7, true)[0].getDate()).toBe(27);
  });

  it("promises a sponsor applicants only when they have a role", async () => {
    sponsorsOne();
    await scheduleDailyDeckReminder("sponsor");
    expect(mockScheduled.size).toBe(DAILY_DECK_WINDOW_DAYS);
    // Not loaded yet isn't none: what's armed stays.
    useJobsStore.getState().reset();
    await scheduleDailyDeckReminder("sponsor");
    expect(mockScheduled.size).toBe(DAILY_DECK_WINDOW_DAYS);
    useJobsStore.getState().setRolesLoaded();
    await scheduleDailyDeckReminder("sponsor");
    expect(mockScheduled.size).toBe(0);
  });

  it("a cancel right after a schedule wins", async () => {
    scheduleDailyDeckReminder("applicant");
    await cancelDailyDeckReminder();
    expect(mockScheduled.size).toBe(0);
  });

  it("nudges about today's cards only while it's still today, and not late", () => {
    expect(unfinishedNudgeFits(new Date(2026, 8, 26, 10, 0))).toBe(true);
    expect(unfinishedNudgeFits(new Date(2026, 8, 26, 14, 59))).toBe(true);
    expect(unfinishedNudgeFits(new Date(2026, 8, 26, 15, 0))).toBe(false);
    expect(unfinishedNudgeFits(new Date(2026, 8, 26, 21, 0))).toBe(false);
  });

  it("too late for a new nudge still clears the old one", async () => {
    mockScheduled.set("unfinished-deck-reminder", {});
    jest.useFakeTimers({ now: new Date(2026, 8, 26, 22, 0), doNotFake: ["nextTick", "setImmediate"] });
    try {
      await scheduleUnfinishedDeckReminder(3, "applicant");
    } finally {
      jest.useRealTimers();
    }
    expect(mockScheduled.size).toBe(0);
  });
});
