/**
 * splitLead — the About section's serif headline:
 *   1. a clean first sentence becomes the lead, the rest follows
 *   2. abbreviations and initials don't end the lead early
 *   3. too-short or too-long first sentences → no lead (bio unchanged)
 *   4. a single tidy sentence is all lead; empty input is empty
 */

import { LEAD_MAX, splitLead } from "../aboutLead";

describe("splitLead", () => {
  it("lifts a clean first sentence", () => {
    expect(
      splitLead("Backend engineer who rebuilt Harborline's payments ledger. Four years on money movement."),
    ).toEqual({
      lead: "Backend engineer who rebuilt Harborline's payments ledger.",
      rest: "Four years on money movement.",
    });
  });

  it("skips abbreviations and initials", () => {
    const r = splitLead("Worked with Dr. Patel on the J. Crew checkout rebuild. Then led growth at Etsy.");
    expect(r.lead).toBe("Worked with Dr. Patel on the J. Crew checkout rebuild.");
  });

  it("doesn't split on a lowercase continuation (e.g. lists)", () => {
    const r = splitLead("I build tools for ops teams, e.g. dispatch and billing. Based in Austin.");
    expect(r.lead).toBe("I build tools for ops teams, e.g. dispatch and billing.");
  });

  it("gives no lead when the first sentence is too short", () => {
    expect(splitLead("Hi there. I'm a designer who loves systems and type.")).toEqual({
      lead: null,
      rest: "Hi there. I'm a designer who loves systems and type.",
    });
  });

  it("gives no lead when the first sentence is too long", () => {
    const long = `${"word ".repeat(40).trim()}. Short tail.`;
    expect(long.indexOf(".")).toBeGreaterThan(LEAD_MAX);
    expect(splitLead(long).lead).toBeNull();
    expect(splitLead(long).rest).toBe(long);
  });

  it("treats one tidy sentence as all lead", () => {
    expect(splitLead("Product designer obsessed with onboarding flows")).toEqual({
      lead: "Product designer obsessed with onboarding flows",
      rest: "",
    });
  });

  it("collapses whitespace and handles empty input", () => {
    expect(splitLead("   ")).toEqual({ lead: null, rest: "" });
    expect(splitLead(null)).toEqual({ lead: null, rest: "" });
    expect(splitLead("Ships   payments infra\nat scale for fintech.  Then more.")).toEqual({
      lead: "Ships payments infra at scale for fintech.",
      rest: "Then more.",
    });
  });
});
