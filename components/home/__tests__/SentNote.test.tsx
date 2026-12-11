/**
 * SentNote — the quiet "Interest sent" confirmation:
 *   1. shows the text it's given, nothing when there's no note
 *   2. calls onDone once its time is up, and re-arms for each new note
 */

import { act, render } from "@testing-library/react-native";
import React from "react";
import { SENT_NOTE_MS, SentNote } from "../SentNote";

jest.mock("@/components/ui/icons", () => {
  const stub = () => null;
  return new Proxy({}, { get: () => stub });
});

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

describe("SentNote", () => {
  it("renders nothing without a note", () => {
    const r = render(<SentNote note={null} onDone={() => {}} />);
    expect(r.queryByText(/Interest sent/, { includeHiddenElements: true })).toBeNull();
  });

  it("shows the text and finishes after its time", () => {
    const onDone = jest.fn();
    const r = render(
      <SentNote note={{ id: 1, text: "Interest sent to Priya" }} onDone={onDone} />,
    );
    // Hidden from assistive tech (HomeView announces it instead).
    expect(r.getByText("Interest sent to Priya", { includeHiddenElements: true })).toBeTruthy();
    act(() => jest.advanceTimersByTime(SENT_NOTE_MS - 1));
    expect(onDone).not.toHaveBeenCalled();
    act(() => jest.advanceTimersByTime(1));
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("restarts the clock for a new note", () => {
    const onDone = jest.fn();
    const r = render(<SentNote note={{ id: 1, text: "Interest sent to Priya" }} onDone={onDone} />);
    act(() => jest.advanceTimersByTime(SENT_NOTE_MS - 200));
    r.rerender(<SentNote note={{ id: 2, text: "Interest sent to Marcus" }} onDone={onDone} />);
    act(() => jest.advanceTimersByTime(SENT_NOTE_MS - 1));
    expect(onDone).not.toHaveBeenCalled();
    act(() => jest.advanceTimersByTime(1));
    expect(onDone).toHaveBeenCalledTimes(1);
  });
});
