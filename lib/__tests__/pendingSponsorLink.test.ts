jest.mock("@react-native-async-storage/async-storage", () =>
  require("@react-native-async-storage/async-storage/jest/async-storage-mock"),
);

import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  PENDING_LINK_TTL_MS,
  clearPendingSponsorLink,
  forgetStoredPendingLink,
  isExpired,
  parseHandle,
  parseLinkParams,
  parseRef,
  parseRoleSlug,
  readPendingLink,
  roleSlugPrefix,
  usePendingLinkStore,
} from "../pendingSponsorLink";

const KEY = "@bc/pendingSponsorLink";
const NOW = Date.parse("2026-12-17T12:00:00Z");

beforeEach(async () => {
  await AsyncStorage.clear();
  usePendingLinkStore.setState({ link: null, hydrated: false });
});

describe("parseHandle", () => {
  it("accepts and lowercases a real handle", () => {
    expect(parseHandle("yosef")).toBe("yosef");
    expect(parseHandle("Yosef-W")).toBe("yosef-w");
    expect(parseHandle(["maya-2", "x"])).toBe("maya-2");
  });
  it("forgives what pasting adds: @, a trailing dot or slash, %-encoding", () => {
    expect(parseHandle("@yosef")).toBe("yosef");
    expect(parseHandle("yosef.")).toBe("yosef");
    expect(parseHandle("yosef/")).toBe("yosef");
    expect(parseHandle("yo%73ef")).toBe("yosef");
  });
  it("refuses anything the server could never have issued", () => {
    expect(parseHandle("yo")).toBeNull();
    expect(parseHandle("a".repeat(31))).toBeNull();
    expect(parseHandle("-yosef")).toBeNull();
    expect(parseHandle("yosef-")).toBeNull();
    expect(parseHandle("yo--sef")).toBeNull();
    expect(parseHandle("yo sef")).toBeNull();
    expect(parseHandle("../etc")).toBeNull();
    expect(parseHandle("%E0%A4%A")).toBeNull();
    expect(parseHandle(undefined)).toBeNull();
    expect(parseHandle(42)).toBeNull();
  });
});

describe("parseRoleSlug / roleSlugPrefix", () => {
  it("accepts title + 8 hex", () => {
    expect(parseRoleSlug("senior-product-designer-1a2b3c4d")).toBe(
      "senior-product-designer-1a2b3c4d",
    );
    expect(parseRoleSlug("1A2B3C4D")).toBe("1a2b3c4d");
    expect(roleSlugPrefix("senior-product-designer-1a2b3c4d")).toBe("1a2b3c4d");
  });
  it("keys off the 8-hex suffix: underscores and odd titles still find the role", () => {
    expect(parseRoleSlug("c_engineer-1a2b3c4d")).toBe("c_engineer-1a2b3c4d");
    expect(roleSlugPrefix("c_engineer-1a2b3c4d")).toBe("1a2b3c4d");
    expect(parseRoleSlug("role-1a2b3c4d")).toBe("role-1a2b3c4d");
    expect(parseRoleSlug("a--b-1a2b3c4d")).toBe("a--b-1a2b3c4d");
    // The hex must be its own word, as the server parses it.
    expect(parseRoleSlug("designer1a2b3c4d")).toBeNull();
    expect(roleSlugPrefix("designer1a2b3c4d")).toBeNull();
    expect(parseRoleSlug("designer-1a2b3c4g")).toBeNull();
  });
  it("ignores the web flow's other files and pages", () => {
    expect(parseRoleSlug("card.jpg")).toBeNull();
    expect(parseRoleSlug("qr.svg")).toBeNull();
    expect(parseRoleSlug("verify")).toBeNull();
    expect(parseRoleSlug("sent")).toBeNull();
    expect(roleSlugPrefix(null)).toBeNull();
  });
});

describe("parseRef", () => {
  it("keeps a short attribution tag only", () => {
    expect(parseRef("share")).toBe("share");
    expect(parseRef("QR")).toBe("qr");
    expect(parseRef("<script>")).toBeNull();
    expect(parseRef("x".repeat(40))).toBeNull();
  });
});

