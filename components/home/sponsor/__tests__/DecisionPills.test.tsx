/**
 * DecisionPills — the split decide control (glass Pass circle, ink accept pill):
 *   1. the accept verb renders in sentence case; Pass is a glyph with a label
 *      for assistive tech, and only shows its word when the two stack
 *   2. each control calls its own handler, with its haptic
 *   3. disabled blocks both
 */

import { fireEvent, render } from "@testing-library/react-native";
import * as Haptics from "expo-haptics";
import React from "react";
import { shouldStackForFontScale } from "@/lib/responsive";
import { DecisionPills } from "../DecisionPills";

// Drive the stacked (accessibility text size) layout directly.
jest.mock("@/lib/responsive", () => ({
  ...jest.requireActual("@/lib/responsive"),
  shouldStackForFontScale: jest.fn(() => false),
}));
const stackMock = shouldStackForFontScale as jest.Mock;

// lucide ships ES modules Jest can't parse; the icons add nothing here.
jest.mock("@/components/ui/icons", () => {
  const stub = () => null;
  return new Proxy({}, { get: () => stub });
});

jest.mock("expo-haptics", () => ({
  impactAsync: jest.fn(async () => {}),
  ImpactFeedbackStyle: { Light: "light", Medium: "medium" },
}));

function setup(disabled = false) {
  const onPass = jest.fn();
  const onAccept = jest.fn();
  const r = render(
    <DecisionPills
      acceptLabel="Connect"
      onPass={onPass}
      onAccept={onAccept}
      passAccessibilityLabel="Pass on Priya"
      acceptAccessibilityLabel="Connect with Priya"
      disabled={disabled}
    />,
  );
  return { r, onPass, onAccept };
}

beforeEach(() => {
  jest.clearAllMocks();
  stackMock.mockReturnValue(false);
});

describe("DecisionPills", () => {
  it("renders the accept verb in sentence case and Pass as a glyph", () => {
    const { r } = setup();
    expect(r.getByText("Connect")).toBeTruthy();
    expect(r.queryByText("CONNECT")).toBeNull();
    expect(r.queryByText("Pass")).toBeNull();
    expect(r.getByLabelText("Pass on Priya")).toBeTruthy();
  });

  it("spells Pass out when the controls stack at accessibility sizes", () => {
    stackMock.mockReturnValue(true);
    const { r } = setup();
    expect(r.getByText("Pass")).toBeTruthy();
    expect(r.getByText("Connect")).toBeTruthy();
  });

  it("pass calls onPass with a light haptic only", () => {
    const { r, onPass, onAccept } = setup();
    fireEvent.press(r.getByLabelText("Pass on Priya"));
    expect(onPass).toHaveBeenCalledTimes(1);
    expect(onAccept).not.toHaveBeenCalled();
    expect(Haptics.impactAsync).toHaveBeenCalledWith("light");
  });

  it("connect calls onAccept with a medium haptic only", () => {
    const { r, onPass, onAccept } = setup();
    fireEvent.press(r.getByLabelText("Connect with Priya"));
    expect(onAccept).toHaveBeenCalledTimes(1);
    expect(onPass).not.toHaveBeenCalled();
    expect(Haptics.impactAsync).toHaveBeenCalledWith("medium");
  });

  it("does nothing while disabled", () => {
    const { r, onPass, onAccept } = setup(true);
    fireEvent.press(r.getByLabelText("Pass on Priya"));
    fireEvent.press(r.getByLabelText("Connect with Priya"));
    expect(onPass).not.toHaveBeenCalled();
    expect(onAccept).not.toHaveBeenCalled();
  });
});
