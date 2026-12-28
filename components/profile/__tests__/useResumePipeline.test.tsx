/**
 * The résumé upload outlives the Account tab:
 *   1. leaving mid-upload and coming back shows its progress, then its result
 *   2. signing out drops it, and it can't touch the next account
 */
import { act, renderHook } from "@testing-library/react-native";

jest.mock("@/lib/sentry", () => ({ Sentry: { captureException: jest.fn() } }));
jest.mock("@/lib/analytics/mixpanel", () => ({ trackResumeReuploaded: jest.fn() }));
jest.mock("expo-document-picker", () => ({
  getDocumentAsync: async () => ({ canceled: false, assets: [{ uri: "file:///cv.pdf", name: "cv.pdf", size: 10 }] }),
}));
let mockOnFile: string | null = null;
let mockFailUpload: (e: Error) => void = () => {};
const mockClassify = jest.fn(async () => ({ applicant_fields_updated: ["skills"], user_fields_updated: [] }));
let mockFinishUpload: (v: unknown) => void = () => {};
jest.mock("@/lib/api", () => ({
  getExtractedResumeText: async () => ({ extracted_resume_text: mockOnFile, updated_at: null, message: "" }),
  uploadAndParseResume: () =>
    new Promise((resolve, reject) => {
      mockFinishUpload = resolve;
      mockFailUpload = reject;
    }),
  classifyResume: () => mockClassify(),
}));
const mockFetchProfile = jest.fn(async () => {});
jest.mock("@/stores/useUserProfileStore", () => {
  const { create } = require("zustand");
  return {
    useUserProfileStore: create(() => ({
      fetchFromBackend: () => mockFetchProfile(),
      data: { professional: { experiences: [] }, education: { entries: [] }, skills: [] },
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
