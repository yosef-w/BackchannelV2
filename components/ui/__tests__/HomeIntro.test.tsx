/** The first-run slides wait for the sign-up door to finish opening. */
import { act, render } from "@testing-library/react-native";
import React from "react";
import { Text } from "react-native";
import { useBrandMoments } from "@/lib/brandMoments";
import { HomeIntro } from "../HomeIntro";

jest.mock("@/components/Onboarding", () => ({
  Onboarding: () => {
    const { Text: T } = jest.requireActual("react-native");
    return <T>slides</T>;
  },
}));

const intro = (visible: boolean) => (
  <>
    <Text>home</Text>
    <HomeIntro visible={visible} userType="applicant" onDone={jest.fn()} />
  </>
);

beforeEach(() => useBrandMoments.setState({ hired: null, passage: false }));

describe("HomeIntro", () => {
  it("holds the slides until the door passage ends", () => {
    useBrandMoments.setState({ passage: true });
    const { queryByText } = render(intro(true));
    expect(queryByText("slides")).toBeNull();
    act(() => useBrandMoments.getState().endPassage());
    expect(queryByText("slides")).toBeTruthy();
  });

  it("opens straight away on a replay, and stays shut when not asked for", () => {
    const { queryByText, rerender } = render(intro(false));
    expect(queryByText("slides")).toBeNull();
    rerender(intro(true));
    expect(queryByText("slides")).toBeTruthy();
  });
});
