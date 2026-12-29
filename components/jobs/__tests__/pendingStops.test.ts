import { AppState } from "react-native";
import { flushPendingStops, holdStop, pendingStops } from "../pendingStops";
import { useToastStore } from "@/stores/useToastStore";

const stop = () => ({ atsJobId: "", restore: jest.fn(), commit: jest.fn() });

beforeEach(() => jest.useFakeTimers());
afterEach(() => {
  pendingStops.clear();
  jest.useRealTimers();
});

it("sends a held stop once: at the end of the window, or on leaving the app", () => {
  const add = jest.spyOn(AppState, "addEventListener");
  const a = stop();
  const b = stop();
  holdStop("a", a, 6000);
  jest.advanceTimersByTime(6000);
  expect(a.commit).toHaveBeenCalledTimes(1);

  holdStop("b", b, 6000);
  useToastStore.getState().showToast("Stopped", "info", { label: "Undo", onPress: () => {} });
  pendingStops.get("b")!.toastSeq = useToastStore.getState().seq;
  const [, onChange] = add.mock.calls[0];
  onChange("inactive");
  expect(b.commit).not.toHaveBeenCalled();
  onChange("background");
  expect(b.commit).toHaveBeenCalledTimes(1);
  expect(pendingStops.size).toBe(0);
  // Its Undo can't do anything any more.
  expect(useToastStore.getState().visible).toBe(false);
  jest.advanceTimersByTime(10000);
  expect(b.commit).toHaveBeenCalledTimes(1);
});

it("leaves another toast alone", () => {
  const a = stop();
  holdStop("a", a, 6000);
  pendingStops.get("a")!.toastSeq = -1;
  useToastStore.getState().showToast("Something else");
  flushPendingStops();
  expect(useToastStore.getState().visible).toBe(true);
});

it("flushing waits for the server's answer, and a failed one doesn't throw", async () => {
  let answered = false;
  holdStop("a", { ...stop(), commit: async () => { await Promise.resolve(); answered = true; } }, 6000);
  holdStop("b", { ...stop(), commit: () => Promise.reject(new Error("offline")) }, 6000);
  await flushPendingStops();
  expect(answered).toBe(true);
});
