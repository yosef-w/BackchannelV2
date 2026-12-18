jest.mock("@/lib/analytics/mixpanel", () => ({ trackApiError: jest.fn() }));
jest.mock("@/lib/sentry", () => ({
  logBreadcrumb: jest.fn(),
  captureApiServerError: jest.fn(),
  Sentry: {},
}));
jest.mock("@/stores/useAuthStore", () => ({
  useAuthStore: { getState: () => ({ accessToken: null, role: null }) },
}));
import { ApiError } from "@/lib/api";
import type { PublicLinkRole, PublicSponsorLink } from "@/lib/sponsorLinks";
import {
  LinkGoneError,
  applyFailure,
  closedBanner,
  linkRouteDecision,
  findRole,
  loadFailure,
  loadLink,
  markRequested,
  openedState,
  requestFailure,
  roleAskState,
  roleFacts,
  screenState,
  viewerGate,
  type LoadedLink,
} from "../sponsorLinkFlow";

jest.mock("@react-native-async-storage/async-storage", () =>
  require("@react-native-async-storage/async-storage/jest/async-storage-mock"),
);

const role = (over: Partial<PublicLinkRole> = {}): PublicLinkRole => ({
  job_id: "1a2b3c4d-0000-4000-8000-000000000001",
  slug: "senior-product-designer-1a2b3c4d",
  title: "Senior Product Designer",
  location: "New York, New York, United States",
  work_mode: "Hybrid",
  salary: "$165–190k",
  level: "Senior",
  employment_type: "Full-time",
  requested: false,
  matched: false,
  ...over,
});

const link = (over: Partial<PublicSponsorLink> = {}): PublicSponsorLink => ({
  handle: "yosef",
  url: "https://backchannel.it.com/r/yosef",
  state: "active",
  sponsor: {
    public_name: "Yosef W.",
    first_name: "Yosef",
    title: "Product Design Lead",
    company: "Lumen",
    photo_url: null,
    verified: true,
  },
  intro: "Happy to refer designers who love craft.",
  roles: [role(), role({ job_id: "9f8e7d6c-0000", slug: "design-lead-growth-9f8e7d6c", title: "Design Lead, Growth" })],
  viewer: { is_self: false, can_request: true, reason: null },
  ...over,
});

const loaded = (l: PublicSponsorLink = link()): LoadedLink => ({
  handle: l.handle,
  link: l,
  redirected: false,
});

// ── Who's looking ─────────────────────────────────────────────────────────

describe("viewerGate", () => {
  it("applicant side gets the full flow", () => {
    expect(viewerGate({ role: "Applicant", roles: ["Applicant"], canAddSide: true })).toBe("applicant");
    expect(
      viewerGate({ role: "Applicant", roles: ["Sponsor", "Applicant"], canAddSide: true }),
    ).toBe("applicant");
  });
  it("a dual account on its sponsor side is offered the switch", () => {
    expect(
      viewerGate({ role: "Sponsor", roles: ["Sponsor", "Applicant"], canAddSide: true }),
    ).toBe("switch_side");
  });
  it("a sponsor-only account is offered add-side, when it can be added", () => {
    expect(viewerGate({ role: "Sponsor", roles: ["Sponsor"], canAddSide: true })).toBe("add_side");
    expect(viewerGate({ role: "Sponsor", roles: ["Sponsor"], canAddSide: false })).toBe(
      "sponsor_only",
    );
  });
  it("a brand-new account whose role hasn't loaded reads as applicant", () => {
    expect(viewerGate({ role: null, roles: [], canAddSide: true })).toBe("applicant");
  });
});

// ── The doorway route ─────────────────────────────────────────────────────

describe("linkRouteDecision", () => {
  const base = { valid: true, authLoading: false, authenticated: false, canGoBack: false };
  it("a mangled link goes home with a message", () => {
    expect(linkRouteDecision({ ...base, valid: false, authLoading: true })).toBe("invalid");
  });
  it("waits for auth before deciding", () => {
    expect(linkRouteDecision({ ...base, authLoading: true })).toBe("wait");
  });
  it("signed in (cold start, background, mid-onboarding): steps aside for the shell", () => {
    expect(linkRouteDecision({ ...base, authenticated: true })).toBe("leave");
    expect(linkRouteDecision({ ...base, authenticated: true, canGoBack: true })).toBe("leave");
  });
  it("signed out with the app open: back where they were, link kept", () => {
    expect(linkRouteDecision({ ...base, canGoBack: true })).toBe("leave_saved_toast");
  });
  it("signed out on a cold start: the landing", () => {
    expect(linkRouteDecision(base)).toBe("landing");
  });
});

// ── Loading ───────────────────────────────────────────────────────────────

