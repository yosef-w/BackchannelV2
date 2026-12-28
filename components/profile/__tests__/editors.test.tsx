/**
 * The editor shell and Edit profile's city field:
 *   1. X lets go of the keyboard first, so the open field saves
 *   2. the saved city shows the first time the editor opens
 */
import { act, fireEvent, render } from "@testing-library/react-native";
import React from "react";
import { Keyboard, Text } from "react-native";

jest.mock("@/components/ui/icons", () => {
  const stub = () => null;
  return new Proxy({}, { get: () => stub });
});
jest.mock("@/constants/config", () => ({
  ...jest.requireActual("@/constants/config"),
  GOOGLE_PLACES_API_KEY: "key",
}));

import { EditorScreen } from "../EditorScreen";
import { EditProfileScreen } from "../EditProfileScreen";

it("drops the keyboard before closing", () => {
  jest.useFakeTimers();
  const order: string[] = [];
  jest.spyOn(Keyboard, "isVisible").mockReturnValue(true);
  jest.spyOn(Keyboard, "dismiss").mockImplementation(() => order.push("dismiss"));
  const ui = render(
    <EditorScreen visible title="Edit" onClose={() => order.push("close")}>
      <Text>x</Text>
    </EditorScreen>,
  );
  fireEvent.press(ui.getByLabelText("Close"));
  expect(order).toEqual(["dismiss"]);
  act(() => jest.advanceTimersByTime(100));
  expect(order).toEqual(["dismiss", "close"]);
  jest.useRealTimers();
  jest.restoreAllMocks();
});

it("shows the saved city on the first open", () => {
  const props = {
    onClose: jest.fn(),
    userType: "applicant" as const,
    isFieldMissing: () => false,
    personalMissingCount: 0,
    missingFieldLabels: [],
    firstName: "",
    lastName: "",
    role: "",
    company: "",
    workEmailVerified: false,
    email: "",
    workEmail: "",
    bio: "",
    location: "",
    expertise: [],
    workPreferences: [],
    desiredRoles: [],
    onSaveField: jest.fn(async () => {}),
    onSaveLocation: jest.fn(async () => {}),
    onAddTag: jest.fn(async () => {}),
    onRemoveTag: jest.fn(async () => {}),
    onToggleWorkPreference: jest.fn(async () => {}),
  };
  const ui = render(<EditProfileScreen {...props} visible={false} />);
  ui.rerender(<EditProfileScreen {...props} location="Austin, TX" visible />);
  expect(ui.getByPlaceholderText("e.g., San Francisco").props.value).toBe("Austin, TX");
});
