/**
 * Contract tests for the auth store — token persistence, cold-start
 * hydration, and the silent-refresh path the ApiClient depends on:
 *   1. setAuthTokens persists to SecureStore; role is preserved when omitted
 *      (silent refreshes must not wipe the stored role)
 *   2. clearAuth wipes both storage and state
 *   3. loadTokens: absent → unauthenticated; valid → authenticated;
 *      expired-but-refreshable → refreshed before isAuthenticated flips
 *   4. refreshAccessToken: success stores the rotated refresh token (the
 *      backend blacklists the old one); only a genuine
 *      401/403 (the refresh token itself rejected) clears auth. Everything
 *      else that can fail here — a network error, a 5xx, a malformed 200 —
 *      fails just that attempt and deliberately leaves auth intact, since
 *      none of those are proof the session is actually invalid.
 */

jest.mock("expo-secure-store", () => {
  const mockStorage = new Map<string, string>();
  return {
    setItemAsync: jest.fn(async (k: string, v: string) => {
      mockStorage.set(k, v);
    }),
    getItemAsync: jest.fn(async (k: string) => mockStorage.get(k) ?? null),
    deleteItemAsync: jest.fn(async (k: string) => {
      mockStorage.delete(k);
    }),
    __storage: mockStorage,
  };
});

import * as SecureStore from "expo-secure-store";
import { useAuthStore, whileSwappingTokens } from "../useAuthStore";

const secureStorage = (SecureStore as unknown as { __storage: Map<string, string> })
  .__storage;

const fetchMock = jest.fn();
global.fetch = fetchMock as unknown as typeof fetch;

/** Build a syntactically valid JWT whose exp claim is `inSeconds` from now. */
function makeJwt(inSeconds: number): string {
  const payload = Buffer.from(
    JSON.stringify({ exp: Math.floor(Date.now() / 1000) + inSeconds }),
  ).toString("base64");
  return `header.${payload}.sig`;
}

const store = () => useAuthStore.getState();

beforeEach(() => {
  jest.clearAllMocks();
  secureStorage.clear();
  useAuthStore.setState({
    accessToken: null,
    refreshToken: null,
    role: null,
    deviceToken: null,
    isAuthenticated: false,
    isLoading: true,
  });
});

describe("setAuthTokens", () => {
  it("persists tokens + role and flips isAuthenticated", async () => {
    await store().setAuthTokens("acc-1", "ref-1", "Applicant");
    expect(secureStorage.get("access_token")).toBe("acc-1");
    expect(secureStorage.get("refresh_token")).toBe("ref-1");
    expect(secureStorage.get("user_role")).toBe("Applicant");
    expect(store().isAuthenticated).toBe(true);
    expect(store().role).toBe("Applicant");
  });

  it("preserves the stored role when called without one (silent refresh)", async () => {
    await store().setAuthTokens("acc-1", "ref-1", "Sponsor");
    await store().setAuthTokens("acc-2", "ref-1"); // refresh: no role arg
    expect(store().role).toBe("Sponsor");
    expect(secureStorage.get("user_role")).toBe("Sponsor");
    expect(store().accessToken).toBe("acc-2");
  });
});

describe("setRole", () => {
  it("persists a role attached after the fact (SSO sign-up completing onboarding)", async () => {
    // An SSO sign-up stores tokens with NO role; the role only arrives from
    // the complete-onboarding response and must survive a cold start.
    await store().setAuthTokens("acc-1", "ref-1");
    expect(store().role).toBeNull();
    expect(secureStorage.has("user_role")).toBe(false);

    await store().setRole("Sponsor");
    expect(store().role).toBe("Sponsor");
    expect(secureStorage.get("user_role")).toBe("Sponsor");
    expect(store().isAuthenticated).toBe(true);
  });
});

describe("clearAuth", () => {
  it("wipes SecureStore and resets state", async () => {
    await store().setAuthTokens("acc-1", "ref-1", "Applicant");
    store().setDeviceToken("push-token");
    await store().clearAuth();

    expect(secureStorage.size).toBe(0);
    expect(store()).toMatchObject({
      accessToken: null,
      refreshToken: null,
      role: null,
      deviceToken: null,
      isAuthenticated: false,
    });
  });
});

