import {
  clearHeldDecision,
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

  it("take returns it once, and only for its kind", () => {
    holdDecision({ kind: "connect", applicantUserId: "u1", jobId: "j1", name: "Maya" });
    expect(takeHeldDecision("interest")).toBeNull();
    expect(takeHeldDecision("connect")).toMatchObject({ name: "Maya" });
    expect(takeHeldDecision("connect")).toBeNull();
    expect(peekHeldDecision()).toBeNull();
  });
});
