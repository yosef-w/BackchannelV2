// The applicant questionnaire's steps, by key. The list shrinks when the
// résumé fills some of them in, and that can happen late, while the user is
// already on a step: a position in the list would then point at a different
// question and skip some, so the current step is always a key.

/**
 * Where `key` is in `active`. If the step was just dropped, the next one
 * after it (in the full order) that is still there.
 */
export function stepIndex(
  all: readonly string[],
  active: readonly string[],
  key: string,
): number {
  for (let i = Math.max(all.indexOf(key), 0); i < all.length; i++) {
    const at = active.indexOf(all[i]);
    if (at !== -1) return at;
  }
  return active.length - 1;
}
