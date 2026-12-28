import React from "react";
import { fireEvent, render } from "@testing-library/react-native";
import { GateLine } from "../GateLine";
import { SponsorDivider } from "../sponsor/SponsorDivider";
import { DeckDoneCard } from "../DeckDoneCard";

// DeckDoneCard reads packages from the subscription store (RevenueCat
// isn't loadable under jest).
jest.mock("@/stores/useSubscriptionStore", () => ({
  useSubscriptionStore: (sel: (s: { packages: unknown[] }) => unknown) => sel({ packages: [] }),
}));
jest.mock("@/lib/premiumPricing", () => ({ priceAnchor: () => null }));

// lucide's ESM deep imports aren't transformed by jest — stub every icon.
jest.mock("@/components/ui/icons", () => {
  const stub = () => null;
  return new Proxy({}, { get: () => stub });
});

describe("GateLine", () => {
  it("says what's left and opens the gate", () => {
    const onPress = jest.fn();
    const r = render(<GateLine text="Finish your card to send interest · 2 left" onPress={onPress} />);
    fireEvent.press(r.getByLabelText("Finish your card to send interest · 2 left"));
    expect(onPress).toHaveBeenCalled();
  });
});

describe("SponsorDivider", () => {
  it("offers the busier role first, suggested people second", () => {
    const onSwitch = jest.fn();
    const onSeeMore = jest.fn();
    const r = render(
      <SponsorDivider
        roleTitle="Product Designer"
        suggested={4}
        switchTo={{ title: "Staff Engineer", waiting: 3 }}
        onSwitch={onSwitch}
        onSeeMore={onSeeMore}
      />,
    );
    expect(r.getByText("Product Designer.")).toBeTruthy();
    expect(r.getByText("3 people are waiting on Staff Engineer.")).toBeTruthy();
    fireEvent.press(r.getByLabelText("Switch to Staff Engineer"));
    expect(onSwitch).toHaveBeenCalled();
    fireEvent.press(r.getByText("See 4 more we think fit"));
    expect(onSeeMore).toHaveBeenCalled();
  });

  it("with nowhere else to go, the suggested people are the one step", () => {
    const onSeeMore = jest.fn();
    const r = render(
      <SponsorDivider roleTitle="Designer" suggested={2} switchTo={null} onSeeMore={onSeeMore} />,
    );
    expect(r.queryByText(/^Switch to/)).toBeNull();
    fireEvent.press(r.getByLabelText("See 2 more we think fit"));
    expect(onSeeMore).toHaveBeenCalled();
  });
});

describe("DeckDoneCard up next", () => {
  const base = {
    userType: "sponsor" as const,
    deckSize: 10,
    sessionLikes: 3,
    sessionMatches: 0,
    isPremium: false,
    heldLikes: [],
    onUnlockMore: () => {},
    onReviewAgain: () => {},
    onViewMatches: () => {},
  };
  it("shows one Up next", () => {
    const onPress = jest.fn();
    const r = render(
      <DeckDoneCard
        {...base}
        upNext={{ eyebrow: "Up next", title: "4 asked for Staff Engineer", cta: "Switch", onPress }}
      />,
    );
    expect(r.getByText("UP NEXT")).toBeTruthy();
    fireEvent.press(r.getByLabelText("4 asked for Staff Engineer. Switch"));
    expect(onPress).toHaveBeenCalled();
  });
  it("promises tomorrow's set only for the applicant's daily deck", () => {
    const r = render(<DeckDoneCard {...base} deckSize={1} />);
    expect(r.getByText("That was today's only candidate. Check back for new people.")).toBeTruthy();
    r.rerender(<DeckDoneCard {...base} userType="applicant" />);
    expect(
      r.getByText("You've reviewed all 10 of today's roles. A fresh set arrives tomorrow."),
    ).toBeTruthy();
  });
  it("a fresh match outranks it", () => {
    const r = render(
      <DeckDoneCard
        {...base}
        sessionMatches={1}
        upNext={{ eyebrow: "Up next", title: "4 asked for Staff Engineer", cta: "Switch", onPress: () => {} }}
      />,
    );
    expect(r.queryByText("UP NEXT")).toBeNull();
  });
});
