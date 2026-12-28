// Sponsor Links on the sponsor deck: a request that came through the
// sponsor's own link is tagged "Via your link", says so in the strip, and
// carries the applicant's note.

import React from "react";
import { fireEvent, render } from "@testing-library/react-native";
import type { ProfileDeckCard } from "@/types/profiles";
import { buildApplicantFacts, sponsorStanding } from "../facts";
import { SponsorApplicantCard, noteFitsStrip } from "../SponsorApplicantCard";
import { isQuoteClipped } from "../../shared/CardParts";
import type { ApplicantFacts, FitSummary, RoleContext } from "../model";

jest.mock("@/components/ui/icons", () => {
  const stub = () => null;
  return new Proxy({}, { get: () => stub });
});
jest.mock("expo-haptics", () => ({
  impactAsync: jest.fn(() => Promise.resolve()),
  ImpactFeedbackStyle: { Light: "light", Medium: "medium" },
}));

// A normal text size (RN's jest preset reports fontScale 2), so the strip
// is trusted with short notes here; large text is covered by noteFitsStrip.
jest.mock("react-native/Libraries/Utilities/useWindowDimensions", () => ({
  __esModule: true,
  default: () => ({ width: 390, height: 844, scale: 3, fontScale: 1 }),
}));

const NOW = new Date(2026, 11, 17, 12);

const CARD: ProfileDeckCard = {
  id: "u1",
  USER_ID: "u1",
  name: "Maya Chen",
  location: "New York, NY",
  skills: [],
  desiredRole: "Product Designer",
  bio: "",
  prompts: [],
  image: "",
  company: "",
  HAS_LIKED_JOB: true,
  LIKED_AT: "2026-12-15T09:00:00Z",
};

describe("buildApplicantFacts: LIKE_SOURCE / LIKE_NOTE", () => {
  it("marks link requests and keeps their note", () => {
    const a = buildApplicantFacts(
      { ...CARD, LIKE_SOURCE: "link", LIKE_NOTE: "  I'd love to work on care tools.  " },
      null,
      NOW,
    );
    expect(a.viaLink).toBe(true);
    expect(a.linkNote).toBe("I'd love to work on care tools.");
  });

  it("deck likes and older servers carry no tag and no note", () => {
    const deck = buildApplicantFacts({ ...CARD, LIKE_SOURCE: "deck", LIKE_NOTE: "x" }, null, NOW);
    expect(deck.viaLink).toBe(false);
    expect(deck.linkNote).toBeNull();
    const old = buildApplicantFacts(CARD, null, NOW);
    expect(old.viaLink).toBe(false);
    expect(old.linkNote).toBeNull();
  });
});

describe("sponsorStanding: via link", () => {
  const fit = { matched: 0, total: 0, strength: null, rows: [] };
  it("says the request came through their link", () => {
    expect(
      sponsorStanding(fit, { likedRole: true, likedAt: "2026-12-15T09:00:00Z", viaLink: true }, NOW)
        .askedLine,
    ).toBe("Asked through your link 2d ago");
    expect(
      sponsorStanding(fit, { likedRole: true, likedAt: NOW.toISOString(), viaLink: true }, NOW)
        .askedLine,
    ).toBe("Asked through your link today");
  });
});

const ROLE: RoleContext = {
  jobId: "j1",
  title: "Senior Product Designer",
  company: "Lumen",
  logoUrl: null,
  salaryMin: null,
  salaryMax: null,
  salaryCurrency: null,
  remote: false,
  experienceLevel: null,
  employmentType: null,
  skills: [],
};
const FIT: FitSummary = {
  rows: [],
  matched: 0,
  total: 0,
  strength: "strong",
  headline: null,
  stretchNote: null,
};

function facts(over: Partial<ApplicantFacts> = {}): ApplicantFacts {
  return { ...buildApplicantFacts(CARD, null, NOW), ...over };
}

describe("isQuoteClipped", () => {
  const full = "\u201CI led design on two health apps.\u201D";
  it("is clipped past three lines, or when the lines hold less than the quote", () => {
    expect(isQuoteClipped([{ text: "a" }, { text: "b" }, { text: "c" }, { text: "d" }], full)).toBe(true);
    expect(isQuoteClipped([{ text: "\u201CI led design " }, { text: "on two" }], full)).toBe(true);
  });
  it("is not clipped when every character is laid out, whatever the line breaks", () => {
    expect(
      isQuoteClipped([{ text: "\u201CI led design on\n" }, { text: "two health apps.\u201D" }], full),
    ).toBe(false);
    expect(isQuoteClipped([], full)).toBe(false);
  });
});

