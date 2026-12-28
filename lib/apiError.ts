// Turns a failed response into an error a person can read. Screens print
// `err.message`, so "Request was throttled. Expected available in 3412
// seconds." or "API Error: 502" must never get that far.

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    /** True when the server gave no sentence of its own, so a screen with a
     * more specific fallback should prefer that. */
    readonly generic: boolean = false,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

/** Too many tries in a row, whichever way the server worded it. */
export function isRateLimited(err: unknown): boolean {
  if (err instanceof ApiError) return err.status === 429;
  return (
    err instanceof Error &&
    /\b429\b|throttled|rate.?limit|too many (tries|requests|attempts)/i.test(err.message)
  );
}

/** "in 43 seconds" is precise and useless; round it to something human. */
export function rateLimitMessage(raw: string): string {
  const seconds = Number(raw.match(/(\d+)\s*second/i)?.[1]);
  const wait = !Number.isFinite(seconds)
    ? "a few minutes"
    : seconds <= 60
      ? "a minute"
      : seconds < 45 * 60
        ? `${Math.ceil(seconds / 60)} minutes`
        : "about an hour";
  return `Too many tries. Please wait ${wait}, then try again.`;
}

/** Whichever message field the server used; DRF field errors are arrays. */
function serverText(rawText: string): string {
  try {
    const data = JSON.parse(rawText);
    for (const v of [data?.error, data?.detail, data?.message]) {
      if (typeof v === "string" && v.trim()) return v.trim();
    }
  } catch {
    // An HTML error page or an empty body.
  }
  return "";
}

/** `raw` is for logs and analytics; `error` is for people. */
export function toApiError(
  status: number,
  rawText: string,
): { raw: string; error: ApiError } {
  const text = serverText(rawText);
  const raw = text || `API Error: ${status}`;
  if (status === 429 && (!text || /throttled/i.test(text))) {
    return { raw, error: new ApiError(rateLimitMessage(text), status) };
  }
  if (!text) {
    return {
      raw,
      error: new ApiError(
        status >= 500
          ? "Something went wrong on our end. Please try again in a moment."
          : "That didn't work. Please try again.",
        status,
        true,
      ),
    };
  }
  return { raw, error: new ApiError(text, status) };
}

/** The server's own sentence when it wrote one, else the caller's. */
export function errorText(err: unknown, fallback: string): string {
  if (err instanceof ApiError && err.generic) return fallback;
  const msg = err instanceof Error ? err.message.trim() : "";
  return !msg || /^API Error/i.test(msg) ? fallback : msg;
}
