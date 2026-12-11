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

interface LaunchIntroState {
  done: boolean;
  finish: () => void;
}

export const useLaunchIntro = create<LaunchIntroState>((set) => ({
  done: false,
  finish: () => set({ done: true }),
}));