describe("noteFitsStrip", () => {
  it("trusts the strip only with short, nearly single-line notes at normal text size", () => {
    expect(noteFitsStrip("I led design on two health apps.", 1)).toBe(true);
    expect(noteFitsStrip("a\nb", 1)).toBe(true);
    expect(noteFitsStrip("a\nb\nc", 1)).toBe(false);
    expect(noteFitsStrip("x".repeat(121), 1)).toBe(false);
    expect(noteFitsStrip("I led design on two health apps.", 1.5)).toBe(false);
  });
});

describe("SponsorApplicantCard: via your link", () => {
  it("tags the photo, says it in the strip, and quotes a short note once", () => {
    const r = render(
      <SponsorApplicantCard
        facts={facts({ viaLink: true, linkNote: "I've led design on two health apps." })}
        role={ROLE}
        fit={FIT}
        layout="hero"
      />,
    );
    expect(r.getByText("Via your link")).toBeTruthy();
    expect(r.getByText(/^Asked through your link/)).toBeTruthy();
    expect(r.getByText("“I've led design on two health apps.”")).toBeTruthy();
    // Short enough for the strip: no repeat in the record.
    expect(r.queryByText("MAYA'S NOTE")).toBeNull();
    expect(r.getByLabelText(/Note: I've led design on two health apps\./)).toBeTruthy();
  });

  it("a long note is clipped in the strip and given in full in the record", () => {
    const long = "I've led design on two health apps. ".repeat(6).trim();
    const r = render(
      <SponsorApplicantCard
        facts={facts({ viaLink: true, linkNote: long })}
        role={ROLE}
        fit={FIT}
        layout="hero"
      />,
    );
    expect(r.getByText("MAYA'S NOTE")).toBeTruthy();
  });

  it("a deck like looks exactly as before", () => {
    const r = render(<SponsorApplicantCard facts={facts()} role={ROLE} fit={FIT} layout="hero" />);
    expect(r.queryByText("Via your link")).toBeNull();
    expect(r.queryByText(/Asked through your link/)).toBeNull();
    expect(r.getByText(/^Asked for your referral/)).toBeTruthy();
  });

  it("a short note with many line breaks is given in full in the record", () => {
    const r = render(
      <SponsorApplicantCard
        facts={facts({ viaLink: true, linkNote: "Hi!\nDesign lead.\nHealth apps.\nNYC.\nThanks" })}
        role={ROLE}
        fit={FIT}
        layout="hero"
      />,
    );
    expect(r.getByText("MAYA'S NOTE")).toBeTruthy();
  });

  it("when the strip measures a clipped quote, the record gives it in full", () => {
    const note = "Short enough on paper.";
    const r = render(
      <SponsorApplicantCard facts={facts({ viaLink: true, linkNote: note })} role={ROLE} fit={FIT} layout="hero" />,
    );
    expect(r.queryByText("MAYA'S NOTE")).toBeNull();
    // The unclamped measuring copy needs four lines.
    fireEvent(r.getByTestId("strip-quote-measure", { includeHiddenElements: true }), "textLayout", {
      nativeEvent: { lines: [{ text: "a" }, { text: "b" }, { text: "c" }, { text: "d" }] },
    });
    expect(r.getByText("MAYA'S NOTE")).toBeTruthy();
  });

  it("a measured clip (fewer characters laid out than the note holds) gives it in full", () => {
    const note = "Short enough on paper.";
    const r = render(
      <SponsorApplicantCard facts={facts({ viaLink: true, linkNote: note })} role={ROLE} fit={FIT} layout="hero" />,
    );
    const measure = r.getByTestId("strip-quote-measure", { includeHiddenElements: true });
    // All of it laid out: nothing more to show.
    fireEvent(measure, "textLayout", {
      nativeEvent: { lines: [{ text: "\u201CShort enough " }, { text: "on paper.\u201D" }] },
    });
    expect(r.queryByText("MAYA'S NOTE")).toBeNull();
    // Three lines that stop short of the end: clipped.
    fireEvent(measure, "textLayout", {
      nativeEvent: { lines: [{ text: "\u201CShort " }, { text: "enough " }, { text: "on" }] },
    });
    expect(r.getByText("MAYA'S NOTE")).toBeTruthy();
  });

  it("the other openings carry the note in the record", () => {
    const r = render(
      <SponsorApplicantCard
        facts={facts({ viaLink: true, linkNote: "Short note." })}
        role={ROLE}
        fit={FIT}
        layout="connector"
      />,
    );
    expect(r.getByText("MAYA'S NOTE")).toBeTruthy();
  });
});
