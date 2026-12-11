/**
 * LaunchDoor smoke tests: the cold-start overlay renders over the app and
 * can never be left covering it.
 */
import { act, fireEvent, render } from "@testing-library/react-native";
import React from "react";
import { LaunchDoor } from "../LaunchDoor";
import { useLaunchIntro } from "@/lib/launchIntro";

jest.mock("expo-haptics", () => ({
  impactAsync: jest.fn(() => Promise.resolve()),
  notificationAsync: jest.fn(() => Promise.resolve()),
  ImpactFeedbackStyle: { Light: "light", Medium: "medium", Heavy: "heavy" },
  NotificationFeedbackType: { Success: "success" },
}));

beforeEach(() => {
  jest.useFakeTimers();
  useLaunchIntro.setState({ done: false });
});
afterEach(() => {
  jest.useRealTimers();
});

describe("LaunchDoor", () => {
  it("renders the intro until it is finished, then nothing", () => {
    const { getByLabelText, queryByLabelText } = render(<LaunchDoor />);
    expect(getByLabelText("BackChannel")).toBeTruthy();
    act(() => useLaunchIntro.getState().finish());
    expect(queryByLabelText("BackChannel")).toBeNull();
  });

  it("removes itself via the failsafe even if the animation never reports back", () => {
    const { queryByLabelText } = render(<LaunchDoor />);
    act(() => {
      jest.advanceTimersByTime(6000);
    });
    expect(useLaunchIntro.getState().done).toBe(true);
    expect(queryByLabelText("BackChannel")).toBeNull();
  });

  it("does not re-appear once done (one play per launch)", () => {
    useLaunchIntro.setState({ done: true });
    const { queryByLabelText } = render(<LaunchDoor />);
    expect(queryByLabelText("BackChannel")).toBeNull();
  });

  it("accepts a tap to skip without throwing", () => {
    const { getByLabelText } = render(<LaunchDoor />);
    fireEvent.press(getByLabelText("BackChannel"));
    act(() => {
      jest.advanceTimersByTime(6000);
    });
    expect(useLaunchIntro.getState().done).toBe(true);
  });
});
