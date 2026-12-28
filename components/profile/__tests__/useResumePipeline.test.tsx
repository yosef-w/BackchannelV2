/**
 * The résumé upload outlives the Account tab:
 *   1. leaving mid-upload and coming back shows its progress, then its result
 *   2. signing out drops it, and it can't touch the next account
 */
import { act, renderHook } from "@testing-library/react-native";

jest.mock("@/lib/sentry", () => ({ Sentry: { captureException: jest.fn() } }));
jest.mock("@/lib/analytics/mixpanel", () => ({ trackResumeReuploaded: jest.fn() }));
jest.mock("expo-document-picker", () => ({
  getDocumentAsync: async () =>
    mockCancelPicker
      ? { canceled: true, assets: null }
      : { canceled: false, assets: [{ uri: "file:///cv.pdf", name: "cv.pdf", size: 10 }] },
}));
let mockCancelPicker = false;
let mockChangedAt: string | null = null;
const mockPutBack = jest.fn();
let mockOnFile: string | null = null;
let mockFailUpload: (e: Error) => void = () => {};
const mockClassify = jest.fn(async () => ({
  applicant_fields_updated: ["skills", "resume_data"],
  user_fields_updated: [] as string[],
}));
let mockFinishUpload: (v: unknown) => void = () => {};
jest.mock("@/lib/api", () => ({
  getExtractedResumeText: async () => ({ extracted_resume_text: mockOnFile, updated_at: mockChangedAt, message: "" }),
  uploadAndParseResume: () =>
    new Promise((resolve, reject) => {
      mockFinishUpload = resolve;
      mockFailUpload = reject;
    }),
  classifyResume: () => mockClassify(),
  updateGeneralProfile: (...a: unknown[]) => mockPutBack(...a),
}));
const mockFetchProfile = jest.fn(async () => {});
jest.mock("@/stores/useUserProfileStore", () => {
  const { create } = require("zustand");
  return {
    useUserProfileStore: create(() => ({
      fetchFromBackend: () => mockFetchProfile(),
      data: { personal: { firstName: "Liz", lastName: "Chen" }, professional: { experiences: [], summary: "" }, education: { entries: [] }, skills: [] },
    })),
  };
});
jest.mock("@/stores/useAuthStore", () => {
  const { create } = require("zustand");
  return { useAuthStore: create(() => ({ isAuthenticated: true, role: "Applicant" })) };
});

import { useAuthStore } from "@/stores/useAuthStore";
import { resetResumePipeline, useResumePipeline } from "../useResumePipeline";

const open = () => renderHook(() => useResumePipeline("applicant"));
const start = async (hook: ReturnType<typeof open>) => {
  await act(async () => {
    void hook.result.current.handleResumeUpload();
    await jest.advanceTimersByTimeAsync(10);
  });
};

beforeEach(() => {
  jest.useFakeTimers();
  jest.spyOn(console, "log").mockImplementation(() => {});
  mockFetchProfile.mockClear();
  mockClassify.mockClear();
  mockOnFile = null;
  mockCancelPicker = false;
  mockChangedAt = null;
  mockPutBack.mockReset().mockResolvedValue({});
  useAuthStore.setState({ isAuthenticated: true, role: "Applicant" } as never);
  resetResumePipeline();
});
afterEach(() => {
  resetResumePipeline();
  jest.useRealTimers();
});

it("keeps going, and keeps its place, while the tab is away", async () => {
  const first = open();
  await start(first);
  expect(first.result.current.resumeUploadStep).toBe("uploading");
  first.unmount();

  const second = open();
  expect(second.result.current.resumeUploadStep).toBe("uploading");
  second.unmount();
  await act(async () => {
    mockFinishUpload({ extracted_text: "text", message: "" });
    await jest.advanceTimersByTimeAsync(10);
  });
  const third = open();
  expect(third.result.current.resumeUploadStep).toBe("done");
  expect(third.result.current.resumeLastUpdated).toBeTruthy();
  third.unmount();
  expect(open().result.current.resumeUploadStep).toBe("idle");
});

it("ends with the session", async () => {
  const hook = open();
  await start(hook);
  await act(async () => {
    useAuthStore.setState({ isAuthenticated: false, role: null } as never);
    mockFinishUpload({ extracted_text: "text", message: "" });
    await jest.advanceTimersByTimeAsync(10);
  });
  expect(hook.result.current.resumeUploadStep).toBe("idle");
  expect(hook.result.current.resumeLastUpdated).toBeNull();
  expect(mockFetchProfile).not.toHaveBeenCalled();
});

it.each([
  ["never lands: the old résumé isn't read again", "OLD", 0],
  ["lands late: the new one is read", "NEW", 1],
])("a dropped upload %s", async (_name, laterOnFile, classified) => {
  jest.spyOn(console, "warn").mockImplementation(() => {});
  mockOnFile = "OLD";
  const hook = open();
  await start(hook);
  mockOnFile = laterOnFile;
  await act(async () => {
    mockFailUpload(new Error("dropped"));
    await jest.advanceTimersByTimeAsync(200_000);
  });
  expect(mockClassify).toHaveBeenCalledTimes(classified);
  expect(hook.result.current.resumeUploadStep).toBe(classified ? "done" : "error");
});

it("keeps the name someone typed, and counts only what the résumé filled", async () => {
  mockClassify.mockResolvedValueOnce({
    applicant_fields_updated: ["skills", "resume_data"],
    // The bio was empty, so the résumé's stays.
    user_fields_updated: ["first_name", "last_name", "bio"],
  });
  mockPutBack.mockRejectedValueOnce(new Error("dropped"));
  const hook = open();
  await start(hook);
  await act(async () => {
    mockFinishUpload({ extracted_text: "text", message: "" });
    await jest.advanceTimersByTimeAsync(10);
  });
  expect(mockPutBack).toHaveBeenCalledTimes(2); // tried again
  expect(mockPutBack).toHaveBeenLastCalledWith({ first_name: "Liz", last_name: "Chen" });
  expect(mockPutBack.mock.invocationCallOrder[1]).toBeLessThan(mockFetchProfile.mock.invocationCallOrder[0]);
  expect(hook.result.current.resumeFieldsUpdated).toEqual(["skills", "bio"]);
});

it("knows a résumé is on file without inventing its date", async () => {
  mockOnFile = "text";
  mockChangedAt = "2026-12-27T10:00:00Z"; // the profile's last edit
  const hook = open();
  await act(async () => {
    await jest.advanceTimersByTimeAsync(10);
  });
  expect(hook.result.current.resumeOnFile).toBe(true);
  expect(hook.result.current.resumeLastUpdated).toBeNull();
});

it("keeps checking on a slow upload when the picker is opened and closed", async () => {
  jest.spyOn(console, "warn").mockImplementation(() => {});
  mockOnFile = "OLD";
  const hook = open();
  await start(hook);
  mockOnFile = "NEW";
  await act(async () => {
    mockFailUpload(new Error("dropped"));
    await jest.advanceTimersByTimeAsync(10);
  });
  mockCancelPicker = true;
  await start(hook);
  await act(async () => {
    await jest.advanceTimersByTimeAsync(200_000);
  });
  expect(hook.result.current.resumeUploadStep).toBe("done");
});
