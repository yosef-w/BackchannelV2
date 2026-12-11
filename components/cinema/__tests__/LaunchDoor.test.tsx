/**
 * LaunchDoor smoke tests: the cold-start overlay renders over the app and
 * can never be left covering it.
 */
import { act, fireEvent, render } from "@testing-library/react-native";
import React from "react";
import { LaunchDoor } from "../LaunchDoor";
import { useLaunchIntro } from "@/lib/launchIntro";
import { markFullFilmPlayed, resolveLaunchMode } from "@/lib/launchMode";

jest.mock("@/lib/launchMode", () => ({
  resolveLaunchMode: jest.fn(() => Promise.resolve("short")),
  markFullFilmPlayed: jest.fn(),
}));
const mockedResolve = resolveLaunchMode as jest.Mock;

jest.mock("expo-haptics", () => ({
  impactAsync: jest.fn(() => Promise.resolve()),
  notificationAsync: jest.fn(() => Promise.resolve()),
  ImpactFeedbackStyle: { Light: "light", Medium: "medium", Heavy: "heavy" },
  NotificationFeedbackType: { Success: "success" },
}));

beforeEach(() => {
  jest.useFakeTimers();
  mockedResolve.mockImplementation(() => Promise.resolve("short"));
  (markFullFilmPlayed as jest.Mock).mockClear();
  useLaunchIntro.setState({ done: false, welcomeHeader: null });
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
      jest.advanceTimersByTime(7000);
    });
    expect(useLaunchIntro.getState().done).toBe(true);
    expect(queryByLabelText("BackChannel")).toBeNull();
  });

  it("does not re-appear once done (one play per launch)", () => {
    useLaunchIntro.setState({ done: true });
    const { queryByLabelText } = render(<LaunchDoor />);
    expect(queryByLabelText("BackChannel")).toBeNull();
  });

  it("marks the full film as seen only when the full cut plays", async () => {
    mockedResolve.mockImplementation(() => Promise.resolve("full"));
    render(<LaunchDoor />);
    await act(async () => {});
    expect(markFullFilmPlayed).toHaveBeenCalledTimes(1);
  });

  it("does not mark the full film as seen on the short cut", async () => {
    render(<LaunchDoor />);
    await act(async () => {});
    expect(markFullFilmPlayed).not.toHaveBeenCalled();
  });

  it("fades straight out on a notification or link launch", async () => {
    mockedResolve.mockImplementation(() => Promise.resolve("skip"));
    render(<LaunchDoor />);
    await act(async () => {});
    act(() => {
      jest.advanceTimersByTime(1000);
    });
    expect(useLaunchIntro.getState().done).toBe(true);
    expect(markFullFilmPlayed).not.toHaveBeenCalled();
  });

  it("hands off into the welcome header and still clears itself", async () => {
    useLaunchIntro.setState({ welcomeHeader: { x: 121, y: 99, w: 150, h: 30 } });
    mockedResolve.mockImplementation(() => Promise.resolve("full"));
    const { queryByLabelText } = render(<LaunchDoor />);
    await act(async () => {});
    act(() => {
      jest.advanceTimersByTime(4500);
    });
    expect(useLaunchIntro.getState().done).toBe(true);
    expect(queryByLabelText("BackChannel")).toBeNull();
  });

  it("accepts a tap to skip without throwing", () => {
    const { getByLabelText } = render(<LaunchDoor />);
    fireEvent.press(getByLabelText("BackChannel"));
    act(() => {
      jest.advanceTimersByTime(7000);
    });
    expect(useLaunchIntro.getState().done).toBe(true);
  });
});
