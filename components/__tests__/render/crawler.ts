/**
 * Taps its way through the app: every button on the first screen, then every
 * new button each of those leads to, reopening the app for each route so one
 * tap can't hide the effects of another.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import type { App } from "./harness";
import { unexpected } from "./known";

export interface Crawl {
  /** How many routes were walked. */
  walked: number;
  /** Anything wrong, as "route: what". */
  wrong: string[];
}

/** Account keeps "not now" for the whole session, so it would change what the
 * later routes find. */
const SKIP = /^(Not now, show this later|I am a tester.*)$/;

export async function crawl(
  open: () => Promise<App>,
  { depth = 2, max = 60 }: { depth?: number; max?: number } = {},
): Promise<Crawl> {
  const wrong = new Set<string>();
  const told = new Set<string>();
  const screens = new Set<string>();
  const tapped = new Set<string>();
  const queue: string[][] = [[]];
  let walked = 0;

  while (queue.length && walked < max) {
    const path = queue.shift()!;
    const where = path.join(" > ") || "(start)";
    walked++;
    const app = await open();
    try {
      for (const name of path) await app.press(name);
      const found = [
        ...unexpected(app.problems()),
        ...app.errors.map((e) => `console.error ${e}`),
        ...app.server.unknown.map((u) => `asked for ${u}, which the server doesn't have`),
      ];
      for (const f of found) {
        if (!told.has(f)) wrong.add(`${where}: ${f}`);
        told.add(f);
      }
      const screen = app.strings().map((s) => s.value).join("|");
      if (path.length < depth && !screens.has(screen)) {
        screens.add(screen);
        for (const { name, disabled } of app.buttons()) {
          if (!name || disabled || tapped.has(name) || SKIP.test(name)) continue;
          tapped.add(name);
          queue.push([...path, name]);
        }
      }
    } catch (e) {
      wrong.add(`${where}: threw ${String(e).slice(0, 300)}`);
    } finally {
      app.close();
    }
  }
  return { walked, wrong: [...wrong] };
}
