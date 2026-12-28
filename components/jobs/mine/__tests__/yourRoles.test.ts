// roleEdits lives beside its screen, which pulls in the icon barrel.
jest.mock("@/components/ui/icons", () => {
  const stub = () => null;
  return new Proxy({}, { get: () => stub });
});

import type { Job } from "@/types/jobs";
import {
  jobTypeValue,
  orderRoles,
  parsePayRange,
  payText,
  postedAgo,
  roleLine,
  roleState,
  rolesSubline,
} from "../yourRoles";
import { roleEdits } from "../EditRoleScreen";

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 11, 12); // Dec 11 2026, noon UTC
const iso = (offsetDays: number) => new Date(NOW + offsetDays * DAY).toISOString();

const role = (over: Partial<Job> = {}): Job =>
  ({
    id: "r1",
    title: "Senior Product Designer",
    company: "Acme",
    location: "New York, NY",
    salary: "Competitive",
    type: "Full-time",
    image: "",
    applicants: 0,
    pendingApplicants: 0,
    createdAt: iso(-10),
    expiresAt: iso(40),
    ...over,
  }) as unknown as Job;

describe("roleState", () => {
  it("someone waiting beats everything", () => {
    expect(roleState(role({ pendingApplicants: 2, createdAt: iso(0), applicants: 4 }), NOW)).toBe("waiting");
  });
  it("answered when everyone who asked has been handled", () => {
    expect(roleState(role({ applicants: 4 }), NOW)).toBe("answered");
  });
  it("new for the first two days, quiet after", () => {
    expect(roleState(role({ createdAt: iso(-1) }), NOW)).toBe("new");
    expect(roleState(role({ createdAt: iso(-3) }), NOW)).toBe("quiet");
  });
});

describe("orderRoles", () => {
  it("puts roles that need you first, most people waiting on top", () => {
    const jobs = [
      role({ id: "answered", applicants: 5 }),
      role({ id: "quiet" }),
      role({ id: "one-waiting", pendingApplicants: 1 }),
      role({ id: "three-waiting", pendingApplicants: 3 }),
      role({ id: "new", createdAt: iso(0) }),
    ];
    expect(orderRoles(jobs, NOW).map((j) => j.id)).toEqual([
      "three-waiting",
      "one-waiting",
      "new",
      "quiet",
      "answered",
    ]);
  });
  it("newest first within a group", () => {
    const jobs = [role({ id: "b", createdAt: iso(-9) }), role({ id: "a", createdAt: iso(-4) })];
    expect(orderRoles(jobs, NOW).map((j) => j.id)).toEqual(["a", "b"]);
  });
});

describe("roleLine", () => {
  it("names the first person waiting when we have them", () => {
    const r = role({ pendingApplicants: 3 });
    expect(roleLine(r, NOW, ["Maya"]).text).toBe("Maya and 2 more want your referral");
    expect(roleLine(role({ pendingApplicants: 1 }), NOW, ["Maya"]).text).toBe("Maya wants your referral");
    expect(roleLine(r, NOW).text).toBe("3 people want your referral");
    expect(roleLine(r, NOW).action).toBe("review");
  });
  it("only a waiting role has a button", () => {
    expect(roleLine(role({ applicants: 2 }), NOW).action).toBeNull();
    expect(roleLine(role(), NOW).action).toBeNull();
  });
  it("never mentions a closing date: the server doesn't close roles on it", () => {
    for (const expiresAt of [iso(-15), iso(3), iso(40)]) {
      for (const applicants of [0, 4]) {
        const { text } = roleLine(role({ expiresAt, applicants }), NOW);
        expect(text).not.toMatch(/close|until|Dec|Jan/i);
      }
    }
  });
  it("answered, new and quiet read as sentences", () => {
    expect(roleLine(role({ applicants: 4 }), NOW).text).toBe("4 asked · you've answered everyone");
    expect(roleLine(role({ createdAt: iso(0) }), NOW).text).toBe("Live. We'll tell you when someone asks.");
    expect(roleLine(role(), NOW).text).toBe("No one has asked yet");
  });
});

describe("postedAgo", () => {
  it("reads like a person would say it", () => {
    expect(postedAgo(iso(0), NOW)).toBe("posted today");
    expect(postedAgo(iso(-1), NOW)).toBe("posted yesterday");
    expect(postedAgo(iso(-12), NOW)).toBe("posted 12 days ago");
    expect(postedAgo(iso(-21), NOW)).toBe("posted 3 weeks ago");
    expect(postedAgo(iso(-92), NOW)).toBe("posted 3 months ago");
    expect(postedAgo(null, NOW)).toBe("");
  });
  it("reads a zone-less server timestamp as UTC", () => {
    expect(postedAgo("2026-12-10T12:00:00", NOW)).toBe("posted yesterday");
  });
});

describe("rolesSubline", () => {
  it("counts roles at the company", () => {
    expect(rolesSubline(0, "Acme")).toBe("Roles at Acme you'd refer for.");
    expect(rolesSubline(1, "Acme")).toBe("1 role at Acme with your name on it.");
    expect(rolesSubline(3, "")).toBe("3 roles with your name on them.");
  });
});

