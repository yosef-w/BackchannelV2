/**
 * Things the sweeps find that aren't fixed yet, skipped so they stay useful for
 * everything else. Give each an `it.failing` test in regressions.test.tsx; when
 * you fix one, delete its line here. Nothing is open right now.
 */
const KNOWN: RegExp[] = [];

export const unexpected = (problems: string[]): string[] =>
  problems.filter((p) => !KNOWN.some((k) => k.test(p)));
