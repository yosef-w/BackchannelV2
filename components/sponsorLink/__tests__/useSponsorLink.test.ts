jest.mock("@/lib/analytics/mixpanel", () => ({
  trackApiError: jest.fn(),
  trackLinkSettingsChanged: jest.fn(),
  trackLinkShared: jest.fn(),
}));
jest.mock("@/stores/useUserProfileStore", () => ({
  useUserProfileStore: (sel: (s: unknown) => unknown) => sel({ userId: "u1" }),
}));

import { ApiError } from "@/lib/api";
import { LINK } from "./fixtures";
import {
  cardStateFrom,
  linkErrorMessage,
  linkMode,
  retryLinkQuery,
} from "../useSponsorLink";
import { displayUrl, shareLine, urlPrefix, webViewUrl } from "../shareLink";


describe("cardStateFrom", () => {
  it("renders nothing while loading, when the feature is off, or on an uncached error", () => {
    expect(cardStateFrom({})).toEqual({ kind: "hidden" });
    expect(cardStateFrom({ error: new ApiError("Not found", 404) })).toEqual({ kind: "hidden" });
    expect(
      cardStateFrom({ data: { eligible: false, reason: null, link: null, unavailable: true } }),
    ).toEqual({ kind: "hidden" });
    expect(cardStateFrom({ error: new ApiError("Boom", 500) })).toEqual({ kind: "hidden" });
  });

  it("locks until the work email is verified, hides for other ineligibility", () => {
    expect(
      cardStateFrom({ data: { eligible: false, reason: "verify_work_email", link: null } }),
    ).toEqual({ kind: "locked" });
    expect(
      cardStateFrom({ data: { eligible: false, reason: "no_sponsor_side", link: null } }),
    ).toEqual({ kind: "hidden" });
  });

  it("offers to create with the suggestion, then shows the link", () => {
    expect(
      cardStateFrom({ data: { eligible: true, reason: null, suggested_handle: "yosef", link: null } }),
    ).toEqual({ kind: "create", suggested: "yosef" });
    expect(cardStateFrom({ data: { eligible: true, reason: null, link: LINK } })).toEqual({
      kind: "ready",
      link: LINK,
    });
  });

  it("keeps showing cached data when a refetch fails", () => {
    expect(
      cardStateFrom({ data: { eligible: true, reason: null, link: LINK }, error: new Error("x") }).kind,
    ).toBe("ready");
  });
});

describe("linkMode", () => {
  it("is full at capacity, else the status", () => {
    expect(linkMode(LINK)).toBe("active");
    expect(linkMode({ ...LINK, open_count: 10 })).toBe("full");
    expect(linkMode({ ...LINK, status: "paused", open_count: 10 })).toBe("paused");
    expect(linkMode({ ...LINK, status: "off" })).toBe("off");
  });
});

describe("retryLinkQuery", () => {
  it("never retries a 4xx (404 = feature off), retries network errors twice", () => {
    expect(retryLinkQuery(0, new ApiError("Not found", 404))).toBe(false);
    expect(retryLinkQuery(0, new ApiError("Bad", 400))).toBe(false);
    expect(retryLinkQuery(0, new ApiError("Down", 503))).toBe(true);
    expect(retryLinkQuery(1, new TypeError("Network request failed"))).toBe(true);
    expect(retryLinkQuery(2, new TypeError("Network request failed"))).toBe(false);
  });
});

describe("linkErrorMessage", () => {
  it("says plainly what went wrong", () => {
    expect(linkErrorMessage(new ApiError("x", 400, "handle_taken"))).toBe("That handle is taken.");
    expect(linkErrorMessage(new ApiError("x", 400, "intro_too_long"))).toMatch(/280/);
    expect(linkErrorMessage(new ApiError("x", 502))).toMatch(/our side/);
    expect(linkErrorMessage(new TypeError("Network request failed"))).toMatch(/offline/);
    expect(linkErrorMessage(new Error("Session expired. Please log in again."))).toBe("Session expired. Please log in again.");
    expect(linkErrorMessage(new ApiError("Server said no", 400))).toBe("Server said no");
  });
});

describe("share helpers", () => {
  it("formats the link and the share line", () => {
    expect(displayUrl(LINK.url)).toBe("backchannel.it.com/r/yosef");
    expect(urlPrefix(LINK.url, "yosef")).toBe("backchannel.it.com/r/");
    expect(shareLine("Lumen")).toBe("Ask me for a referral at Lumen on BackChannel");
    expect(shareLine("  ")).toBe("Ask me for a referral on BackChannel");
    expect(webViewUrl(LINK.url)).toBe("https://backchannel.it.com/r/yosef?view=web");
    expect(webViewUrl(`${LINK.url}?s=share`)).toBe("https://backchannel.it.com/r/yosef?s=share&view=web");
  });
});
