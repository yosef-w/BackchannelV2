/**
 * Brand moments: the door pieces render, the arrival hook fires only on
 * empty → content, and the global moments (Hired, sign-up passage) show
 * and clear themselves.
 */
import { act, fireEvent, render, renderHook } from "@testing-library/react-native";
import React from "react";
import { doorOpenAt } from "../DoorMark";
import { DoorLoader, DoorPop, EmptyDoorState } from "../DoorPieces";
import { HiredMomentHost, hiredLine } from "../HiredMoment";
import { DoorPassageHost } from "../DoorPassage";
import { ARRIVAL_MS, useDoorArrival, type ShownState } from "../useDoorArrival";
import { useBrandMoments } from "@/lib/brandMoments";

jest.mock("@/components/ui/icons", () => {
  const stub = () => null;
  return new Proxy({}, { get: () => stub });
});
jest.mock("@/lib/launchMode", () => ({
  resolveLaunchMode: jest.fn(() => Promise.resolve("short")),
  markFullFilmPlayed: jest.fn(),
}));

jest.mock("expo-haptics", () => ({
  impactAsync: jest.fn(() => Promise.resolve()),
  notificationAsync: jest.fn(() => Promise.resolve()),
  selectionAsync: jest.fn(() => Promise.resolve()),
  ImpactFeedbackStyle: { Light: "light", Medium: "medium", Heavy: "heavy" },
  NotificationFeedbackType: { Success: "success" },
}));

beforeEach(() => {
  jest.useFakeTimers();
  useBrandMoments.setState({ hired: null, passage: false });
});
afterEach(() => jest.useRealTimers());

describe("doorOpenAt", () => {
  it("starts sealed and comes to rest open", () => {
    expect(doorOpenAt(0)).toBe(0);
    expect(doorOpenAt(1)).toBe(1);
    expect(doorOpenAt(0.1)).toBeGreaterThan(0);
    expect(doorOpenAt(0.1)).toBeLessThan(0.05); // still just the crack
  });
});

describe("door pieces", () => {
  it("render", () => {
    const { getByText, getByLabelText } = render(
      <>
        <DoorPop />
        <DoorLoader label="Loading profile" />
        <EmptyDoorState title="No conversations yet." body="They start here." />
      </>,
    );
    expect(getByLabelText("Loading profile")).toBeTruthy();
    expect(getByText("No conversations yet.")).toBeTruthy();
  });
});

describe("useDoorArrival", () => {
  it("opens only when content replaces a visible empty state", () => {
    const { result, rerender } = renderHook(({ s }: { s: ShownState }) => useDoorArrival(s), {
      initialProps: { s: "other" as ShownState },
    });
    rerender({ s: "content" });
    expect(result.current).toBe(false); // first load: no empty state was shown
    rerender({ s: "empty" });
    rerender({ s: "other" }); // a refresh in between doesn't break the chain
    rerender({ s: "content" });
    expect(result.current).toBe(true);
    act(() => {
      jest.advanceTimersByTime(ARRIVAL_MS + 10);
    });
    expect(result.current).toBe(false);
  });
});

describe("Hired moment", () => {
  it("builds its line from whatever it has", () => {
    expect(hiredLine({ role: "Designer", company: "Northwind", sponsorFirstName: null })).toBe(
      "Designer at Northwind.",
    );
    expect(hiredLine({ role: null, company: "Northwind", sponsorFirstName: null })).toBe(
      "At Northwind.",
    );
    expect(hiredLine({ role: null, company: null, sponsorFirstName: null })).toBeNull();
  });

  it("shows when set and clears on Done", () => {
    const { getByText, queryByText } = render(<HiredMomentHost />);
    expect(queryByText("You're hired.")).toBeNull();
    act(() =>
      useBrandMoments
        .getState()
        .showHired({ role: "Designer", company: "Northwind", sponsorFirstName: "Maya" }),
    );
    expect(getByText("You're hired.")).toBeTruthy();
    expect(getByText("Designer at Northwind.")).toBeTruthy();
    fireEvent.press(getByText("Done"));
    expect(useBrandMoments.getState().hired).toBeNull();
  });
});

describe("Door passage", () => {
  it("covers the swap, then clears itself", () => {
    const { getByLabelText, queryByLabelText } = render(<DoorPassageHost />);
    expect(queryByLabelText(/Entering BackChannel/)).toBeNull();
    act(() => useBrandMoments.getState().startPassage());
    expect(getByLabelText(/Entering BackChannel/)).toBeTruthy();
    act(() => {
      jest.advanceTimersByTime(4000);
    });
    expect(useBrandMoments.getState().passage).toBe(false);
  });
});
