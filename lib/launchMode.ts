// Reads what pickLaunchMode (lib/launchIntro.ts) needs on a cold start:
// the app version, the version the full film last played for, the OS's
// last notification response and the launch URL. Kept apart from
// launchIntro.ts so that store stays free of native modules.

import AsyncStorage from "@react-native-async-storage/async-storage";
import Constants from "expo-constants";
import * as Linking from "expo-linking";
import * as Notifications from "expo-notifications";
import {
  LAUNCH_DECIDE_TIMEOUT_MS,
  LAUNCH_LAST_PUSH_KEY,
  LAUNCH_SEEN_VERSION_KEY,
  pickLaunchMode,
  type LaunchMode,
} from "./launchIntro";

const quiet = <T,>(p: Promise<T>, fallback: T) => p.catch(() => fallback);

async function decide(): Promise<LaunchMode> {
  const version = Constants.expoConfig?.version ?? "unknown";
  const [seenVersion, lastPushId, response, initialUrl] = await Promise.all([
    quiet(AsyncStorage.getItem(LAUNCH_SEEN_VERSION_KEY), null),
    quiet(AsyncStorage.getItem(LAUNCH_LAST_PUSH_KEY), null),
    quiet(Notifications.getLastNotificationResponseAsync(), null),
    quiet(Linking.getInitialURL(), null),
  ]);
  const pushId = response?.notification.request.identifier ?? null;
  const mode = pickLaunchMode({ version, seenVersion, pushId, lastPushId, initialUrl });

  if (pushId && pushId !== lastPushId) {
    AsyncStorage.setItem(LAUNCH_LAST_PUSH_KEY, pushId).catch(() => {});
  }
  return mode;
}

/**
 * Called once the full film actually starts, not when it's chosen, so a
 * decision that lost the race to the timeout never marks it as seen.
 */
export function markFullFilmPlayed(): void {
  const version = Constants.expoConfig?.version ?? "unknown";
  AsyncStorage.setItem(LAUNCH_SEEN_VERSION_KEY, version).catch(() => {});
}

/**
 * Which cut of the launch film to play. Never waits longer than
 * LAUNCH_DECIDE_TIMEOUT_MS: if storage is slow, the short cut plays.
 */
export function resolveLaunchMode(): Promise<LaunchMode> {
  return Promise.race([
    decide().catch((): LaunchMode => "short"),
    new Promise<LaunchMode>((resolve) =>
      setTimeout(() => resolve("short"), LAUNCH_DECIDE_TIMEOUT_MS),
    ),
  ]);
}
