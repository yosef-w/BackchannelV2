/**
 * One test for each bug the sweeps found, named by its id in the report.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { act } from "@testing-library/react-native";
import React from "react";
import { mount, openApp, openRoute, type App } from "./harness";
import { problems } from "./scan";

afterEach(() => jest.useRealTimers());

const find = (a: App, re: RegExp) => {
  const b = a.buttons().find((x) => !x.disabled && re.test(x.name));
  if (!b) throw new Error(`no button like ${re}`);
  return b.name;
};
const text = (a: App) => a.strings().filter((s) => s.from === "text").map((s) => s.value);

it("R1: a sponsor without a last name isn't called 'None'", async () => {
  const a = await openApp("home", "messy", "applicant");
  const wrong = a.problems().filter((p) => p.startsWith("None"));
  a.close();
  expect(wrong).toEqual([]);
});

it("R1: the statements a sponsor signs read right for someone with no name", async () => {
  const a = await openApp("messages", "sparse", "sponsor");
  await a.press(find(a, /You matched\. Say hello$/));
  await a.press(find(a, /^Say hi/));
  await a.press(find(a, /^Refer /));
  const seen: string[] = [];
  for (const next of ["Next", "Next", "Let's go", "This is who I'm referring", "I stand behind this", "I stand behind this", "I stand behind this"]) {
    await a.press(next);
    await a.settle(5000);
    seen.push(...text(a));
  }
  a.close();
  expect(seen.some((t) => /stand behind/.test(t))).toBe(true);
  expect(seen.filter((t) => /them would|them's/.test(t))).toEqual([]);
});

it("R2: the photo step says 'an applicant'", async () => {
  const a = await openApp("profile", "sparse", "sponsor");
  const wrong = text(a).filter((t) => /\ba applicant/.test(t));
  a.close();
  expect(wrong).toEqual([]);
});

it("R3: the industry question can't be passed without an answer", async () => {
  const a = await openRoute(require("@/app/onboarding").default, { mode: "applicant" }, { who: "sso" });
  await a.type("First name", "Jordan");
  await a.type("Last name", "Lee");
  await a.press("Skip for now");
  const shown = text(a).includes("What industry are you targeting?");
  const on = a.buttons().find((b) => b.name === "Continue" && !b.disabled);
  a.close();
  expect({ shown, on }).toEqual({ shown: true, on: undefined });
});

it.each(["applicant", "sponsor"] as const)("R4: a listing stored as raw HTML reads as plain text (%s)", async (role) => {
  const a = await openApp("home", "scraped", role);
  const wrong = a.problems().filter((p) => p.startsWith("HTML"));
  a.close();
  expect(wrong).toEqual([]);
});

it("R5: the place on the reading screen isn't escaped", async () => {
  const a = await openApp("jobs", "typical", "sponsor");
  await a.press("New role");
  await a.type("https://jobs.company.com/role", "https://careers.duolingo.com/jobs/7");
  await a.press("Continue");
  const page = a.ui.UNSAFE_root.findAll((n: any) => typeof n.type === "string" && n.props.onMessage)[0];
  const data = JSON.stringify({ type: "JOB_CONTENT_SCRAPED", data: { url: "https://careers.duolingo.com/jobs/7", structured: { title: "Designer", company: "Duolingo", location: "Pittsburgh &amp; Remote" }, rawText: "" } });
  await act(async () => { page.props.onMessage({ nativeEvent: { data } }); });
  const wrong = a.problems();
  a.close();
  expect(wrong).toEqual([]);
});

it("R6: copying who the referral is for doesn't say 'Referred for copied.'", async () => {
  const a = await openApp("messages", "typical", "sponsor");
  await a.press("Reply, Maya Ramirez");
  await a.press("Referral details");
  await a.press("Copy Referred for");
  const said = a.log.join();
  a.close();
  expect(said).not.toContain("Referred for copied");
});

it("R7: Up next names someone with no title without a trailing comma", async () => {
  const a = await openApp("messages", "sparse", "sponsor");
  const wrong = problems(a.strings().filter((s) => s.from === "accessibilityLabel"));
  a.close();
  expect(wrong).toEqual([]);
});

it("R8: a role with no city starts its line with a capital", async () => {
  const a = await openApp("jobs", "sparse", "sponsor");
  const wrong = text(a).filter((t) => /^posted /.test(t));
  a.close();
  expect(wrong).toEqual([]);
});

it("R1: a nameless applicant's card isn't read out as nothing", async () => {
  const a = await openApp("home", "sparse", "sponsor");
  const wrong = a.problems().filter((p) => p.startsWith("empty"));
  a.close();
  expect(wrong).toEqual([]);
});

it("R1: a stored notification doesn't call anyone 'None'", async () => {
  const a = await openApp("home", "messy", "sponsor");
  await a.press(find(a, /^Notifications/));
  const seen = text(a).filter((t) => /updated their status/.test(t));
  a.close();
  expect(seen.length ? seen.filter((t) => /None/.test(t)) : ["nothing shown"]).toEqual([]);
});

it("R4: a waitlisted role's title is plain text", async () => {
  const a = await openApp("messages", "scraped", "applicant");
  const wrong = a.problems().filter((p) => p.startsWith("HTML"));
  a.close();
  expect(wrong).toEqual([]);
});

it("R4: the role switcher's titles are plain text", async () => {
  const a = await openApp("home", "scraped", "sponsor");
  await a.press(find(a, /^Asked for your referral on/));
  const wrong = a.problems().filter((p) => p.startsWith("HTML"));
  a.close();
  expect(wrong).toEqual([]);
});

it("R4: a stored notification's job title is plain text", async () => {
  const a = await openApp("home", "scraped", "sponsor");
  await a.press(find(a, /^Notifications/));
  const wrong = a.problems().filter((p) => p.startsWith("HTML"));
  a.close();
  expect(wrong).toEqual([]);
});

it.each([
  ["sponsor", () => require("@/components/SponsorPublicProfileView").SponsorPublicProfileView],
  ["applicant", () => require("@/components/ApplicantPublicProfileView").ApplicantPublicProfileView],
] as const)("R1: a nameless %s's profile isn't headed by a dash", async (whose, view) => {
  const View = view();
  const a = await mount(<View userData={{ userId: "u-other" }} onClose={() => {}} />, "sparse", whose === "sponsor" ? "applicant" : "sponsor");
  const all = text(a);
  a.close();
  expect(all[all.indexOf("?") + 1]).not.toBe("—");
});
