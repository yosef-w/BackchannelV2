import {
  clearHeldDecision,
  dropHeldDecisionFor,
  holdDecision,
  peekHeldDecision,
  takeHeldDecision,
} from "../heldDecision";

describe("heldDecision", () => {
  afterEach(clearHeldDecision);

  it("holds one decision; the latest wins", () => {
    holdDecision({ kind: "interest", jobId: "1", label: "Stripe", ask: false });
    holdDecision({ kind: "interest", jobId: "2", label: "Figma", ask: true });
    expect(peekHeldDecision()).toMatchObject({ jobId: "2", ask: true });
  });

  it("drops only the card they passed on, for that role", () => {
    holdDecision({ kind: "connect", applicantUserId: "u1", jobId: "j1", name: "Maya" });
    dropHeldDecisionFor("u2", "j1");
    dropHeldDecisionFor("u1", "j2");
    expect(peekHeldDecision()).not.toBeNull();
    dropHeldDecisionFor("u1", "j1");
    expect(peekHeldDecision()).toBeNull();
  });

  it("take returns it once, and only for its kind", () => {
    holdDecision({ kind: "connect", applicantUserId: "u1", jobId: "j1", name: "Maya" });
    expect(takeHeldDecision("interest")).toBeNull();
    expect(takeHeldDecision("connect")).toMatchObject({ name: "Maya" });
    expect(takeHeldDecision("connect")).toBeNull();
    expect(peekHeldDecision()).toBeNull();
  });
});
