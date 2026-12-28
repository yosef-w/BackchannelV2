// Live handle availability for the link settings screen: normalize as they
// type, wait for a 400ms pause, then ask the server (aborting any older
// question). Format problems are caught on the device, but only said after
// the same pause, so "yosef-" isn't flagged on the way to "yosef-w".

import { useCallback, useEffect, useState } from "react";
import {
  HANDLE_MAX,
  checkHandle,
  handleFormatProblem,
  linkError,
  type LinkErrorCode,
} from "@/lib/sponsorLinks";

export const HANDLE_DEBOUNCE_MS = 400;

export type HandleCheck =
  /** The handle they already have. Nothing to save. */
  | { kind: "same" }
  /** Typing — the pause hasn't happened yet. */
  | { kind: "pending" }
  | { kind: "checking" }
  | { kind: "available" }
  | { kind: "invalid"; message: string }
  | { kind: "unavailable"; message: string; suggestion: string | null }
  /** The check itself failed (offline, throttled). */
  | { kind: "error" };

/**
 * What the field holds after a keystroke: lowercase, spaces / underscores /
 * dots become dashes, runs of dashes collapse, a leading dash goes, and
 * anything else that can't be in a handle is dropped. A trailing dash
 * stays (they may be mid-word); the format check flags it after the pause.
 */
export function cleanHandleInput(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[\s_.]+/g, "-")
    .replace(/[^a-z0-9-]/g, "")
    .replace(/-{2,}/g, "-")
    .replace(/^-+/, "")
    .slice(0, HANDLE_MAX);
}

export function unavailableMessage(code: LinkErrorCode | null): string {
  switch (code) {
    case "handle_reserved":
      return "That one's reserved.";
    case "handle_invalid":
      return "Letters, numbers and dashes only.";
    case "handle_taken":
    default:
      return "That one's taken.";
  }
}

export function useHandleCheck(
  draft: string,
  current: string,
): { check: HandleCheck; retry: () => void } {
  // The latest answer, tagged with what it answers. Anything older than the
  // current draft (or retry) reads as "pending" — derived, not set, so the
  // effect below only ever sets state from its timer and network callbacks.
  const [answer, setAnswer] = useState<{ draft: string; attempt: number; check: HandleCheck } | null>(
    null,
  );
  // Bumping this re-runs the check (the "Try again" after an error).
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  useEffect(() => {
    if (draft === current) return;
    const controller = new AbortController();
    const say = (check: HandleCheck) => {
      if (!controller.signal.aborted) setAnswer({ draft, attempt, check });
    };
    const timer = setTimeout(async () => {
      const problem = handleFormatProblem(draft);
      if (problem) {
        say({ kind: "invalid", message: problem });
        return;
      }
      say({ kind: "checking" });
      try {
        const res = await checkHandle(draft, controller.signal);
        say(
          res.available
            ? { kind: "available" }
            : {
                kind: "unavailable",
                message: unavailableMessage(res.code),
                suggestion: res.suggestion && res.suggestion !== draft ? res.suggestion : null,
              },
        );
      } catch (e) {
        const err = linkError(e);
        // A 400 with a code is a verdict, not a failure.
        if (err && err.status === 400 && err.code) {
          say({ kind: "unavailable", message: unavailableMessage(err.code), suggestion: null });
        } else {
          say({ kind: "error" });
        }
      }
    }, HANDLE_DEBOUNCE_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [draft, current, attempt]);

  let check: HandleCheck;
  if (draft === current) check = { kind: "same" };
  else if (answer && answer.draft === draft && answer.attempt === attempt) check = answer.check;
  else check = { kind: "pending" };
  return { check, retry };
}
