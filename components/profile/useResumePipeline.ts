import { getExtractedResumeText, uploadAndParseResume } from "@/lib/api";
import { errorText } from "@/lib/apiError";
import { trackResumeReuploaded } from "@/lib/analytics/mixpanel";
import { Sentry } from "@/lib/sentry";
import { useAuthStore } from "@/stores/useAuthStore";
import { useUserProfileStore } from "@/stores/useUserProfileStore";
import * as DocumentPicker from "expo-document-picker";
import { useEffect } from "react";
import { create } from "zustand";
import { classifyKeepingTyped, typedAnswersNow } from "./classifyKeepingTyped";

// Matches the onboarding uploader's cap (ApplicantQuestionnaire.tsx) — this
// screen had no size guard at all, so a résumé too large to realistically
// finish in time could be attempted here even though onboarding would have
// rejected it up front.
const RESUME_MAX_SIZE_BYTES = 10 * 1024 * 1024;

// Generous upper bound on how long the backend could still be legitimately
// working on a résumé request after OUR request has already failed here
// (timed out, or the connection was dropped) — see attemptLateRecovery.
// Reconciled against the backend's own per-call ceilings (extraction ~90s
// read timeout, classify ~60s, both now max_retries=0 so that's a real
// ceiling and not a silent multiple of it — see the backend's
// fix/resume-parse-timeout-race) plus room for upload/CDN/DB overhead.
const REQUEST_CEILING_MS = 130_000;

type ResumeUploadStep = "idle" | "uploading" | "analyzing" | "done" | "error";

interface ResumePipelineState {
  step: ResumeUploadStep;
  fieldsUpdated: string[];
  /** There's a résumé on file. */
  onFile: boolean;
  /** When it was uploaded, if that happened in this session. The server only
   * says when the profile last changed (see `profileChangedAt`). */
  lastUpdated: string | null;
  /** When the applicant's profile last changed at all, so the résumé is at
   * least this old. */
  profileChangedAt: string | null;
  error: string | null;
  elapsedSecs: number;
}

const INITIAL: ResumePipelineState = {
  step: "idle",
  fieldsUpdated: [],
  onFile: false,
  lastUpdated: null,
  profileChangedAt: null,
  error: null,
  elapsedSecs: 0,
};

/**
 * The upload outlives the screen that started it: the Account tab unmounts
 * on blur and the card says "You can leave this screen", so the progress,
 * the result and the date live here. Coming back shows where it got to
 * instead of "Upload résumé" again.
 */
export const useResumePipelineStore = create<ResumePipelineState>(() => INITIAL);
const setPipeline = useResumePipelineStore.setState;

// The upload in flight. Module-level for the same reason as the store.
let controllerInFlight: AbortController | null = null;
let elapsedTimer: ReturnType<typeof setInterval> | null = null;
// Identifies the "current" upload attempt. Bumped whenever a new upload
// starts, the user cancels, or the account changes, so a request from a
// superseded attempt that settles later (see attemptLateRecovery) can tell
// nobody is waiting for it anymore.
let currentAttempt = 0;
// Bumped with the account, so a status request from the last one can't
// put its date on this one.
let session = 0;

/** Stop the elapsed-seconds ticker. */
function stopElapsedTimer() {
  if (elapsedTimer) clearInterval(elapsedTimer);
  elapsedTimer = null;
}

/** Drop the upload in flight and everything known about the last account. */
export function resetResumePipeline() {
  session += 1;
  currentAttempt += 1;
  controllerInFlight?.abort();
  controllerInFlight = null;
  stopElapsedTimer();
  setPipeline(INITIAL, true);
}

// A résumé belongs to one signed-in side: signing out (any way it happens)
// or switching sides ends it.
useAuthStore.subscribe((now, before) => {
  const signedOut = before.isAuthenticated && !now.isAuthenticated;
  const switched = !!before.role && now.role !== before.role;
  if (signedOut || switched) resetResumePipeline();
});

