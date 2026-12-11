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
  it("someone waiting beats everything, even a role about to close", () => {
    expect(roleState(role({ pendingApplicants: 2, expiresAt: iso(2) }), NOW)).toBe("waiting");
  });
  it("closing within a week, nobody waiting", () => {
    expect(roleState(role({ expiresAt: iso(5), applicants: 3 }), NOW)).toBe("closing");
  });
  it("answered when everyone who asked has been handled", () => {
    expect(roleState(role({ applicants: 4 }), NOW)).toBe("answered");
  });
  it("new for the first two days, quiet after", () => {
    expect(roleState(role({ createdAt: iso(-1) }), NOW)).toBe("new");
    expect(roleState(role({ createdAt: iso(-3) }), NOW)).toBe("quiet");
  });
  it("an already-expired date isn't 'closing'", () => {
    expect(roleState(role({ expiresAt: iso(-1) }), NOW)).toBe("quiet");
  });
});

describe("orderRoles", () => {
  it("puts roles that need you first, most people waiting on top", () => {
    const jobs = [
      role({ id: "answered", applicants: 5 }),
      role({ id: "quiet" }),
      role({ id: "one-waiting", pendingApplicants: 1 }),
      role({ id: "closing", expiresAt: iso(3) }),
      role({ id: "three-waiting", pendingApplicants: 3 }),
      role({ id: "new", createdAt: iso(0) }),
    ];
    expect(orderRoles(jobs, NOW).map((j) => j.id)).toEqual([
      "three-waiting",
      "one-waiting",
      "closing",
      "new",
      "quiet",
      "answered",
    ]);
  });
  it("sooner close first among closing roles", () => {
    const jobs = [role({ id: "b", expiresAt: iso(6) }), role({ id: "a", expiresAt: iso(2) })];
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
  it("closing says when and how many asked", () => {
    expect(roleLine(role({ expiresAt: "2026-12-17T12:00:00Z", applicants: 4 }), NOW).text).toBe(
      "Closes Dec 17 · 4 asked so far",
    );
    expect(roleLine(role({ expiresAt: "2026-12-17T12:00:00Z" }), NOW).text).toBe("Closes Dec 17 · no one yet");
  });
  it("answered, new and quiet read as sentences", () => {
    expect(roleLine(role({ applicants: 4 }), NOW).text).toBe("4 asked · you've answered everyone");
    expect(roleLine(role({ createdAt: iso(0) }), NOW).text).toBe("Live. We'll tell you when someone asks.");
    expect(roleLine(role({ expiresAt: "2027-01-20T12:00:00Z" }), NOW).text).toBe("No one yet · open until Jan 20");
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
  });
  it("writes pay back compactly", () => {
    expect(payText(140000, 170000)).toBe("$140k–$170k");
    expect(payText(140000, null)).toBe("$140k+");
    expect(payText(null, 90000)).toBe("Up to $90k");
    expect(payText(null, null)).toBe("");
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
    });
  });
  it("never blanks the title", () => {
    expect(roleEdits(job, { ...same, title: "  " })).toEqual({});
  });
});
