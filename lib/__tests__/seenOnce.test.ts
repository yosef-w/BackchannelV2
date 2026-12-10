import { createSeenOnce } from "@/lib/seenOnce";
import {
  groupRows,
  visibleRowKeys,
  type ReferralRow,
} from "@/components/referrals/referralRows";

describe("createSeenOnce", () => {
  it("treats a key as new until it's marked seen", () => {
    const s = createSeenOnce();
    expect(s.isNew("a")).toBe(true);
    s.markSeen(["a"]);
    expect(s.isNew("a")).toBe(false);
    expect(s.isNew("b")).toBe(true);
  });

  it("forgets everything on reset", () => {
    const s = createSeenOnce();
    s.markSeen(["a", "b"]);
    s.reset();
    expect(s.isNew("a")).toBe(true);
  });

  it("keeps separate instances separate", () => {
    const one = createSeenOnce();
    const two = createSeenOnce();
    one.markSeen(["a"]);
    expect(two.isNew("a")).toBe(true);
  });
});

describe("visibleRowKeys", () => {
  const row = (key: string, group: ReferralRow["group"]) =>
    ({ key, group }) as unknown as ReferralRow;
  const rows = [
    row("act", "action"),
    row("prog", "progress"),
    row("w1", "waiting"),
    row("w2", "waiting"),
    row("w3", "waiting"),
    row("w4", "waiting"),
    row("done", "closed"),
  ];
  const groups = groupRows(rows);

  it("leaves collapsed rows out, so they still animate when opened", () => {
    expect(visibleRowKeys(groups, groups.waiting.slice(0, 3), false)).toEqual([
      "act",
      "prog",
      "w1",
      "w2",
      "w3",
    ]);
  });

  it("includes every row once both sections are open", () => {
    expect(visibleRowKeys(groups, groups.waiting, true)).toEqual([
      "act",
      "prog",
      "w1",
      "w2",
      "w3",
      "w4",
      "done",
    ]);
  });
});
