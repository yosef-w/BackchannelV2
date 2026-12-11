/**
 * Brand moments: the door pieces render, the arrival hook fires only on
 * empty → content, and the global moments (Hired, sign-up passage) show
 * and clear themselves.
 */
import { act, fireEvent, render, renderHook } from "@testing-library/react-native";
import React from "react";
import { DoorMark, doorForStage, doorOpenAt } from "../DoorMark";
import { SignedDoor } from "../DoorThreshold";
import { ReferralStageBar } from "@/components/referrals/ReferralStageBar";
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

describe("doorForStage", () => {
  it("opens a little per stage and fully only at the last", () => {
    const levels = [0, 1, 2, 3, 4, 5].map((i) => doorForStage(i, 6) as number);
    expect(levels[0]).toBeCloseTo(0.12);
    expect(levels[5]).toBe(1);
    for (let i = 1; i < levels.length; i++) expect(levels[i]).toBeGreaterThan(levels[i - 1]);
    expect(levels.slice(0, 5).every((l) => l < 1)).toBe(true);
  });
  it("has no door when nothing is chosen or the referral ended", () => {
    expect(doorForStage(null, 6)).toBeNull();
    expect(doorForStage(-1, 6)).toBeNull();
  });
});

describe("level and shut doors", () => {
  it("render", () => {
    const { toJSON } = render(
      <>
        <DoorMark size={14} color="#000" mode="level" level={0.5} />
        <DoorMark size={24} color="#fff" mode="shut" delayMs={450} />
      </>,
    );
    expect(toJSON()).toBeTruthy();
  });
  it("the status strip shows a door unless the referral ended", () => {
    const live = render(
      <ReferralStageBar stage={{ step: 2, tone: "on", label: "Interviewing" } as never} variant="full" />,
    );
    expect(live.toJSON()).toBeTruthy();
    const ended = render(
      <ReferralStageBar stage={{ step: 2, tone: "off", label: "Didn't move forward" } as never} variant="full" />,
    );
    expect(ended.toJSON()).toBeTruthy();
  });
});

describe("Signed door", () => {
  it("hands off to the receipt by itself", () => {
    const onDone = jest.fn();
    render(<SignedDoor onDone={onDone} />);
    act(() => {
      jest.advanceTimersByTime(4000);
    });
    expect(onDone).toHaveBeenCalledTimes(1);
  });
  it("can be tapped through, once", () => {
    const onDone = jest.fn();
    const { getByLabelText } = render(<SignedDoor onDone={onDone} />);
    fireEvent.press(getByLabelText("Referral sent. Tap to continue."));
    act(() => {
      jest.advanceTimersByTime(4000);
    });
    expect(onDone).toHaveBeenCalledTimes(1);
  });
});
