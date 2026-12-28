// One request function for the API client: JSON goes through fetch, file
// uploads go through XMLHttpRequest.
//
// Expo replaces the global fetch with expo/fetch, which throws
// "Unsupported FormDataPart implementation" on React Native's
// `{ uri, name, type }` file parts before anything is sent. That silently
// broke every photo and résumé upload. XMLHttpRequest is React Native's own
// networking and streams those parts from disk, so uploads use it.

/** The slice of Response the API client reads. */
export type RequestResult = Pick<Response, "ok" | "status" | "text" | "json">;

function abortError(): Error {
  const err = new Error("Aborted");
  err.name = "AbortError";
  return err;
}

function xhrRequest(url: string, config: RequestInit): Promise<RequestResult> {
  return new Promise((resolve, reject) => {
    const { signal } = config;
    if (signal?.aborted) {
      reject(abortError());
      return;
    }
    const xhr = new XMLHttpRequest();
    const onAbort = () => xhr.abort();
    const settle = (finish: () => void) => {
      signal?.removeEventListener("abort", onAbort);
      finish();
    };

    xhr.onload = () =>
      settle(() => {
        const body = xhr.responseText ?? "";
        resolve({
          ok: xhr.status >= 200 && xhr.status < 300,
          status: xhr.status,
          text: async () => body,
          json: async () => JSON.parse(body),
        });
      });
    xhr.onerror = () =>
      settle(() => reject(new TypeError("Network request failed")));
    xhr.ontimeout = xhr.onerror;
    xhr.onabort = () => settle(() => reject(abortError()));
    signal?.addEventListener("abort", onAbort);

    xhr.open(config.method ?? "POST", url);
    // No Content-Type here: the native layer adds it with the boundary.
    for (const [name, value] of Object.entries(
      (config.headers ?? {}) as Record<string, string>,
    )) {
      xhr.setRequestHeader(name, value);
    }
    xhr.send(config.body as FormData);
  });
}

export function sendRequest(
  url: string,
  config: RequestInit,
): Promise<RequestResult> {
  return config.body instanceof FormData
    ? xhrRequest(url, config)
    : fetch(url, config);
}

/**
 * Screens print `err.message`, so a dropped connection has to read like a
 * sentence, not "fetch failed: The Internet connection appears to be
 * offline." A cancellation the caller asked for passes through untouched.
 */
export function toFriendlyNetworkError(
  err: unknown,
  timedOut: boolean,
): unknown {
  if (err instanceof Error && err.name === "AbortError" && !timedOut) {
    return err;
  }
  const friendly = new Error(
    timedOut
      ? "That took too long. Check your connection and try again."
      : "You're offline or the connection dropped. Check it and try again.",
  ) as Error & { cause?: unknown };
  friendly.name = "NetworkError";
  friendly.cause = err;
  return friendly;
}
