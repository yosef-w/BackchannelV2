import { askedFirst, hasAsked, isDividerAt, roleToOpen, suggestedCount } from "../deckOrder";

const asked = (id: string) => ({ id, HAS_LIKED_JOB: true });
const sugg = (id: string) => ({ id, HAS_LIKED_JOB: false });

describe("deckOrder", () => {
  it("hasAsked only on a true flag", () => {
    expect(hasAsked(asked("a"))).toBe(true);
    expect(hasAsked(sugg("b"))).toBe(false);
    expect(hasAsked({ id: "c" })).toBe(false);
    expect(hasAsked(null)).toBe(false);
  });

  it("askedFirst is a stable partition", () => {
    const deck = [sugg("s1"), asked("a1"), sugg("s2"), asked("a2")];
    expect(askedFirst(deck).map((c) => c.id)).toEqual(["a1", "a2", "s1", "s2"]);
  });

  it("askedFirst returns the same array when there's nothing to move", () => {
    const all = [asked("a"), asked("b")];
    expect(askedFirst(all)).toBe(all);
    const none = [sugg("a"), sugg("b")];
    expect(askedFirst(none)).toBe(none);
  });

  it("divider sits at the first suggested card after asked ones", () => {
    const deck = askedFirst([sugg("s1"), asked("a1"), sugg("s2")]);
    expect(isDividerAt(deck, 0)).toBe(false);
    expect(isDividerAt(deck, 1)).toBe(true);
    expect(isDividerAt(deck, 2)).toBe(false);
    expect(isDividerAt(deck, 3)).toBe(false);
    // No asked cards → no divider at all.
    expect(isDividerAt([sugg("a"), sugg("b")], 1)).toBe(false);
    expect(suggestedCount(deck)).toBe(2);
  });

  it("roleToOpen: busiest when nothing remembered", () => {
    const roles = [
      { jobId: "1", waiting: 0 },
      { jobId: "2", waiting: 3 },
      { jobId: "3", waiting: 3 },
    ];
    expect(roleToOpen(roles, null)).toBe("2");
  });

  it("roleToOpen: remembered role keeps its place while someone waits on it", () => {
    const roles = [
      { jobId: "1", waiting: 1 },
      { jobId: "2", waiting: 5 },
    ];
    expect(roleToOpen(roles, "1")).toBe("1");
  });

  it("roleToOpen: moves off an empty remembered role to where people wait", () => {
    const roles = [
      { jobId: "1", waiting: 0 },
      { jobId: "2", waiting: 2 },
    ];
    expect(roleToOpen(roles, "1")).toBe("2");
    // Everyone at zero: stay put.
    expect(roleToOpen([{ jobId: "1", waiting: 0 }, { jobId: "2", waiting: 0 }], "1")).toBe("1");
    // Remembered role gone (closed): busiest.
    expect(roleToOpen(roles, "9")).toBe("2");
    expect(roleToOpen([], "1")).toBe("1");
  });
});
