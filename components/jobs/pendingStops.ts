// Roles the sponsor just stopped, still inside their Undo window: the server
// hasn't been told yet, so its list still includes them. Shared, because Home
// reads that same list and must not bring one back.

import { AppState } from "react-native";
import { useToastStore } from "@/stores/useToastStore";

interface PendingStop {
  timer: ReturnType<typeof setTimeout>;
  atsJobId: string;
  /** Put the role back as it was. */
  restore: () => void;
  /** Tell the server. Settles when it has answered. */
  commit: () => Promise<void> | void;
  /** The Undo toast, so it can leave with the stop it undoes. */
  toastSeq?: number;
}

export const pendingStops = new Map<string, PendingStop>();

let listening = false;

/** Hold a stop for `ms`, then send it. Leaving the app sends it at once:
 * timers don't run in the background, so if iOS then ends the app the stop
 * would be lost after we said "Stopped". */
export function holdStop(
  id: string,
  stop: Omit<PendingStop, "timer" | "toastSeq">,
  ms: number,
): void {
  if (!listening) {
    listening = true;
    AppState.addEventListener("change", (state) => {
      if (state === "background") flushPendingStops();
    });
  }
  const existing = pendingStops.get(id);
  if (existing) clearTimeout(existing.timer);
  pendingStops.set(id, {
    ...stop,
    timer: setTimeout(() => {
      pendingStops.delete(id);
      stop.commit();
    }, ms),
  });
}

/** Send every held stop now; resolves once the server has answered them. */
export async function flushPendingStops(): Promise<void> {
  const sent: (Promise<void> | void)[] = [];
  for (const [id, stop] of [...pendingStops]) {
    clearTimeout(stop.timer);
    pendingStops.delete(id);
    const toast = useToastStore.getState();
    if (stop.toastSeq !== undefined && toast.seq === stop.toastSeq) toast.hideToast();
    sent.push(stop.commit());
  }
  await Promise.allSettled(sent);
}
