/** Leaving the add-a-role flow: work is never dropped without a word. */
import { act, fireEvent, render } from "@testing-library/react-native";
import React from "react";
import { Alert } from "react-native";

jest.mock("@react-native-async-storage/async-storage", () =>
  jest.requireActual("@react-native-async-storage/async-storage/jest/async-storage-mock"),
);
jest.mock("@/components/ui/icons", () => new Proxy({}, { get: () => () => null }));
jest.mock("expo-modules-core", () => ({
  ...jest.requireActual("expo-modules-core"),
  requireOptionalNativeModule: () => null,
}));
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
const mockFetching: { props: any } = { props: null };
jest.mock("../CreateJobFetchingScreen", () => ({
  CreateJobFetchingScreen: (props: any) => {
    mockFetching.props = props;
    return null;
  },
}));

import { useUserProfileStore } from "@/stores/useUserProfileStore";
import type { Job } from "@/types/jobs";
import { EditRoleScreen } from "../../mine/EditRoleScreen";
import { CreateJobFlowScreen } from "../CreateJobFlowScreen";

const LINK = "https://jobs.lever.co/acme/1";
const read = () =>
  act(() =>
    mockFetching.props.onContinue({
      url: LINK,
      rawText: "",
      structured: { title: "PM", company: "Acme", companySource: "posting", description: "Own it." },
    }),
  );

function open() {
  useUserProfileStore.setState((s) => ({
    data: { ...s.data, professional: { ...s.data.professional, company: "Acme" } },
  }));
  const onClose = jest.fn();
  const t = render(
    <CreateJobFlowScreen
      visible
      onClose={onClose}
      isPublishing={false}
      onPublish={jest.fn()}
      published={false}
      onDone={jest.fn()}
    />,
  );
  fireEvent.changeText(t.getByLabelText("Job link"), LINK);
  fireEvent.press(t.getByText("Continue"));
  read();
  return { t, onClose };
}

let alert: jest.SpyInstance;
beforeEach(() => {
  alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
  alert.mockClear();
});

it("closes quietly when nothing was edited", () => {
  const { t, onClose } = open();
  fireEvent.press(t.getByLabelText("Close"));
  expect(alert).not.toHaveBeenCalled();
  expect(onClose).toHaveBeenCalled();
});

it("asks before closing on an edit, and closes only on Discard", () => {
  const { t, onClose } = open();
  fireEvent.changeText(t.getByLabelText("Title, required"), "Lead PM");
  fireEvent.press(t.getByLabelText("Close"));
  expect(onClose).not.toHaveBeenCalled();
  const buttons = alert.mock.calls[0][2];
  buttons.find((b: any) => b.text === "Discard").onPress();
  expect(onClose).toHaveBeenCalled();
});

it("going back and continuing with the same link keeps the edits", () => {
  const { t } = open();
  fireEvent.changeText(t.getByLabelText("Title, required"), "Lead PM");
  fireEvent.press(t.getByLabelText("Back"));
  fireEvent.press(t.getByText("Continue"));
  expect(t.getByDisplayValue("Lead PM")).toBeTruthy();
});

it("editing a posted role: quiet when untouched, asks once something changed", () => {
  const onClose = jest.fn();
  const job = { id: "1", title: "PM", company: "Acme", location: "Austin", type: "Full-time" } as Job;
  const t = render(<EditRoleScreen job={job} isSaving={false} onSave={jest.fn()} onClose={onClose} />);
  fireEvent.press(t.getByLabelText("Close"));
  expect(onClose).toHaveBeenCalledTimes(1);
  fireEvent.changeText(t.getByLabelText("Title"), "Lead PM");
  fireEvent.press(t.getByLabelText("Close"));
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(alert).toHaveBeenCalledTimes(1);
});

it("a newer link is read, even after stepping back while it was loading", () => {
  const { t } = open();
  fireEvent.changeText(t.getByDisplayValue("PM"), "PM edited");
  fireEvent.press(t.getByLabelText("Back"));
  fireEvent.changeText(t.getByLabelText("Job link"), "https://jobs.lever.co/acme/2");
  fireEvent.press(t.getByText("Continue"));
  expect(mockFetching.props.visible).toBe(true);
  act(() => mockFetching.props.onBack());
  fireEvent.press(t.getByText("Continue"));
  expect(mockFetching.props.visible).toBe(true);
  expect(mockFetching.props.url).toContain("/acme/2");
  expect(t.queryByDisplayValue("PM edited")).toBeNull();
});