describe("loadLink", () => {
  it("returns the link as-is", async () => {
    const fetcher = jest.fn().mockResolvedValue(link());
    await expect(loadLink("yosef", fetcher)).resolves.toMatchObject({
      handle: "yosef",
      redirected: false,
    });
  });
  it("follows a renamed handle transparently", async () => {
    const fetcher = jest
      .fn()
      .mockResolvedValueOnce({ redirect_handle: "Yosef-W" })
      .mockResolvedValueOnce(link({ handle: "yosef-w" }));
    const res = await loadLink("yosef", fetcher);
    expect(fetcher).toHaveBeenLastCalledWith("yosef-w");
    expect(res).toMatchObject({ handle: "yosef-w", redirected: true });
  });
  it("a redirect loop or an empty redirect is not found", async () => {
    const loop = jest
      .fn()
      .mockResolvedValueOnce({ redirect_handle: "b" })
      .mockResolvedValueOnce({ redirect_handle: "yosef" });
    await expect(loadLink("yosef", loop)).rejects.toBeInstanceOf(LinkGoneError);
    const empty = jest.fn().mockResolvedValue({ redirect_handle: "" });
    await expect(loadLink("yosef", empty)).rejects.toBeInstanceOf(LinkGoneError);
  });
});

describe("loadFailure", () => {
  it("404 (unknown, off, or feature flag off) is not found", () => {
    expect(loadFailure(new ApiError("Not found", 404))).toBe("not_found");
    expect(loadFailure(new LinkGoneError())).toBe("not_found");
  });
  it("a thrown fetch is offline; 5xx is the server", () => {
    expect(loadFailure(new TypeError("Network request failed"))).toBe("offline");
    expect(loadFailure(new ApiError("boom", 502))).toBe("server");
  });
  it("a session that couldn't be refreshed says so, not offline", () => {
    expect(loadFailure(new Error("Session expired. Please log in again."))).toBe("session");
    expect(loadFailure(new Error("We couldn't refresh your session right now. Please try again in a moment."))).toBe("session");
    const s = screenState({ loading: false, error: new Error("Session expired. Please log in again."), data: undefined, roleSlug: null });
    expect(s).toEqual({ kind: "error", failure: "session", message: "Session expired. Please log in again." });
    // An ApiError with similar words is still the server's answer.
    expect(loadFailure(new ApiError("Session expired", 500))).toBe("server");
  });
});

// ── What to show ──────────────────────────────────────────────────────────

describe("screenState", () => {
  const none = { loading: false, error: null, data: undefined, roleSlug: null };

  it("loading", () => {
    expect(screenState({ ...none, loading: true }).kind).toBe("loading");
  });
  it("not found / feature off", () => {
    expect(screenState({ ...none, error: new ApiError("Not found", 404) })).toEqual({
      kind: "not_found",
    });
  });
  it("offline and server errors offer a retry", () => {
    expect(screenState({ ...none, error: new TypeError("x") })).toEqual({
      kind: "error",
      failure: "offline",
    });
    expect(screenState({ ...none, error: new ApiError("x", 500) })).toEqual({
      kind: "error",
      failure: "server",
    });
  });
  it("own link → self preview", () => {
    const s = screenState({
      ...none,
      data: loaded(link({ viewer: { is_self: true, can_request: false, reason: "self" } })),
    });
    expect(s.kind).toBe("self");
    expect(openedState(s)).toBe("self");
  });
  it("active sponsor link → the roles", () => {
    const s = screenState({ ...none, data: loaded() });
    expect(s).toMatchObject({ kind: "sponsor", closedRole: false, blocked: null });
    expect(openedState(s)).toBe("active");
  });
  it("paused and full keep the page up with a banner", () => {
    for (const state of ["paused", "full"] as const) {
      const l = link({ state });
      const s = screenState({ ...none, data: loaded(l) });
      expect(s.kind).toBe("sponsor");
      expect(openedState(s)).toBe(state);
      expect(closedBanner(l)).toBe("Not taking requests right now · Check back soon");
    }
    expect(closedBanner(link())).toBeNull();
  });
  it("a role link opens on that role", () => {
    const s = screenState({ ...none, data: loaded(), roleSlug: "senior-product-designer-1a2b3c4d" });
    expect(s).toMatchObject({ kind: "role", role: { title: "Senior Product Designer" } });
  });
  it("a renamed role title still finds the role by its id prefix", () => {
    const s = screenState({ ...none, data: loaded(), roleSlug: "old-title-1a2b3c4d" });
    expect(s.kind).toBe("role");
  });
  it("a closed role shows the sponsor's other roles", () => {
    const s = screenState({ ...none, data: loaded(), roleSlug: "gone-role-deadbeef" });
    expect(s).toMatchObject({ kind: "sponsor", closedRole: true });
    expect(openedState(s)).toBe("closed_role");
  });
  it("own employer stays on the sponsor view with the reason", () => {
    const l = link({ viewer: { is_self: false, can_request: false, reason: "own_employer" } });
    const s = screenState({ ...none, data: loaded(l), roleSlug: "senior-product-designer-1a2b3c4d" });
    expect(s).toMatchObject({ kind: "sponsor", blocked: "own_employer" });
    expect(openedState(s)).toBe("own_employer");
  });
});

describe("findRole", () => {
  it("matches a job id prefix when the server slug differs", () => {
    expect(findRole([role({ slug: "x" })], "anything-1a2b3c4d")?.title).toBe(
      "Senior Product Designer",
    );
    expect(findRole([role()], null)).toBeNull();
  });
});

