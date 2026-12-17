// Sponsor Links on the sponsor deck: a request that came through the
// sponsor's own link is tagged "Via your link", says so in the strip, and
// carries the applicant's note.

import React from "react";
import { render } from "@testing-library/react-native";
import type { ProfileDeckCard } from "@/types/profiles";
import { buildApplicantFacts, sponsorStanding } from "../facts";
import { SponsorApplicantCard } from "../SponsorApplicantCard";
import type { ApplicantFacts, FitSummary, RoleContext } from "../model";

jest.mock("@/components/ui/icons", () => {
  const stub = () => null;
  return new Proxy({}, { get: () => stub });
});
jest.mock("expo-haptics", () => ({
  impactAsync: jest.fn(() => Promise.resolve()),
  ImpactFeedbackStyle: { Light: "light", Medium: "medium" },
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
