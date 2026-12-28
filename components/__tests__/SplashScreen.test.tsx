/**
 * Welcome screen: the copy and actions, and the hand-off contract with
 * the launch film (it only offers its header when the launch stays here).
 */
import { act, fireEvent, render } from "@testing-library/react-native";
import React from "react";
import { View } from "react-native";
import { SplashScreen } from "../SplashScreen";
import { useLaunchIntro } from "@/lib/launchIntro";

jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 59, bottom: 34, left: 0, right: 0 }),
}));

let measured: [number, number, number, number] = [121.5, 99, 150, 29.9];
beforeAll(() => {
  jest
    .spyOn(View.prototype as unknown as { measureInWindow: (cb: (...a: number[]) => void) => void }, "measureInWindow")
    .mockImplementation(function (cb) {
      cb(...measured);
    });
});

beforeEach(() => {
  useLaunchIntro.setState({ done: false, welcomeHeader: null });
  measured = [121.5, 99, 150, 29.9];
});

describe("SplashScreen", () => {
  it("shows the new copy, in sentence case, and wires both actions", () => {
    const onGetStarted = jest.fn();
    const onSignIn = jest.fn();
    const { getByText, getByLabelText, queryByText } = render(
      <SplashScreen onGetStarted={onGetStarted} onSignIn={onSignIn} />,
    );
    fireEvent.press(getByText("Get connected"));
    fireEvent.press(getByLabelText("Already have an account? Sign in"));
    expect(onGetStarted).toHaveBeenCalledTimes(1);
    expect(onSignIn).toHaveBeenCalledTimes(1);
    expect(queryByText(/Welcome to/)).toBeNull();
    expect(queryByText("Get Connected")).toBeNull();
  });

  it("offers no way in until it knows whether someone is signed in", () => {
    const props = { onGetStarted: jest.fn(), onSignIn: jest.fn() };
    const { getByText, rerender } = render(<SplashScreen {...props} checking />);
    fireEvent.press(getByText("Get connected", { includeHiddenElements: true }));
    expect(props.onGetStarted).not.toHaveBeenCalled();
    rerender(<SplashScreen {...props} />);
    fireEvent.press(getByText("Get connected"));
    expect(props.onGetStarted).toHaveBeenCalledTimes(1);
  });

  it("offers its header to the launch film only when the launch stays here", () => {
    const props = { onGetStarted: jest.fn(), onSignIn: jest.fn() };
    const { rerender } = render(<SplashScreen {...props} />);
    expect(useLaunchIntro.getState().welcomeHeader).toBeNull();
    rerender(<SplashScreen {...props} holdsLaunch />);
    expect(useLaunchIntro.getState().welcomeHeader).toEqual({ x: 121.5, y: 99, w: 150, h: 29.9 });
    rerender(<SplashScreen {...props} holdsLaunch={false} />);
    expect(useLaunchIntro.getState().welcomeHeader).toBeNull();
  });

  it("doesn't offer it once the film is already over, and withdraws it on unmount", () => {
    const props = { onGetStarted: jest.fn(), onSignIn: jest.fn(), holdsLaunch: true };
    useLaunchIntro.setState({ done: true });
    const first = render(<SplashScreen {...props} />);
    expect(useLaunchIntro.getState().welcomeHeader).toBeNull();
    first.unmount();
    act(() => useLaunchIntro.setState({ done: false }));
    const second = render(<SplashScreen {...props} />);
    expect(useLaunchIntro.getState().welcomeHeader).not.toBeNull();
    second.unmount();
    expect(useLaunchIntro.getState().welcomeHeader).toBeNull();
  });
});