describe("roleAskState", () => {
  it("covers every state, most specific first", () => {
    const l = link();
    expect(roleAskState(l, role())).toBe("can_ask");
    expect(roleAskState(l, role({ requested: true }))).toBe("requested");
    expect(roleAskState(l, role({ requested: true, matched: true }))).toBe("matched");
    expect(roleAskState(link({ state: "paused" }), role())).toBe("paused");
    expect(roleAskState(link({ state: "full" }), role())).toBe("full");
    // Already asked still reads as asked on a full link.
    expect(roleAskState(link({ state: "full" }), role({ requested: true }))).toBe("requested");
    expect(
      roleAskState(
        link({ viewer: { is_self: false, can_request: false, reason: "own_employer" } }),
        role(),
      ),
    ).toBe("blocked");
  });
});

// ── Asking ────────────────────────────────────────────────────────────────

describe("requestFailure", () => {
  const f = (e: unknown) => requestFailure(e, "Yosef", "Lumen");

  it("a session refresh failure shows lib/api's message, kept for a retry", () => {
    const r = f(new Error("We couldn't refresh your session right now. Please try again in a moment."));
    expect(r).toEqual({ code: "session", message: "We couldn't refresh your session right now. Please try again in a moment.", effect: { type: "retry" } });
    expect(f(new TypeError("Network request failed")).code).toBe("network");
  });

  it("already_requested marks the role asked", () => {
    const r = f(new ApiError("x", 409, "already_requested"));
    expect(r.code).toBe("already_requested");
    expect(r.message).toMatch(/already asked Yosef/);
    const next = applyFailure(loaded(), role().job_id, r);
    expect(next.link.roles[0].requested).toBe(true);
    expect(next.link.roles[1].requested).toBe(false);
  });
  it("full and paused flip the link's state", () => {
    for (const code of ["full", "paused"] as const) {
      const r = f(new ApiError("x", 409, code));
      expect(r.effect).toEqual({ type: "link_state", state: code });
      expect(applyFailure(loaded(), role().job_id, r).link.state).toBe(code);
    }
  });
  it("self / own_employer / no_applicant_side reload with an explanation", () => {
    expect(f(new ApiError("x", 400, "self"))).toMatchObject({ code: "self", effect: { type: "reload" } });
    expect(f(new ApiError("x", 400, "own_employer")).message).toMatch(/already work at Lumen/);
    expect(f(new ApiError("x", 400, "no_applicant_side")).message).toMatch(/job search/);
  });
  it("a refused note asks to reword it, not blames the server", () => {
    const r = f(new ApiError("Please rephrase your note.", 400, "note_objectionable"));
    expect(r).toMatchObject({ code: "note_objectionable", effect: { type: "retry" } });
    expect(r.message).toBe("Please rephrase your note.");
    expect(f(new ApiError("x", 400, "note_too_long")).message).toMatch(/too long/);
    // Any other 400 shows the server's human message.
    expect(f(new ApiError("Pick a role.", 400)).message).toBe("Pick a role.");
  });
  it("404: the role left the link", () => {
    expect(f(new ApiError("Not found", 404))).toMatchObject({
      code: "not_found",
      effect: { type: "reload" },
    });
  });
  it("network, rate limit and 5xx keep the note for a retry", () => {
    expect(f(new TypeError("Network request failed"))).toMatchObject({
      code: "network",
      effect: { type: "retry" },
    });
    expect(f(new ApiError("x", 429)).code).toBe("rate_limited");
    expect(f(new ApiError("x", 503))).toMatchObject({ code: "server", effect: { type: "retry" } });
    // A retry leaves the data alone.
    const r = f(new ApiError("x", 503));
    expect(applyFailure(loaded(), role().job_id, r)).toEqual(loaded());
  });
});

describe("markRequested", () => {
  it("marks just that role, and matched when the server says so", () => {
    const next = markRequested(loaded(), role().job_id, true);
    expect(next.link.roles[0]).toMatchObject({ requested: true, matched: true });
    expect(next.link.roles[1]).toMatchObject({ requested: false, matched: false });
  });
});

// ── The card ──────────────────────────────────────────────────────────────

describe("roleFacts", () => {
  it("is the usual job card with the sponsor in the way-in strip", () => {
    const facts = roleFacts(link(), role());
    expect(facts.title).toBe("Senior Product Designer");
    expect(facts.subline).toBe("Lumen · New York");
    expect(facts.ledger.map((c) => c.label)).toEqual(["Salary", "Where", "Level", "Type"]);
    expect(facts.sponsor).toMatchObject({
      firstName: "Yosef",
      detail: "Via their link",
      canRefer: true,
      userId: null,
    });
    expect(facts.quote?.answer).toBe("Happy to refer designers who love craft.");
  });
  it("leaves out what's missing", () => {
    const facts = roleFacts(
      link({ intro: null }),
      role({ salary: null, level: null, employment_type: null, location: null, work_mode: null }),
    );
    expect(facts.ledger).toEqual([]);
    expect(facts.quote).toBeNull();
  });
});
