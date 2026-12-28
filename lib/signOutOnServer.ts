import { flushPendingStops } from "@/components/jobs/pendingStops";
import { logout } from "@/lib/api";
import { useAuthStore } from "@/stores/useAuthStore";

/** Longest signing out waits on the server. */
const SIGN_OUT_WAIT_MS = 4_000;

/**
 * Tells the server this phone is signing out: it retires the refresh token
 * and stops push notifications to this device, in the one call. Best effort
 * and capped, so a dead connection can't hold the person in the app.
 */
export async function signOutOnServer(): Promise<void> {
  // A role stopped seconds ago is still waiting out its Undo, and can't be
  // sent once the tokens are gone.
  await capped(flushPendingStops());
  // Read after that: a stop may have refreshed them.
  const { refreshToken, deviceToken } = useAuthStore.getState();
  await capped(logout({ refreshToken, deviceToken }));
}

/** Waits for `work`, but not for long, and not to hear that it failed. */
async function capped(work: Promise<unknown>): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      work,
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, SIGN_OUT_WAIT_MS);
      }),
    ]);
  } catch {
    // Signing out on the phone goes ahead regardless.
  } finally {
    clearTimeout(timer);
  }
}