describe("parseLinkParams", () => {
  it("builds a pending link from route params", () => {
    expect(
      parseLinkParams({ handle: "Yosef", role: "design-lead-0a1b2c3d", s: "qr" }, NOW),
    ).toEqual({ handle: "yosef", roleSlug: "design-lead-0a1b2c3d", ref: "qr", savedAt: NOW });
  });
  it("drops a bad role but keeps the sponsor", () => {
    expect(parseLinkParams({ handle: "yosef", role: "card.jpg" }, NOW)?.roleSlug).toBeNull();
  });
  it("ignores ?view=web (the sponsor's own \"See your page\") and any other query", () => {
    expect(
      parseLinkParams({ handle: "yosef", s: "share", view: "web", utm_source: "x" }, NOW),
    ).toEqual(parseLinkParams({ handle: "yosef", s: "share" }, NOW));
  });
  it("is null without a usable handle", () => {
    expect(parseLinkParams({ handle: "!!" }, NOW)).toBeNull();
  });
});

describe("expiry", () => {
  const link = { handle: "yosef", roleSlug: null, ref: null, savedAt: NOW };
  it("keeps a link for 7 days", () => {
    expect(isExpired(link, NOW + PENDING_LINK_TTL_MS - 1)).toBe(false);
    expect(isExpired(link, NOW + PENDING_LINK_TTL_MS)).toBe(true);
  });
  it("treats a link from the future (clock moved back) as stale", () => {
    expect(isExpired(link, NOW - 2 * 60_000)).toBe(true);
  });
});

describe("store + storage", () => {
  const link = { handle: "yosef", roleSlug: null, ref: "share", savedAt: Date.now() };

  it("survives a restart: save → fresh store hydrates it", async () => {
    await usePendingLinkStore.getState().save(link);
    usePendingLinkStore.setState({ link: null, hydrated: false });
    await usePendingLinkStore.getState().hydrate();
    expect(usePendingLinkStore.getState().link).toEqual(link);
  });

  it("latest link wins", async () => {
    await usePendingLinkStore.getState().save(link);
    const next = { ...link, handle: "maya", savedAt: link.savedAt + 1 };
    await usePendingLinkStore.getState().save(next);
    expect((await readPendingLink())?.handle).toBe("maya");
  });

  it("forgets an expired or corrupt record", async () => {
    await AsyncStorage.setItem(
      KEY,
      JSON.stringify({ ...link, savedAt: Date.now() - PENDING_LINK_TTL_MS - 1 }),
    );
    expect(await readPendingLink()).toBeNull();
    expect(await AsyncStorage.getItem(KEY)).toBeNull();
    await AsyncStorage.setItem(KEY, "{not json");
    expect(await readPendingLink()).toBeNull();
    await AsyncStorage.setItem(KEY, JSON.stringify({ handle: "../x", savedAt: Date.now() }));
    expect(await readPendingLink()).toBeNull();
  });

  it("a link saved while storage loads isn't overwritten by hydrate", async () => {
    await AsyncStorage.setItem(KEY, JSON.stringify({ ...link, handle: "older" }));
    const fresh = { ...link, handle: "newer" };
    usePendingLinkStore.setState({ link: fresh, hydrated: false });
    await usePendingLinkStore.getState().hydrate();
    expect(usePendingLinkStore.getState().link?.handle).toBe("newer");
  });

  it("after a sent ask, storage forgets it but the sheet keeps it in memory", async () => {
    await usePendingLinkStore.getState().save(link);
    await forgetStoredPendingLink(link);
    expect(await AsyncStorage.getItem(KEY)).toBeNull();
    expect(usePendingLinkStore.getState().link).toEqual(link);
  });

  it("a newer link saved meanwhile is not forgotten", async () => {
    await usePendingLinkStore.getState().save(link);
    const next = { ...link, handle: "maya", savedAt: link.savedAt + 1 };
    await usePendingLinkStore.getState().save(next);
    await forgetStoredPendingLink(link);
    expect((await readPendingLink())?.handle).toBe("maya");
  });

  it("clear (and session teardown) wipes memory and storage", async () => {
    await usePendingLinkStore.getState().save(link);
    await clearPendingSponsorLink();
    expect(usePendingLinkStore.getState().link).toBeNull();
    expect(await AsyncStorage.getItem(KEY)).toBeNull();
  });
});
