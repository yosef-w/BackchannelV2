import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Notifications from "expo-notifications";
import { useJobsStore } from "@/stores/useJobsStore";

/**
 * Retention reminders scheduled entirely on-device via expo-notifications'
 * LOCAL scheduling API — no backend push infrastructure required. The app
 * already manufactures a daily reason to open it (a fresh 10-card deck at
 * midnight local time — see HomeView's isSameDay cache check) but never
 * told anyone; these two reminders just say so.
 *
 * Both are best-effort: every call is wrapped so a scheduling failure (e.g.
 * permission revoked, OS quirk) never throws into a caller's flow.
 *
 * Unlike the server-driven types in NotificationsScreen (match/message/
 * referral/etc — Apple 4.5.4-compliant because each is independently
 * toggleable), these two used to be mandatory: every push-granted user got
 * them with no way to turn them off short of disabling ALL notifications
 * in iOS Settings. `getDeckRemindersEnabled`/`setDeckRemindersEnabled` below
 * make them an explicit opt-out, surfaced as one combined toggle in
 * Settings ("Daily Deck Reminders") since a user thinks of the morning
 * "it's ready" nudge and the afternoon "you haven't finished it" nudge as
 * one feature, not two independent ones. Local-only by design — this is a
 * device-scheduling preference, not profile data, so there's nothing here
 * worth syncing to the backend.
 */

// LEGACY id: earlier builds scheduled ONE repeating DAILY trigger under this
// id, which fired every morning forever, even for someone who'd stopped
// opening the app months ago. It's now only ever cancelled (migrating
// existing installs off it); see scheduleDailyDeckReminder.
const DAILY_DECK_NOTIF_ID = "daily-deck-ready";
const dailyDeckNotifId = (dayOffset: number) =>
  `${DAILY_DECK_NOTIF_ID}-${dayOffset}`;
/** How many mornings ahead the reminder is armed. Re-armed on every app
 * open, so an active user never notices the window; a user who stops
 * opening the app hears from us for one more week, then not at all. */
export const DAILY_DECK_WINDOW_DAYS = 7;
const UNFINISHED_DECK_NOTIF_ID = "unfinished-deck-reminder";
const DECK_REMINDERS_PREF_KEY = "@bc/deckRemindersEnabled";

// 9am local time — well after the midnight deck refresh, and a normal
// "check your phone" hour so it doesn't read as spammy.
const DAILY_DECK_HOUR = 9;
const DAILY_DECK_MINUTE = 0;

// How long to wait before nudging about an unfinished deck. Long enough that
// it reads as "still there if you want it" rather than nagging a few
// minutes after they got distracted.
const UNFINISHED_DECK_DELAY_SECONDS = 6 * 60 * 60; // 6 hours
/** No nudge from 9pm on. */
const QUIET_HOUR = 21;

// Every change here is a cancel followed by a schedule, and several can start
// at once (launch, a deck loading, sign-out): run them one at a time so an
// earlier one can't re-add what a later one cancelled.
let queue: Promise<void> = Promise.resolve();
function inOrder(work: () => Promise<void>): Promise<void> {
  queue = queue.then(work, work);
  return queue;
}

/**
 * Whether the user wants the daily/unfinished-deck reminders at all.
 * Defaults to true — matches the reminders' original always-on behavior,
 * so an existing user's notifications don't silently change; they now
 * have an explicit way to turn them off in Settings instead.
 */
export async function getDeckRemindersEnabled(): Promise<boolean> {
  try {
    const raw = await AsyncStorage.getItem(DECK_REMINDERS_PREF_KEY);
    return raw === null ? true : raw === "true";
  } catch {
    return true;
  }
}

/**
 * Persist the preference and, when turning reminders OFF, cancel whatever
 * is already scheduled immediately — so the toggle takes effect right
 * away rather than only applying to the next time something would have
 * been (re)scheduled.
 */
export async function setDeckRemindersEnabled(enabled: boolean): Promise<void> {
  try {
    await AsyncStorage.setItem(DECK_REMINDERS_PREF_KEY, String(enabled));
  } catch (err) {
    console.warn(
      "[localNotifications] Failed to persist deck-reminders preference:",
      err,
    );
  }
  if (!enabled) {
    await cancelDailyDeckReminder();
    await cancelUnfinishedDeckReminder();
  }
}

/**
 * The next `days` reminder fire times: 9:00 local on consecutive mornings,
 * starting today only if 9:00 hasn't passed yet. Pure, so the window rule is
 * unit-testable without touching the notification API.
 */
export function nextDeckReminderDates(
  now: Date,
  days: number = DAILY_DECK_WINDOW_DAYS,
  /** Today's deck has been seen, so today's reminder would be old news. */
  skipToday = false,
): Date[] {
  const dates: Date[] = [];
  const cursor = new Date(now);
  cursor.setHours(DAILY_DECK_HOUR, DAILY_DECK_MINUTE, 0, 0);
  if (skipToday || cursor.getTime() <= now.getTime()) cursor.setDate(cursor.getDate() + 1);
  for (let i = 0; i < days; i++) {
    dates.push(new Date(cursor));
    cursor.setDate(cursor.getDate() + 1);
  }
  return dates;
}

