import { useEffect, useRef, useState } from "react";
import { DOOR_SWING_MS } from "./DoorMark";

/** Long enough for the door to open and be seen open. */
export const ARRIVAL_MS = DOOR_SWING_MS + 160;

export type ShownState = "empty" | "content" | "other";

/**
 * True for a moment when a screen goes from showing its empty state to
 * showing content: the sealed door opens before the content replaces it.
 * Loading states in between ("other") don't break the chain, so pull-to-
 * refresh on an empty list still gets the opening when something arrives.
 */
export function useDoorArrival(shown: ShownState): boolean {
  const last = useRef<ShownState>(shown);
  const [arriving, setArriving] = useState(false);
  useEffect(() => {
    if (shown === "other") return;
    const from = last.current;
    last.current = shown;
    if (from !== "empty" || shown !== "content") return;
    setArriving(true);
    const id = setTimeout(() => setArriving(false), ARRIVAL_MS);
    return () => clearTimeout(id);
  }, [shown]);
  return arriving;
}