describe("loadTokens (cold start)", () => {
  it("lands unauthenticated with isLoading=false when nothing is stored", async () => {
    await store().loadTokens();
    expect(store().isAuthenticated).toBe(false);
    expect(store().isLoading).toBe(false);
  });

  it("hydrates a valid (unexpired) session without any network call", async () => {
    secureStorage.set("access_token", makeJwt(3600));
    secureStorage.set("refresh_token", "ref-1");
    secureStorage.set("user_role", "Applicant");

    await store().loadTokens();

    expect(store().isAuthenticated).toBe(true);
    expect(store().role).toBe("Applicant");
    expect(store().isLoading).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("silently refreshes an expired access token BEFORE marking authenticated", async () => {
    secureStorage.set("access_token", makeJwt(-60)); // already expired
    secureStorage.set("refresh_token", "ref-1");
    secureStorage.set("user_role", "Sponsor");
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ access: "fresh-access" }),
    });

    await store().loadTokens();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, config] = fetchMock.mock.calls[0];
    expect(url).toContain("/api/token/refresh/");
    expect(JSON.parse(config.body)).toEqual({ refresh: "ref-1" });
    expect(store().accessToken).toBe("fresh-access");
    expect(store().isAuthenticated).toBe(true);
    expect(store().role).toBe("Sponsor");
    expect(store().isLoading).toBe(false);
  });

  it("lands unauthenticated when the refresh token is genuinely rejected (401)", async () => {
    secureStorage.set("access_token", makeJwt(-60));
    secureStorage.set("refresh_token", "ref-dead");
    fetchMock.mockResolvedValueOnce({ ok: false, status: 401 });

    await store().loadTokens();

    expect(store().isAuthenticated).toBe(false);
    expect(store().accessToken).toBeNull();
    expect(store().isLoading).toBe(false);
  });

  it("stays optimistically authenticated on a TRANSIENT refresh failure at cold start", async () => {
    // A real regression: loadTokens used to treat any `false` from
    // refreshAccessToken() as proof both tokens were dead, even though
    // refreshAccessToken deliberately leaves auth intact for anything short
    // of a genuine 401/403 (network blip, 5xx, malformed 200). That forced
    // a still-logged-in user back to the login screen over e.g. a bad
    // connection at app launch.
    secureStorage.set("access_token", makeJwt(-60));
    secureStorage.set("refresh_token", "ref-1");
    secureStorage.set("user_role", "Applicant");
    fetchMock.mockRejectedValueOnce(new Error("network down"));

    await store().loadTokens();

    expect(store().isAuthenticated).toBe(true);
    expect(store().refreshToken).toBe("ref-1");
    expect(store().isLoading).toBe(false);
  });

  it("ignores an invalid stored role string", async () => {
    secureStorage.set("access_token", makeJwt(3600));
    secureStorage.set("refresh_token", "ref-1");
    secureStorage.set("user_role", "Admin"); // not in the union
    await store().loadTokens();
    expect(store().role).toBeNull();
    expect(store().isAuthenticated).toBe(true);
  });
});

describe("refreshAccessToken", () => {
  it("returns false immediately when there is no refresh token", async () => {
    expect(await store().refreshAccessToken()).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("stores the rotated refresh token when the backend returns one", async () => {
    useAuthStore.setState({ refreshToken: "ref-1" });
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ access: "fresh-access", refresh: "ref-2" }),
    });

    expect(await store().refreshAccessToken()).toBe(true);
    expect(store().accessToken).toBe("fresh-access");
    expect(store().refreshToken).toBe("ref-2");
    expect(secureStorage.get("refresh_token")).toBe("ref-2");
  });

  it("keeps the existing refresh token when the backend omits one", async () => {
    useAuthStore.setState({ refreshToken: "ref-1" });
    fetchMock.mockResolvedValueOnce({
      ok: true,
      json: async () => ({ access: "fresh-access" }),
    });

    expect(await store().refreshAccessToken()).toBe(true);
    expect(store().refreshToken).toBe("ref-1");
    expect(secureStorage.get("refresh_token")).toBe("ref-1");
  });

  it("clears auth and returns false when the refresh token is genuinely rejected (401)", async () => {
    useAuthStore.setState({ refreshToken: "ref-dead", accessToken: "old" });
    fetchMock.mockResolvedValueOnce({ ok: false, status: 401 });

    expect(await store().refreshAccessToken()).toBe(false);
    expect(store().accessToken).toBeNull();
    expect(store().isAuthenticated).toBe(false);
  });

  it("clears auth and returns false when the refresh token is genuinely rejected (403)", async () => {
    useAuthStore.setState({ refreshToken: "ref-dead", accessToken: "old" });
    fetchMock.mockResolvedValueOnce({ ok: false, status: 403 });

    expect(await store().refreshAccessToken()).toBe(false);
    expect(store().accessToken).toBeNull();
    expect(store().isAuthenticated).toBe(false);
  });

  it("leaves auth intact on a transient server error (5xx)", async () => {
    useAuthStore.setState({
      refreshToken: "ref-1",
      accessToken: "old",
      isAuthenticated: true,
    });
    fetchMock.mockResolvedValueOnce({ ok: false, status: 503 });

    expect(await store().refreshAccessToken()).toBe(false);
    expect(store().accessToken).toBe("old");
    expect(store().isAuthenticated).toBe(true);
  });

  it("leaves auth intact when the body has no access token (not proof of expiry)", async () => {
    useAuthStore.setState({
      refreshToken: "ref-1",
      accessToken: "old",
      isAuthenticated: true,
    });
    fetchMock.mockResolvedValueOnce({ ok: true, json: async () => ({}) });

    expect(await store().refreshAccessToken()).toBe(false);
    expect(store().accessToken).toBe("old");
    expect(store().isAuthenticated).toBe(true);
  });

  it("leaves auth intact on a network error", async () => {
    useAuthStore.setState({
      refreshToken: "ref-1",
      accessToken: "old",
      isAuthenticated: true,
    });
    fetchMock.mockRejectedValueOnce(new TypeError("Network request failed"));

    expect(await store().refreshAccessToken()).toBe(false);
    expect(store().accessToken).toBe("old");
    expect(store().isAuthenticated).toBe(true);
  });
});

