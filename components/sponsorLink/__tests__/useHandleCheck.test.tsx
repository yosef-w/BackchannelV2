import { act, renderHook } from "@testing-library/react-native";
import { ApiError } from "@/lib/api";

jest.mock("@/lib/analytics/mixpanel", () => ({ trackApiError: jest.fn() }));
const mockCheck = jest.fn();
jest.mock("@/lib/sponsorLinks", () => ({
  ...jest.requireActual("@/lib/sponsorLinks"),
  checkHandle: (h: string, signal?: AbortSignal) => mockCheck(h, signal),
}));

import { HANDLE_DEBOUNCE_MS, cleanHandleInput, useHandleCheck } from "../useHandleCheck";

beforeEach(() => {
  jest.useFakeTimers();
  mockCheck.mockReset();
});
afterEach(() => jest.useRealTimers());

async function settle(ms = HANDLE_DEBOUNCE_MS) {
  await act(async () => {
    jest.advanceTimersByTime(ms);
  });
  await act(async () => {});
}

describe("cleanHandleInput", () => {
  it("normalizes as they type", () => {
    expect(cleanHandleInput("Yosef W")).toBe("yosef-w");
    expect(cleanHandleInput("yosef_w.design")).toBe("yosef-w-design");
    expect(cleanHandleInput("--yo$$sef---w")).toBe("yosef-w");
    expect(cleanHandleInput("Émile")).toBe("mile");
    expect(cleanHandleInput("yosef-")).toBe("yosef-"); // mid-word: kept
    expect(cleanHandleInput("a".repeat(40))).toHaveLength(30);
  });
});

describe("useHandleCheck", () => {
  it("is quiet for the current handle and asks nothing", async () => {
    const { result } = renderHook(() => useHandleCheck("yosef", "yosef"));
    await settle();
    expect(result.current.check).toEqual({ kind: "same" });
    expect(mockCheck).not.toHaveBeenCalled();
  });

  it("waits for a pause, then asks once with the latest text", async () => {
    mockCheck.mockResolvedValue({ available: true, code: null, suggestion: null });
    const { result, rerender } = renderHook(({ d }: { d: string }) => useHandleCheck(d, "yosef"), {
      initialProps: { d: "y" },
    });
    expect(result.current.check.kind).toBe("pending");
    rerender({ d: "yo" });
    await settle(HANDLE_DEBOUNCE_MS - 50);
    rerender({ d: "yosef-wolday" });
    expect(mockCheck).not.toHaveBeenCalled();
    await settle();
    expect(mockCheck).toHaveBeenCalledTimes(1);
    expect(mockCheck.mock.calls[0][0]).toBe("yosef-wolday");
    expect(result.current.check).toEqual({ kind: "available" });
  });

  it("aborts an older question when they keep typing", async () => {
    let resolveFirst: (v: unknown) => void = () => {};
    mockCheck
      .mockImplementationOnce(() => new Promise((r) => (resolveFirst = r)))
      .mockResolvedValueOnce({ available: false, code: "handle_taken", suggestion: "maya-c2" });
    const { result, rerender } = renderHook(({ d }: { d: string }) => useHandleCheck(d, "yosef"), {
      initialProps: { d: "maya" },
    });
    await settle();
    const firstSignal = mockCheck.mock.calls[0][1] as AbortSignal;
    rerender({ d: "maya-c" });
    expect(firstSignal.aborted).toBe(true);
    await settle();
    // The stale answer lands late and is ignored.
    await act(async () => resolveFirst({ available: true, code: null, suggestion: null }));
    expect(result.current.check).toEqual({
      kind: "unavailable",
      message: "That one's taken.",
      suggestion: "maya-c2",
    });
  });

  it("says format problems after the pause, without asking the server", async () => {
    const { result } = renderHook(() => useHandleCheck("yo", "yosef"));
    expect(result.current.check.kind).toBe("pending");
    await settle();
    expect(result.current.check).toEqual({ kind: "invalid", message: "At least 3 characters." });
    expect(mockCheck).not.toHaveBeenCalled();
  });

  it("reserved words and the server's 400 codes read as reasons", async () => {
    mockCheck.mockRejectedValueOnce(new ApiError("Reserved", 400, "handle_reserved"));
    const { result } = renderHook(() => useHandleCheck("admin", "yosef"));
    await settle();
    expect(result.current.check).toEqual({
      kind: "unavailable",
      message: "That one's reserved.",
      suggestion: null,
    });
  });

  it("a failed check can be retried", async () => {
    mockCheck
      .mockRejectedValueOnce(new ApiError("Slow down", 429))
      .mockResolvedValueOnce({ available: true, code: null, suggestion: null });
    const { result } = renderHook(() => useHandleCheck("yosef-w", "yosef"));
    await settle();
    expect(result.current.check).toEqual({ kind: "error" });
    act(() => result.current.retry());
    await settle();
    expect(result.current.check).toEqual({ kind: "available" });
  });
});
