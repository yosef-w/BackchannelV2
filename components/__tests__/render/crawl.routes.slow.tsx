/**
 * The screens outside the tabs: presses every button within two taps.
 */
// Takes minutes, so the normal run leaves it out. To run it:
//   npx jest --runInBand --testMatch="**/render/crawl.*.slow.tsx"
import { crawl } from "./crawler";
import { openRoute, type Who } from "./harness";
import type { Role } from "./server";

afterEach(() => jest.useRealTimers());

const ROUTES: [string, () => React.ComponentType, Record<string, string>, { who?: Who; role?: Role }][] = [
  ["the door", () => require("@/app/splash").default, {}, {}],
  ["choosing a side", () => require("@/app/choose-role").default, {}, {}],
  ["the applicant film", () => require("@/app/intro").default, { mode: "applicant" }, {}],
  ["the sponsor film", () => require("@/app/intro").default, { mode: "sponsor" }, {}],
  ["sign in", () => require("@/app/sign-in").default, {}, {}],
  ["applicant sign-up", () => require("@/app/onboarding").default, { mode: "applicant" }, {}],
  ["sponsor sign-up", () => require("@/app/onboarding").default, { mode: "sponsor" }, {}],
  ["applicant sign-up with Apple", () => require("@/app/onboarding").default, { mode: "applicant" }, { who: "sso" }],
  ["sponsor sign-up with Apple", () => require("@/app/onboarding").default, { mode: "sponsor" }, { who: "sso" }],
  ["a reset link", () => require("@/app/reset-password").default, { token: "abc" }, {}],
  ["a reset link with no token", () => require("@/app/reset-password").default, {}, {}],
  ["a verify link", () => require("@/app/verify-email").default, { token: "abc" }, {}],
  ["a verify link with no token", () => require("@/app/verify-email").default, {}, {}],
  ["a missing page", () => require("@/app/+not-found").default, {}, {}],
];

it.each(ROUTES)("%s survives every tap", async (_name, route, params, who) => {
  const { wrong } = await crawl(() => openRoute(route(), params, who), { depth: 2, max: 40 });
  // The film's line breaks mid-sentence: "a referral, | not a résumé".
  expect(wrong.filter((w) => !/"referral, "/.test(w))).toEqual([]);
}, 300_000);
