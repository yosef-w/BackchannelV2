/** Toasts must sit above native Modals, and re-attach for each new one. */
import { act, render } from "@testing-library/react-native";
import React from "react";
import { useToastStore } from "@/stores/useToastStore";
import { AppToast } from "../AppToast";

const mockMounts = jest.fn();
jest.mock("react-native-screens", () => {
  const React = jest.requireActual("react");
  return {
    FullWindowOverlay: ({ children }: { children: React.ReactNode }) => {
      React.useEffect(() => {
        mockMounts();
      }, []);
      return children;
    },
  };
});
jest.mock("react-native-gesture-handler", () => {
  const { View } = jest.requireActual("react-native");
  const pan = { onUpdate: () => pan, onEnd: () => pan };
  return {
    Gesture: { Pan: () => pan },
    GestureDetector: ({ children }: { children: React.ReactNode }) => children,
    GestureHandlerRootView: View,
  };
});
jest.mock("react-native-safe-area-context", () => ({
  useSafeAreaInsets: () => ({ top: 50, bottom: 0, left: 0, right: 0 }),
}));
jest.mock("@/components/ui/icons", () => {
  const stub = () => null;
  return new Proxy({}, { get: () => stub });
});
jest.mock("expo-haptics", () => ({
  impactAsync: jest.fn(() => Promise.resolve()),
  notificationAsync: jest.fn(() => Promise.resolve()),
  ImpactFeedbackStyle: { Light: "light" },
  NotificationFeedbackType: { Success: "success", Error: "error" },
}));

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

it("renders in the window overlay and re-attaches for every new message", () => {
  const { queryByText } = render(<AppToast />);
  expect(mockMounts).not.toHaveBeenCalled();
  act(() => useToastStore.getState().showToast("Couldn't publish.", "error"));
  expect(queryByText("Couldn't publish.")).toBeTruthy();
  expect(mockMounts).toHaveBeenCalledTimes(1);
  act(() => useToastStore.getState().showToast("Saved."));
  expect(queryByText("Saved.")).toBeTruthy();
  expect(mockMounts).toHaveBeenCalledTimes(2);
  act(() => {
    jest.advanceTimersByTime(4000); // auto-dismiss
  });
  act(() => {
    jest.advanceTimersByTime(1000); // exit animation, then unmount
  });
  expect(queryByText("Saved.")).toBeNull();
});