/**
 * Arm the "your deck is ready" reminder for the next DAILY_DECK_WINDOW_DAYS
 * mornings. Idempotent — call it every time push permission is confirmed
 * granted (every app open): each call cancels and re-arms the whole window,
 * which is what keeps the window rolling for an active user.
 *
 * Deliberately NOT a repeating DAILY trigger: that fires forever, including
 * for lapsed users who then learn to swipe the notification away and turn
 * every notification off (or delete the app). A bounded window trades that
 * for silence after a week of inactivity.
 *
 * A sponsor with no roles has no applicants waiting, so nothing is armed for
 * them. While their roles are still loading, whatever is armed stays.
 */
export function scheduleDailyDeckReminder(userType: "applicant" | "sponsor") {
  return inOrder(() => armDailyDeckReminder(userType));
}

async function armDailyDeckReminder(userType: "applicant" | "sponsor") {
  if (!(await getDeckRemindersEnabled())) return;
  const { rolesLoaded, sponsoredJobs, deckOpenedOn } = useJobsStore.getState();
  if (userType === "sponsor" && sponsoredJobs.length === 0) {
    if (rolesLoaded) await cancelDailyWindow();
    return;
  }
  const now = new Date();
  try {
    // Clear the legacy repeating trigger AND any previous window first —
    // scheduleNotificationAsync does not dedupe by id, and a stale legacy
    // trigger would keep firing alongside the new ones.
    await cancelDailyWindow();

    const content = {
      title:
        userType === "sponsor"
          ? "New applicants are ready"
          : "New roles are ready",
      body:
        userType === "sponsor"
          ? "New applicants matched to your roles are waiting."
          : "New roles are waiting for you today.",
      data: { type: "daily_deck_ready", role: userType },
    };
    const dates = nextDeckReminderDates(
      now,
      DAILY_DECK_WINDOW_DAYS,
      deckOpenedOn === now.toDateString(),
    );
    await Promise.all(
      dates.map((date, i) =>
        Notifications.scheduleNotificationAsync({
          identifier: dailyDeckNotifId(i),
          content,
          trigger: {
            type: Notifications.SchedulableTriggerInputTypes.DATE,
            date,
          },
        }),
      ),
    );
  } catch (err) {
    console.warn(
      "[localNotifications] Failed to schedule daily deck reminder:",
      err,
    );
  }
}

/** Cancel the daily deck reminder: the whole window plus the legacy
 * repeating trigger (e.g. on logout, or when the user turns it off). */
export function cancelDailyDeckReminder() {
  return inOrder(cancelDailyWindow);
}

async function cancelDailyWindow() {
  const ids = [
    DAILY_DECK_NOTIF_ID,
    ...Array.from({ length: DAILY_DECK_WINDOW_DAYS }, (_, i) =>
      dailyDeckNotifId(i),
    ),
  ];
  await Promise.all(
    ids.map((id) =>
      Notifications.cancelScheduledNotificationAsync(id).catch(() => {
        // No-op if it was never scheduled.
      }),
    ),
  );
}

/** Whether a nudge set now would land later today, before the evening is
 * over. Its words are about today's deck, which is gone by tomorrow. Pure. */
export function unfinishedNudgeFits(now: Date): boolean {
  const at = new Date(now.getTime() + UNFINISHED_DECK_DELAY_SECONDS * 1000);
  return at.toDateString() === now.toDateString() && at.getHours() < QUIET_HOUR;
}

/**
 * Schedule a one-time nudge for later today if the user leaves with an
 * unfinished deck. Call when the app backgrounds; call
 * cancelUnfinishedDeckReminder() when the deck is completed or a fresh one
 * loads, so a finished deck never gets a stale "you have cards left" nudge.
 */
export function scheduleUnfinishedDeckReminder(
  cardsRemaining: number,
  userType: "applicant" | "sponsor",
) {
  return inOrder(() => armUnfinishedDeckReminder(cardsRemaining, userType));
}

async function armUnfinishedDeckReminder(
  cardsRemaining: number,
  userType: "applicant" | "sponsor",
) {
  if (cardsRemaining <= 0) return;
  if (!(await getDeckRemindersEnabled())) return;
  try {
    await Notifications.cancelScheduledNotificationAsync(
      UNFINISHED_DECK_NOTIF_ID,
    ).catch(() => {});
    if (!unfinishedNudgeFits(new Date())) return;

    await Notifications.scheduleNotificationAsync({
      identifier: UNFINISHED_DECK_NOTIF_ID,
      content: {
        title: "Pick up where you left off",
        body:
          userType === "sponsor"
            ? `${cardsRemaining} applicant${cardsRemaining === 1 ? "" : "s"} left to review today.`
            : `${cardsRemaining} role${cardsRemaining === 1 ? "" : "s"} left to review today.`,
        data: { type: "unfinished_deck", role: userType },
      },
      trigger: {
        type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
        seconds: UNFINISHED_DECK_DELAY_SECONDS,
        repeats: false,
      },
    });
  } catch (err) {
    console.warn(
      "[localNotifications] Failed to schedule unfinished-deck reminder:",
      err,
    );
  }
}

/** Cancel the unfinished-deck nudge (deck finished, or a fresh one loaded). */
export function cancelUnfinishedDeckReminder() {
  return inOrder(async () => {
    try {
      await Notifications.cancelScheduledNotificationAsync(
        UNFINISHED_DECK_NOTIF_ID,
      );
    } catch {
      // No-op if it was never scheduled.
    }
  });
}