describe("a refresh that overlaps something else", () => {
  const deferred = () => {
    let answer: (v: unknown) => void = () => {};
    fetchMock.mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    return (v: unknown) => answer(v);
  };
  const signedIn = (accessToken = "old") =>
    useAuthStore.setState({ accessToken, refreshToken: "ref-1", isAuthenticated: true });

  it.each([
    ["new tokens", { ok: true, json: async () => ({ access: "late", refresh: "ref-2" }) }],
    ["a refusal", { ok: false, status: 401 }],
  ])("ignores %s that arrive after signing out and in again", async (_name, response) => {
    signedIn();
    const answer = deferred();
    const refresh = store().refreshAccessToken();
    await store().clearAuth();
    await store().setAuthTokens("bob-access", "bob-refresh", "Sponsor");
    answer(response);
    expect(await refresh).toBe(false);
    expect(store().accessToken).toBe("bob-access");
    expect(secureStorage.get("refresh_token")).toBe("bob-refresh");
    expect(store().isAuthenticated).toBe(true);
  });

  it("stays signed out when the answer comes back after signing out", async () => {
    signedIn();
    const answer = deferred();
    const refresh = store().refreshAccessToken();
    await store().clearAuth();
    answer({ ok: true, json: async () => ({ access: "late", refresh: "ref-2" }) });
    expect(await refresh).toBe(false);
    expect(store().isAuthenticated).toBe(false);
    expect(secureStorage.has("access_token")).toBe(false);
  });

  it("sends the one-use refresh token once, however many ask", async () => {
    signedIn();
    const answer = deferred();
    const both = [store().refreshAccessToken(), store().refreshAccessToken()];
    answer({ ok: true, json: async () => ({ access: "new", refresh: "ref-2" }) });
    expect(await Promise.all(both)).toEqual([true, true]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("waits for the tokens a password change brings instead of using the revoked one", async () => {
    signedIn(makeJwt(3600));
    let changed: () => void = () => {};
    const change = whileSwappingTokens(async (refreshToken) => {
      expect(refreshToken).toBe("ref-1");
      await new Promise<void>((resolve) => (changed = resolve));
      await store().setAuthTokens("after-change", "ref-2");
    });
    const refresh = store().refreshAccessToken();
    changed();
    await change;
    expect(await refresh).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(store().accessToken).toBe("after-change");
  });

  it("tells a late password change that its session has ended", async () => {
    signedIn(makeJwt(3600));
    let changed: () => void = () => {};
    let still = true;
    const change = whileSwappingTokens(async (_, stillSignedIn) => {
      await new Promise<void>((resolve) => (changed = resolve));
      still = stillSignedIn();
    });
    await store().clearAuth();
    changed();
    await change;
    expect(still).toBe(false);
  });

  it("leaves nothing on disk when signing out during a token write", async () => {
    signedIn(makeJwt(3600));
    const write = store().setAuthTokens("late", "late-ref");
    await Promise.all([store().clearAuth(), write]);
    expect(secureStorage.has("access_token")).toBe(false);
    expect(secureStorage.has("refresh_token")).toBe(false);
  });

  it("opens the app after a few seconds when the launch refresh hangs", async () => {
    jest.useFakeTimers();
    secureStorage.set("access_token", makeJwt(-60));
    secureStorage.set("refresh_token", "ref-1");
    secureStorage.set("user_role", "Applicant");
    const answer = deferred();
    const load = store().loadTokens();
    await jest.advanceTimersByTimeAsync(8_100);
    await load;
    expect(store()).toMatchObject({ isLoading: false, isAuthenticated: true, role: "Applicant" });
    // It still counts when it lands.
    answer({ ok: true, json: async () => ({ access: "new", refresh: "ref-2" }) });
    await jest.advanceTimersByTimeAsync(10);
    expect(store().accessToken).toBe("new");
    jest.useRealTimers();
  });
});
