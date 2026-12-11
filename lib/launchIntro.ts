// Whether this launch's door animation (components/cinema/LaunchDoor.tsx)
// is still on screen.
//
// The welcome screen (components/SplashScreen.tsx) mounts underneath the
// animation on a cold start, so without this its own entrance — headline
// fade, "BackChannel." typewriter, button rise — would play out hidden
// behind the door and be finished by the time the door clears. It waits
// for `done` instead, so the welcome choreography starts the moment the
// welcome screen is actually visible.
//
// Starts `false` once per JS runtime (a cold start or an OTA reload) and
// only ever flips to `true`.

import { create } from "zustand";

/** Where the welcome screen's header logo sits, in window points. */
export interface WelcomeHeaderRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface LaunchIntroState {
  done: boolean;
  finish: () => void;
  /**
   * Set by the welcome screen while it's the screen this launch will stay
   * on (signed out, focused). When the film reaches its resting frame and
   * this is set, it hands off: white floods out of the doorway and the
   * logo glides into exactly this spot, so lifting the overlay reveals the
   * same pixels. Null (signed in, auth still loading): the film just lifts
   * and fades as usual.
   */
  welcomeHeader: WelcomeHeaderRect | null;
  setWelcomeHeader: (rect: WelcomeHeaderRect | null) => void;
}

export const useLaunchIntro = create<LaunchIntroState>((set) => ({
  done: false,
  finish: () => set({ done: true }),
  welcomeHeader: null,
  setWelcomeHeader: (welcomeHeader) => set({ welcomeHeader }),
}));

// ── Which cut plays ─────────────────────────────────────────────────────
// The full film is a first impression, not a toll: it plays on the very
// first launch and the first launch of each new app version. Every other
// cold start gets the short cut (~0.9s). A cold start from a notification
// tap or a link skips the film, since the person came for one screen.

export type LaunchMode = "full" | "short" | "skip";

/** App version the full film last played for. */
export const LAUNCH_SEEN_VERSION_KEY = "launchDoor.seenVersion";
/** Last notification response we've looked at, so a stale one never counts. */
export const LAUNCH_LAST_PUSH_KEY = "launchDoor.lastPushId";
/** The decision never holds the first frame longer than this. */
export const LAUNCH_DECIDE_TIMEOUT_MS = 350;

export interface LaunchSignals {
  /** App version running now. */
  version: string;
  /** Version the full film last played for (null: never). */
  seenVersion: string | null;
  /** Identifier of the OS's last notification response, if any. */
  pushId: string | null;
  /** Identifier of the response we had already seen on an earlier launch. */
  lastPushId: string | null;
  /** URL the app was cold-started with, if any. */
  initialUrl: string | null;
}

/** Dev-client and Expo Go launch URLs aren't deep links. */
const isRealDeepLink = (url: string | null) =>
  !!url && !/expo-development-client|^exps?:\/\//.test(url);

/**
 * Pure decision. The OS keeps returning the last notification response
 * across restarts until it's cleared (see app/(tabs)/_layout.tsx), so a
 * response only means "launched from a notification" when it's one we
 * haven't seen before.
 */
export function pickLaunchMode(s: LaunchSignals): LaunchMode {
  const freshPush = !!s.pushId && s.pushId !== s.lastPushId;
  if (freshPush || isRealDeepLink(s.initialUrl)) return "skip";
  return s.seenVersion === s.version ? "short" : "full";
}
