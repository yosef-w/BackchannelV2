/**
 * The lifted card draws up to two cards behind it (none on the last card)
 * and always reserves the same peek underneath, so every card in a deck
 * lays out the same.
 */
import { render } from "@testing-library/react-native";
import React from "react";
import { Text } from "react-native";
import { LiftedCard, STACK_PEEK } from "../shared/LiftedCard";

jest.mock("@/components/ui/icons", () => {
  const stub = () => null;
  return new Proxy({}, { get: () => stub });
});

const behindCount = (tree: ReturnType<typeof render>) =>
  tree.UNSAFE_root.findAll(
    (n) => n.props.pointerEvents === "none" && typeof n.type === "string" && n.props.style?.some?.((s: { top?: number }) => s && typeof s.top === "number" && s.top > 0),
  ).length;

describe("LiftedCard", () => {
  it("draws at most two cards behind, and none on the last", () => {
    expect(behindCount(render(<LiftedCard behind={5}><Text>card</Text></LiftedCard>))).toBe(2);
    expect(behindCount(render(<LiftedCard behind={1}><Text>card</Text></LiftedCard>))).toBe(1);
    expect(behindCount(render(<LiftedCard behind={0}><Text>card</Text></LiftedCard>))).toBe(0);
  });
  it("reserves the same peek whatever is behind", () => {
    const pad = (behind: number) =>
      render(<LiftedCard behind={behind}><Text>card</Text></LiftedCard>).toJSON() as unknown as {
        props: { style: { paddingBottom?: number } };
      };
    expect(pad(0).props.style.paddingBottom).toBe(STACK_PEEK);
    expect(pad(2).props.style.paddingBottom).toBe(STACK_PEEK);
  });
  it("shows its content", () => {
    expect(render(<LiftedCard behind={2}><Text>Jordan</Text></LiftedCard>).getByText("Jordan")).toBeTruthy();
  });
  it("renders with a scroll position, raised or settled", () => {
    for (const value of [0, 60, 400]) {
      const scrollY = { value } as unknown as import("react-native-reanimated").SharedValue<number>;
      expect(
        render(<LiftedCard behind={2} scrollY={scrollY}><Text>Jordan</Text></LiftedCard>).getByText("Jordan"),
      ).toBeTruthy();
    }
  });
});