describe("pay and type", () => {
  it("parses the ways people write pay", () => {
    expect(parsePayRange("$140k–$170k")).toEqual({ min: 140000, max: 170000 });
    expect(parsePayRange("$120,000 - $150,000")).toEqual({ min: 120000, max: 150000 });
    expect(parsePayRange("150")).toEqual({ min: 150000, max: null });
    expect(parsePayRange("170k-140k")).toEqual({ min: 140000, max: 170000 });
    expect(parsePayRange("competitive")).toBeNull();
    expect(parsePayRange("Up to $170k")).toEqual({ min: null, max: 170000 });
    expect(parsePayRange("$45 - $60/hr")).toEqual({ min: 93600, max: 124800 });
    expect(parsePayRange("$150k + 10% bonus")).toEqual({ min: 150000, max: null });
    expect(parsePayRange("401k match, $120k")).toEqual({ min: 120000, max: null });
    expect(parsePayRange("$1.2M")).toEqual({ min: 1200000, max: null });
    expect(parsePayRange("€60k–€80k")).toEqual({ min: 60000, max: 80000 });
    expect(parsePayRange("$5,000 a month")).toEqual({ min: 60000, max: null });
  });
  it("writes pay back compactly", () => {
    expect(payText(140000, 170000)).toBe("$140k–$170k");
    expect(payText(140000, null)).toBe("$140k+");
    expect(payText(null, 90000)).toBe("Up to $90k");
    expect(payText(null, null)).toBe("");
    expect(payText(60000, 80000, "EUR")).toBe("€60k–€80k");
    expect(payText(45, 60)).toBe("$45–$60/hr");
  });
  it("maps any spelling of a type to its chip", () => {
    expect(jobTypeValue("FULL_TIME")).toBe("FULL_TIME");
    expect(jobTypeValue("Full Time")).toBe("FULL_TIME");
    expect(jobTypeValue("contractor")).toBe("CONTRACTOR");
    expect(jobTypeValue("Internship")).toBe("INTERN");
    expect(jobTypeValue("Temporary")).toBeNull();
    expect(jobTypeValue("")).toBeNull();
  });
});

describe("roleEdits", () => {
  const job = role({
    salaryMin: 140000,
    salaryMax: 170000,
    isRemote: false,
    description: "Design things.",
  } as Partial<Job>);
  const same = {
    title: job.title,
    location: job.location,
    pay: "$140k–$170k",
    type: "FULL_TIME",
    remote: false,
    description: "Design things.",
  };

  it("sends nothing when nothing changed", () => {
    expect(roleEdits(job, same)).toEqual({});
  });
  it("sends only what changed, in the endpoint's shape", () => {
    expect(
      roleEdits(job, { ...same, title: "Staff Product Designer ", pay: "$150k-$170k", type: "CONTRACTOR", remote: true }),
    ).toEqual({
      title: "Staff Product Designer",
      salary_min: 150000,
      employment_type: "CONTRACTOR",
      remote_option: true,
      work_arrangement: "Remote",
    });
  });
  it("leaves pay alone when only something else changed", () => {
    const exact = { ...job, salaryMin: 152500, salaryMax: 187400 } as Job;
    expect(roleEdits(exact, { ...same, pay: "$153k–$187k", title: "New" })).toEqual({ title: "New" });
    // Raising the bottom doesn't round the top.
    expect(roleEdits(exact, { ...same, pay: "$160k–$187k" })).toEqual({ salary_min: 160000 });
    const topOnly = { ...job, salaryMin: null, salaryMax: 170000 } as Job;
    expect(roleEdits(topOnly, { ...same, pay: "Up to $170k" })).toEqual({});
  });
  it("clears pay, and an end that was taken off", () => {
    expect(roleEdits(job, { ...same, pay: "" })).toEqual({ salary_min: null, salary_max: null });
    expect(roleEdits(job, { ...same, pay: "$140k+" })).toEqual({ salary_max: null });
  });
  it("changes the currency only when one is named", () => {
    expect(roleEdits(job, { ...same, pay: "€140k–€170k" })).toEqual({ salary_currency: "EUR" });
    const euros = { ...job, salaryCurrency: "EUR" } as Job;
    expect(roleEdits(euros, { ...same, pay: "$140k–$170k" })).toEqual({ salary_currency: "USD" });
  });
  it("turning remote off takes back a remote arrangement; a hybrid role was never on", () => {
    const remote = { ...job, isRemote: true, workArrangement: "Remote" } as Job;
    expect(roleEdits(remote, same)).toEqual({ remote_option: false, work_arrangement: "" });
    expect(roleEdits({ ...remote, workArrangement: "Hybrid" } as Job, same)).toEqual({});
    expect(roleEdits({ ...remote, workArrangement: "Hybrid" } as Job, { ...same, remote: true })).toEqual({
      remote_option: true,
      work_arrangement: "Remote",
    });
  });
  it("never blanks the title", () => {
    expect(roleEdits(job, { ...same, title: "  " })).toEqual({});
  });
});

it.each([
  ["$150k + 10-15% bonus", 150000, null],
  ["$150k, 10-15% bonus", 150000, null],
  ["$150k base + $20k signing", 150000, null],
  ["$150k and $20k signing", 150000, null],
  ["4 weeks PTO, $150k", 150000, null],
  ["60,000-80,000 m/f/d", 60000, 80000],
  ["$1.2M-$1.5M", 1200000, 1500000],
  ["$150k+", 150000, null],
  ["$45 an hour, 40 hours", 93600, null],
])("reads only the salary in %s", (text, min, max) => {
  expect(parsePayRange(text)).toEqual({ min, max });
});