/**
 * The resume upload -> parse -> AI-classify -> refetch pipeline, extracted
 * from ProfileView. ProfileView just renders what this returns.
 */
export function useResumePipeline(userType: "applicant" | "sponsor") {
  const fetchFromBackend = useUserProfileStore(
    (state) => state.fetchFromBackend,
  );
  const {
    step: resumeUploadStep,
    fieldsUpdated: resumeFieldsUpdated,
    onFile: resumeOnFile,
    lastUpdated: resumeLastUpdated,
    profileChangedAt: resumeProfileChangedAt,
    error: resumeUploadError,
    elapsedSecs: resumeElapsedSecs,
  } = useResumePipelineStore();
  const setResumeUploadStep = (step: ResumeUploadStep) => setPipeline({ step });

  // A result that was on screen has been seen: the next visit starts clean.
  // One that lands while the screen is away is still waiting on return.
  useEffect(
    () => () => {
      const { step } = useResumePipelineStore.getState();
      if (step === "done" || step === "error") {
        setPipeline({ step: "idle", error: null });
      }
    },
    [],
  );

  // Load existing resume status on mount (applicant only)
  useEffect(() => {
    if (userType !== "applicant") return;
    console.log(
      "[Resume] 🔍 Fetching existing resume status (GET /api/resume/extracted-text/)...",
    );
    const forSession = session;
    getExtractedResumeText()
      .then((r) => {
        if (forSession !== session) return;
        console.log(
          "[Resume] ✅ Resume status response:",
          JSON.stringify(r, null, 2),
        );
        if (r.extracted_resume_text) {
          setPipeline({ onFile: true, profileChangedAt: r.updated_at });
        }
        if (!r.extracted_resume_text) {
          console.log(
            "[Resume] ℹ️ No resume text on file yet — user hasn't uploaded a resume.",
          );
        } else {
          console.log(
            "[Resume] ℹ️ Existing resume text length:",
            r.extracted_resume_text.length,
            "chars. Last updated:",
            r.updated_at,
          );
        }
      })
      .catch((err) => {
        console.warn("[Resume] ⚠️ Could not fetch resume status:", err);
      });
  }, [userType]);

  // ── Resume helpers ──────────────────────────────────────────────────────────

  /** Cancel an in-progress resume upload/classify and return to idle. */
  const cancelResumeUpload = () => {
    // The user explicitly said stop — even if the abandoned request
    // quietly succeeds server-side later (see attemptLateRecovery), don't
    // surface it as if this cancelled attempt had worked.
    currentAttempt += 1;
    controllerInFlight?.abort();
    controllerInFlight = null;
    stopElapsedTimer();
    setPipeline({ step: "idle", elapsedSecs: 0 });
  };

  const formatRelativeTime = (isoString: string): string => {
    // Normalize to UTC: backends often omit the timezone suffix, causing JS to
    // parse as local time and producing negative diffs for users behind UTC.
    const t = isoString.trim();
    const normalized =
      /Z$/i.test(t) || /[+-]\d{2}:?\d{2}$/.test(t)
        ? isoString
        : `${isoString}Z`;
    const date = new Date(normalized);
    const now = new Date();
    const diffMs = now.getTime() - date.getTime();
    // Guard against clock skew / future timestamps.
    if (diffMs < 0) return "just now";
    const diffMins = Math.floor(diffMs / 60000);
    if (diffMins < 1) return "just now";
    if (diffMins < 60) return `${diffMins}m ago`;
    const diffHours = Math.floor(diffMins / 60);
    if (diffHours < 24) return `${diffHours}h ago`;
    const diffDays = Math.floor(diffHours / 24);
    if (diffDays < 7) return `${diffDays}d ago`;
    return date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  };

  const formatFieldName = (field: string): string =>
    field.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());

  /** The chosen PDF, or null if there's nothing to upload. */
  const pickResume = async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: ["application/pdf"],
        copyToCacheDirectory: true,
      });
      const file = result.canceled ? undefined : result.assets?.[0];
      if (!file) return null;
      if (file.size && file.size > RESUME_MAX_SIZE_BYTES) {
        setPipeline({
          step: "error",
          error: "That résumé is over 10 MB. Please upload a smaller file.",
        });
        return null;
      }
      return file;
    } catch (err) {
      // A double tap: the picker from the first one is already open.
      if (err instanceof Error && /in progress/i.test(err.message)) return null;
      Sentry.captureException(err, { tags: { flow: "resume_pick" } });
      setPipeline({
        step: "error",
        error: "Couldn't open your files. Please try again.",
      });
      return null;
    }
  };

  const handleResumeUpload = async () => {
    // Picked first: opening the picker and backing out must not end an
    // earlier upload that's still being checked on (attemptLateRecovery).
    const pickedIn = session;
    const file = await pickResume();
    if (!file || pickedIn !== session) return;

    // Supersede whatever attempt (if any) is still in flight: stop this
    // hook from reacting to it going forward, and stop listening on its
    // controller. The real request may keep running server-side regardless
    // (aborting a fetch doesn't cancel work already underway on the
    // backend) — that's fine, only the newest attempt should ever drive
    // this screen's UI; a late success from the old one still corrects the
    // store via its own attemptLateRecovery/finishSuccess if it had
    // already gotten far enough to register one.
    currentAttempt += 1;
    const attemptId = currentAttempt;
    const startedIn = session;
    const isCurrent = () => currentAttempt === attemptId;
    controllerInFlight?.abort();

    // Declared here (not inside the try below) so the catch block can
    // still reach whichever of these got set up before the failure —
    // otherwise a failure after `controller`/`attemptLateRecovery` are
    // assigned would have no way to trigger a recovery from the catch.
    let controller: AbortController | null = null;
    let phaseStartedAt = 0;
    let uploadLanded = false;
    let attemptLateRecovery: ((phaseStartedAt: number) => Promise<void>) | null =
      null;

    try {
      console.log("[Resume] 📄 File selected:", {
        name: file.name,
        mimeType: file.mimeType,
        size: file.size,
        uri: file.uri,
      });

      // Their own name and bio, to survive the reading.
      const typed = typedAnswersNow();

      // Fresh abort controller for this upload session
      controller = new AbortController();
      controllerInFlight = controller;
      const activeController = controller;

      // Start elapsed-seconds ticker
      stopElapsedTimer();
      setPipeline({ elapsedSecs: 0 });
      elapsedTimer = setInterval(() => {
        setPipeline((s) => ({ elapsedSecs: s.elapsedSecs + 1 }));
      }, 1000);

      // Wraps any promise with a hard timeout so the UI never spins forever.
      // Losing this race doesn't cancel the underlying request — it's still
      // running when this rejects — see attemptLateRecovery below for what
      // happens to that abandoned result.
      const withTimeout = <T,>(
        promise: Promise<T>,
        ms: number,
        label: string,
      ): Promise<T> =>
        Promise.race([
          promise,
          new Promise<T>((_, reject) =>
            setTimeout(
              () =>
                reject(
                  new Error(
                    `${label} is taking longer than usual. We'll keep checking and update your profile if it finishes.`,
                  ),
                ),
              ms,
            ),
          ),
        ]);

      setPipeline({ step: "uploading", error: null });
      trackResumeReuploaded();

      const form = new FormData();
      form.append("file", {
        uri: file.uri,
        name: file.name,
        type: file.mimeType || "application/pdf",
        // RN FormData file descriptor — see the image upload above.
      } as any);

      // Shared success landing spot for both the normal (in-budget) path
      // and a late recovery. Always refreshes the store — so the cached
      // profile is never left wrong regardless of what this screen is
      // showing — but only touches the step/error/fields UI if a newer
      // attempt hasn't since superseded it (see isCurrent above).
      const finishSuccess = async (fieldsUpdated: string[]) => {
        console.log(
          "[Resume] 🔄 Refreshing profile from backend to reflect AI-updated fields...",
        );
        // Signed out or switched sides meanwhile: this isn't their profile.
        if (session !== startedIn) return;
        await fetchFromBackend();
        console.log("[Resume] ✅ Profile refresh complete.");
        if (!isCurrent()) {
          console.log(
            "[Resume] ℹ️ Attempt superseded — store corrected, but not touching the screen.",
          );
          return;
        }
        stopElapsedTimer();
        controllerInFlight = null;
        setPipeline({
          step: "done",
          fieldsUpdated,
          onFile: true,
          lastUpdated: new Date().toISOString(),
          error: null,
          elapsedSecs: 0,
        });

        const { data: stored } = useUserProfileStore.getState();
        console.log(
          "[Resume] 🖥️ DISPLAY STATE — experiences:",
          stored.professional.experiences.length,
          "education:",
          stored.education.entries.length,
          "skills:",
          stored.skills.length,
        );
      };

      // Called when a phase's outcome is AMBIGUOUS — a client-side timeout,
      // or any other non-definitive failure (e.g. a dropped connection) —
      // as opposed to a fast, backend-confirmed "this file really can't be
      // parsed" answer. In the ambiguous case the backend may well still
      // be working (or may have already finished) when we gave up on it;
      // wait out a generous, elapsed-aware remainder of its realistic
      // worst case, then check whether it actually landed, and if so
      // finish the pipeline from wherever it left off instead of leaving
      // the screen stuck on a stale error for something that succeeded.
      attemptLateRecovery = async (startedAt: number) => {
        const elapsed = Date.now() - startedAt;
        const waitMs = Math.max(15_000, REQUEST_CEILING_MS - elapsed);
        console.log(
          `[Resume] ⏳ Ambiguous failure — rechecking in ${Math.round(waitMs / 1000)}s...`,
        );
        await new Promise((resolve) => setTimeout(resolve, waitMs));
        if (!isCurrent()) return;
        try {
          const status = await getExtractedResumeText();
          if (!status.extracted_resume_text) {
            console.log(
              "[Resume] ℹ️ Late recheck: still no extracted text — this one genuinely didn't land.",
            );
            return;
          }
          // The upload itself failed: only new text means it landed after
          // all. The old résumé's text is still there otherwise, and reading
          // it again would overwrite the profile with old answers.
          if (
            !uploadLanded &&
            (textBefore === undefined ||
              status.extracted_resume_text === textBefore)
          ) {
            console.log("[Resume] ℹ️ Late recheck: still the previous résumé.");
            return;
          }
          // Text is present now (freshly landed, or was already there from
          // before an ambiguous classify-phase failure) — (re-)classify is
          // safe to call again even if an earlier attempt secretly
          // succeeded too, since it just recomputes from the same stored
          // text and overwrites with an equivalent result.
          console.log(
            "[Resume] ✅ Late recheck found extracted text — resuming with classify.",
          );
          await finishSuccess(
            await classifyKeepingTyped(typed, activeController.signal),
          );
        } catch (err) {
          const name = err instanceof Error ? err.name : "";
          if (name === "AbortError") return; // superseded/cancelled meanwhile — expected
          console.warn("[Resume] ❌ Late recovery failed:", err);
          Sentry.captureException(err, {
            tags: { flow: "resume_upload_late_recovery" },
          });
        }
      };

      // What's on file now, to tell the old résumé from the new one if this
      // upload's outcome is unclear. undefined = couldn't tell.
      const textBefore = await getExtractedResumeText().then(
        (r) => r.extracted_resume_text ?? null,
        () => undefined,
      );
      if (!isCurrent()) return;

      phaseStartedAt = Date.now();
      console.log("[Resume] 📤 Uploading to POST /api/upload-and-parse/ ...");
      const parseResult = await withTimeout(
        uploadAndParseResume(form, activeController.signal),
        120_000,
        "Your résumé upload",
      );
      console.log("[Resume] ✅ Upload+parse response:", {
        message: parseResult.message,
        parsing_error: parseResult.parsing_error,
        extracted_text_length: parseResult.extracted_text?.length ?? 0,
      });

      // The backend returns HTTP 201 even when text extraction fails
      // (extracted_text will be null). This is a fast, definitive answer
      // from the backend — not a race — so it's flagged as such and skips
      // the late-recovery path entirely (see the catch block below).
      if (!parseResult.extracted_text) {
        const serverMsg: string | undefined =
          parseResult.parsing_error ?? undefined;
        console.warn(
          "[Resume] ❌ Text extraction failed — extracted_text is null. parsing_error:",
          serverMsg,
        );
        const isServiceError =
          serverMsg?.includes("please try again") ||
          serverMsg?.includes("unavailable") ||
          serverMsg?.includes("configured");
        const err: Error & { resumeDefinitiveFailure?: boolean } = new Error(
          isServiceError
            ? "Your résumé uploaded, but we couldn't read it just now. Please try again in a few minutes."
            : "We couldn't read any text in that PDF. Please try one that isn't a scan or a photo.",
        );
        err.resumeDefinitiveFailure = true;
        throw err;
      }

      uploadLanded = true;
      if (isCurrent()) setPipeline({ step: "analyzing" });
      phaseStartedAt = Date.now();
      console.log("[Resume] 🤖 Calling POST /api/resume/classify/ ...");
      const fieldsUpdated = await withTimeout(
        classifyKeepingTyped(typed, activeController.signal),
        120_000,
        "Reading your résumé",
      );
      console.log("[Resume] ✅ Classify filled:", fieldsUpdated);
      await finishSuccess(fieldsUpdated);
    } catch (err) {
      if (isCurrent()) {
        stopElapsedTimer();
        setPipeline({ elapsedSecs: 0 });
      }
      const errName = err instanceof Error ? err.name : "";
      const errMessage = err instanceof Error ? err.message : "";

      // User pressed Cancel (or a newer attempt superseded this one) —
      // abort silently, return to idle.
      if (errName === "AbortError" || !isCurrent()) {
        console.log("[Resume] ℹ️ Upload cancelled/superseded.");
        if (isCurrent()) {
          controllerInFlight = null;
          setPipeline({ step: "idle" });
        }
        return;
      }

      console.warn(
        "[Resume] ❌ Resume upload pipeline failed:",
        errMessage,
        err,
      );
      // The résumé pipeline (upload → parse → AI classify → refetch) is the
      // applicant onboarding centerpiece and has the most moving parts —
      // failures here should page the dashboard, not just show a toast.
      Sentry.captureException(err, { tags: { flow: "resume_upload" } });
      setPipeline({
        step: "error",
        error: errorText(err, "Upload failed. Please try again."),
      });

      const isDefinitive =
        (err as { resumeDefinitiveFailure?: boolean } | null)
          ?.resumeDefinitiveFailure === true;
      if (!isDefinitive && attemptLateRecovery) {
        // Ambiguous — the backend might still finish this successfully.
        // Fire-and-forget: the recovery itself is responsible for deciding
        // whether it's still relevant by the time it resolves.
        void attemptLateRecovery(phaseStartedAt);
      } else {
        controllerInFlight = null;
      }
    }
  };

  return {
    resumeUploadStep,
    setResumeUploadStep,
    resumeFieldsUpdated,
    resumeOnFile,
    resumeLastUpdated,
    resumeProfileChangedAt,
    resumeUploadError,
    resumeElapsedSecs,
    handleResumeUpload,
    cancelResumeUpload,
    formatRelativeTime,
    formatFieldName,
  };
}
