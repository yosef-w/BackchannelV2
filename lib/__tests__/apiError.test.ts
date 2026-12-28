import { errorText, isRateLimited, toApiError } from "../apiError";

describe("toApiError", () => {
  it("rewords the framework's throttle text and keeps the original for logs", () => {
    const body = JSON.stringify({ detail: "Request was throttled. Expected available in 3412 seconds." });
    const { raw, error } = toApiError(429, body);
    expect(error.message).toBe("Too many tries. Please wait about an hour, then try again.");
    expect(raw).toMatch(/throttled/);
    expect(isRateLimited(error)).toBe(true);
  });

  it("keeps a sentence the server wrote for people", () => {
    const { error } = toApiError(400, JSON.stringify({ error: "That email is already in use." }));
    expect(error.message).toBe("That email is already in use.");
    expect(errorText(error, "fallback")).toBe("That email is already in use.");
  });

  it("never shows a status code or an HTML page", () => {
    const { raw, error } = toApiError(502, "<html>Bad gateway</html>");
    expect(raw).toBe("API Error: 502");
    expect(error.message).not.toMatch(/502|html/);
    expect(errorText(error, "Couldn't save.")).toBe("Couldn't save.");
  });
});
