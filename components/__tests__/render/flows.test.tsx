/**
 * The long flows tapping alone can't reach: they need typing, a page to read,
 * or a held button.
 */
/* eslint-disable @typescript-eslint/no-explicit-any */
import { act } from "@testing-library/react-native";
import { openApp, openRoute, type App } from "./harness";
import { unexpected } from "./known";

afterEach(() => jest.useRealTimers());

const enabled = (a: App, re: RegExp) => a.buttons().find((b) => !b.disabled && re.test(b.name))?.name;
const fields = (a: App) => a.ui.UNSAFE_root.findAll((n: any) => n.type === "TextInput");
const sent = (a: App, path: string) => a.server.calls.filter((c: any) => c.method !== "GET" && c.path === path);
const text = (a: App) => a.strings().filter((s) => s.from === "text").map((s) => s.value);
const clean = (a: App) => {
  expect(unexpected(a.problems())).toEqual([]);
  expect([...new Set(a.errors)]).toEqual([]);
};
const must = (name: string | undefined, a: App) => {
  if (!name) throw new Error(`nothing to press on: ${a.buttons().map((b) => b.name).join(" ; ")}`);
  return name;
};

/** Answers each question as it comes: fill what's empty, pick the first
 * choice, move on when the button allows it. */
async function answerEverything(a: App, done: () => boolean) {
  const picked = new Set<string>(["Back", "Close"]);
  for (let i = 0; i < 60 && !done(); i++) {
    clean(a);
    const on = enabled(a, /^(Save answer|Continue|Skip for now|Complete profile)$/i);
    if (on) {
      await a.press(on);
      continue;
    }
    const empty = fields(a).filter((f: any) => !f.props.value && !/^Search/.test(f.props.placeholder ?? ""));
    if (empty.length) {
      for (const f of empty) await act(async () => { f.props.onChangeText("Duolingo"); });
      await a.settle(600);
      continue;
    }
    const fresh = a.buttons().filter((b) => !b.disabled && !picked.has(b.name) && !/^(Edit|Remove)/.test(b.name));
    const choice = fresh.find((b) => /^[A-Z' ]{8,}$/.test(b.name)) ?? fresh[0]; // prompts are in capitals
    if (!choice) throw new Error(`stuck on: ${text(a).join(" | ")}`);
    if (choice.name !== "Answer a prompt") picked.add(choice.name);
    await a.press(choice.name);
  }
}

describe("sign-up questions, after signing in with Apple", () => {
  const Onboarding = () => {
    const Screen = require("@/app/onboarding").default;
    return <Screen />;
  };

  it("takes an applicant from the résumé step to the dashboard", async () => {
    const a = await openRoute(Onboarding, { mode: "applicant" }, { who: "sso" });
    await answerEverything(a, () => a.log.some((l) => l.startsWith("replace")));
    expect(a.log).toContain("replace /dashboard");
    expect(sent(a, "/api/profile/applicant/update/")[0].body).toMatchObject({
      positions: ["Duolingo"],
      current_role: "Duolingo",
      skills: [expect.any(String)],
      insights: [{ answer: "Duolingo" }, { answer: "Duolingo" }],
    });
    expect(sent(a, "/api/auth/complete-onboarding/").at(-1)!.body).toMatchObject({ first_name: "Duolingo", last_name: "Duolingo" });
    expect(sent(a, "/api/profile/update/")[0].body).toEqual({ location: "Duolingo" });
    a.close();
  });

  it("takes a sponsor to the roles open at their company", async () => {
    const a = await openRoute(Onboarding, { mode: "sponsor" }, { who: "sso" });
    await answerEverything(a, () => text(a).some((t) => /open roles? at Duolingo/.test(t)));
    clean(a);
    expect(sent(a, "/api/auth/complete-onboarding/")).toHaveLength(1);
    expect(sent(a, "/api/auth/complete-onboarding/")[0].body).toMatchObject({
      role: "Sponsor",
      first_name: "Duolingo", // Apple gave no name, so the first step asks
      last_name: "Duolingo",
      company: "Duolingo",
      duration: "< 1 year",
      open_to_referrals: true,
    });
    await a.press("Skip for now");
    await a.settle(5000);
    expect(a.log.some((l) => l.startsWith("replace"))).toBe(true);
    a.close();
  });
});

describe("signing a referral", () => {
  it.each(["typical", "sparse", "messy"] as const)("reads right on every page, and submits (%s)", async (dataset) => {
    const a = await openApp("messages", dataset, "sponsor");
    await a.press(must(enabled(a, /You matched\. Say hello$/), a));
    await a.press(must(enabled(a, /^Say hi/), a));
    await a.press(must(enabled(a, /^Refer /), a));
    clean(a);
    for (let i = 0; i < 9 && !enabled(a, /^Hold to sign/); i++) {
      await a.press(must(enabled(a, /^(Next|Let's go|This is who I'm referring|I stand behind this)$/), a));
      await a.settle(5000);
      clean(a);
    }
    // VoiceOver's way in; a finger holds for just over a second.
    const hold = a.ui.UNSAFE_root.findAll((n: any) =>
      typeof n.type === "string" && n.props.accessibilityLabel === "Hold to sign and submit the referral" && n.props.onAccessibilityAction);
    await act(async () => { hold[0].props.onAccessibilityAction({ nativeEvent: { actionName: "activate" } }); });
    await a.settle(8000);
    expect(sent(a, "/api/referrals/submit/")).toHaveLength(1);
    clean(a);
    a.close();
  });
});

describe("adding a role from a link", () => {
  const LINK = "https://careers.duolingo.com/jobs/7";
  const read = async (a: App, structured: object | null) => {
    await a.press("New role");
    await a.type("https://jobs.company.com/role", LINK);
    await a.press("Continue");
    const page = a.ui.UNSAFE_root.findAll((n: any) => typeof n.type === "string" && n.props.onMessage)[0];
    const data = JSON.stringify({ type: "JOB_CONTENT_SCRAPED", data: { url: LINK, structured, rawText: "" } });
    await act(async () => { page.props.onMessage({ nativeEvent: { data } }); });
  };

  it("cleans up an escaped, hourly posting and publishes it", async () => {
    const a = await openApp("jobs", "typical", "sponsor");
    await read(a, {
      title: "Designer &amp; Maker",
      company: "Duolingo",
      location: "Pittsburgh &amp; Remote",
      description: "&lt;p&gt;Hi &amp;amp; bye&lt;/p&gt;",
      salaryMin: 45,
      salaryMax: 60,
      salaryUnit: "HOUR",
      salaryCurrency: "USD",
    });
    await a.settle(4000);
    clean(a);
    await a.press("Continue");
    clean(a);
    await a.press(must(enabled(a, /^Publish (role|without one)$/), a));
    clean(a);
    expect(sent(a, "/api/jobs/create-from-url/")).toHaveLength(1);
    expect(sent(a, "/api/jobs/create-from-url/")[0].body.structured).toMatchObject({
      title: "Designer & Maker",
      location: "Pittsburgh & Remote",
      description: "Hi & bye",
      salary_min: 93600,
      salary_max: 124800,
    });
    expect(text(a).join("")).toMatch(/Your\s+role\s+is\s+live/);
    a.close();
  });

  it.each([["only a title and company", { title: "Designer", company: "Duolingo" }], ["nothing readable", null]])(
    "copes with a page that has %s",
    async (_what, structured) => {
      const a = await openApp("jobs", "typical", "sponsor");
      await read(a, structured);
      await a.settle(20_000);
      clean(a);
      a.close();
    },
  );
});
