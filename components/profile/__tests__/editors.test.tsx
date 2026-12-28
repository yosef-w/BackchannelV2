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
import { WORK_PREFERENCE_OPTIONS } from "@/constants/profileOptions";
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
  yearsAtCompany: "",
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

it("shows the saved city on the first open", () => {
  const ui = render(<EditProfileScreen {...props} visible={false} />);
  ui.rerender(<EditProfileScreen {...props} location="Austin, TX" visible />);
  expect(ui.getByPlaceholderText("e.g., San Francisco").props.value).toBe("Austin, TX");
});

it("offers every work preference sign-up does, and lets an old one be taken off", async () => {
  const ui = render(
    <EditProfileScreen {...props} workPreferences={["Contract", "Four-day week"]} visible />,
  );
  for (const option of WORK_PREFERENCE_OPTIONS) ui.getByText(option);
  const checked = (name: string) =>
    ui.getByRole("checkbox", { name }).props.accessibilityState.checked;
  expect(checked("Contract")).toBe(true);
  expect(checked("Remote")).toBe(false);
  fireEvent.press(ui.getByText("Four-day week"));
  expect(props.onToggleWorkPreference).toHaveBeenCalledWith("Four-day week");
});

it("lets a sponsor say how long they've been at their company", async () => {
  const ui = render(
    <EditProfileScreen {...props} userType="sponsor" company="Stripe" yearsAtCompany="< 1 year" visible />,
  );
  await act(async () => {
    fireEvent.press(ui.getByText("5+ years"));
  });
  expect(props.onSaveField).toHaveBeenCalledWith("yearsAtCompany", "5+ years");
});

it("lets someone who signed up without a last name add it", async () => {
  const ui = render(
    <EditProfileScreen {...props} firstName="Maya" isFieldMissing={(f) => f === "lastName"} visible />,
  );
  const empty = ui.getByLabelText(/last name/i);
  fireEvent.changeText(empty, "Ortiz");
  await act(async () => {
    fireEvent(empty, "blur");
  });
  expect(props.onSaveField).toHaveBeenCalledWith("lastName", "Ortiz");
});
