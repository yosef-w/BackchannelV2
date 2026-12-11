import { sponsorStanding } from "../facts";
import type { FitRow } from "../model";

const NOW = new Date(2026, 11, 11, 12);
const row = (label: string, status: FitRow["status"]): FitRow => ({
  key: "comp",
  label,
  applicantValue: "a",
  roleValue: "b",
  status,
});

describe("sponsorStanding", () => {
  it("strong fit with a stretch and a recent ask", () => {
    const s = sponsorStanding(
      { matched: 4, total: 5, strength: "strong", rows: [row("Comp", "match"), row("Level", "stretch")] },
      { likedRole: true, likedAt: new Date(2026, 11, 9).toISOString() },
      NOW,
    );
    expect(s.tag).toBe("Strong match · 4 of 5 for your role");
    expect(s.tagTone).toBe("go");
    expect(s.fitLine).toBe("Fits 4 of 5 · level is a step up");
    expect(s.askedLine).toBe("Asked for your referral 2d ago");
  });

  it("partial fit, suggested", () => {
    const s = sponsorStanding(
      { matched: 2, total: 4, strength: null, rows: [row("Comp", "gap")] },
      { likedRole: false, likedAt: null },
      NOW,
    );
    expect(s.tag).toBe("2 of 4 for your role");
    expect(s.tagTone).toBe("amber");
    expect(s.fitLine).toBe("Fits 2 of 4");
    expect(s.askedLine).toBe("Hasn't asked yet. Connect invites them.");
  });

  it("nothing to compare: no tag, no fit line", () => {
    const s = sponsorStanding(
      { matched: 0, total: 0, strength: null, rows: [] },
      { likedRole: true, likedAt: NOW.toISOString() },
      NOW,
    );
    expect(s.tag).toBeNull();
    expect(s.fitLine).toBeNull();
    expect(s.askedLine).toBe("Asked for your referral today");
  });

  it("an old ask reads as a date", () => {
    const s = sponsorStanding(
      { matched: 1, total: 2, strength: null, rows: [] },
      { likedRole: true, likedAt: new Date(2026, 8, 3).toISOString() },
      NOW,
    );
    expect(s.askedLine).toBe("Asked for your referral on Sep 3");
  });
});
