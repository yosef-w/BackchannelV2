import { act, fireEvent, render } from "@testing-library/react-native";
import React from "react";

jest.mock("@react-native-async-storage/async-storage", () =>
  jest.requireActual("@react-native-async-storage/async-storage/jest/async-storage-mock"),
);
jest.mock("@/components/ui/icons", () => new Proxy({}, { get: () => () => null }));
jest.mock("expo-blur", () => ({ BlurView: jest.requireActual("react-native").View }));
jest.mock("@/components/brand/DoorPieces", () => ({ DoorPop: () => null }));
jest.mock("@/components/ui/DismissibleSheet", () => {
  const { View, ScrollView } = jest.requireActual("react-native");
  return {
    DismissibleSheet: ({ children }: { children: React.ReactNode }) => <View>{children}</View>,
    SheetScrollView: ScrollView,
  };
});
jest.mock("@/lib/analytics/mixpanel", () => new Proxy({}, { get: () => () => {} }));
jest.mock("@/lib/auth-api", () => ({
  authApi: { updateWorkEmail: jest.fn(async () => {}), sendWorkEmailVerification: jest.fn(async () => {}) },
}));

import { authApi } from "@/lib/auth-api";
import { useUserProfileStore } from "@/stores/useUserProfileStore";
import { WorkEmailVerificationModal } from "../WorkEmailVerificationModal";

const show = (workEmail: string) => {
  useUserProfileStore.setState((s) => ({
    pendingWorkEmail: null,
    data: { ...s.data, personal: { ...s.data.personal, workEmail } },
    setPendingWorkEmail: async (e: string | null) => useUserProfileStore.setState({ pendingWorkEmail: e }),
    updatePersonal: async () => {},
  }));
  return render(<WorkEmailVerificationModal visible onClose={() => {}} onTesterBypass={() => {}} />);
};

it("with no address on file, asks for one instead of pretending mail was sent", async () => {
  const t = show("");
  expect(t.queryByText("Open mail")).toBeNull();
  expect(t.queryByText("I've verified it")).toBeNull();
  expect(t.queryByText("Resend email")).toBeNull();
  fireEvent.changeText(t.getByLabelText("Work email"), "ana@acme.com");
  await act(async () => fireEvent.press(t.getByText("Send link")));
  expect(authApi.sendWorkEmailVerification).toHaveBeenCalledWith("ana@acme.com");
  expect(t.getByText("Open mail")).toBeTruthy();
  expect(t.getByText(/Sent! Check ana@acme.com/)).toBeTruthy();
});

it("shows a bad address's error while editing, with the other buttons out of the way", () => {
  const t = show("ana@acme.com");
  expect(t.getByText("Open mail")).toBeTruthy();
  fireEvent.press(t.getByText("Wrong email? Update it"));
  expect(t.queryByText("Open mail")).toBeNull();
  fireEvent.changeText(t.getByLabelText("Work email"), "nope");
  fireEvent.press(t.getByText("Save and resend"));
  expect(t.getByText("That doesn't look like a valid email.")).toBeTruthy();
});
