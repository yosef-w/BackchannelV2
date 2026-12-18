import React from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook } from "@testing-library/react-native";
import { ApiError } from "@/lib/api";
import type { MySponsorLinkResponse, SponsorLink } from "@/lib/sponsorLinks";
import { LINK, ROLES } from "./fixtures";

jest.mock("@/lib/analytics/mixpanel", () => ({
  trackApiError: jest.fn(),
  trackLinkSettingsChanged: jest.fn(),
}));
jest.mock("@/stores/useUserProfileStore", () => ({
  useUserProfileStore: (sel: (s: unknown) => unknown) => sel({ userId: "u1" }),
}));
const mockUpdate = jest.fn();
const mockRole = jest.fn();
jest.mock("@/lib/sponsorLinks", () => ({
  ...jest.requireActual("@/lib/sponsorLinks"),
  updateSponsorLink: (p: unknown) => mockUpdate(p),
  setRoleOnLink: (id: string, v: boolean) => mockRole(id, v),
}));

import { useLinkEditor } from "../useSponsorLink";

const KEY = ["sponsor-link", "me", "u1"];
const START: SponsorLink = { ...LINK, roles: ROLES };

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData<MySponsorLinkResponse>(KEY, { eligible: true, reason: null, link: START });
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const { result } = renderHook(() => useLinkEditor(), { wrapper });
  const link = () => client.getQueryData<MySponsorLinkResponse>(KEY)!.link!;
  return { result, link };
}

beforeEach(() => jest.clearAllMocks());

describe("useLinkEditor", () => {
  it("a slow photo save can't undo a later role toggle (writes are serialized)", async () => {
    const photo = deferred<SponsorLink>();
    const role = deferred<{ job_id: string; show_on_link: boolean }>();
    mockUpdate.mockReturnValueOnce(photo.promise);
    mockRole.mockReturnValueOnce(role.promise);
    const { result, link } = setup();

    let p1!: Promise<boolean>;
    let p2!: Promise<boolean>;
    await act(async () => {
      p1 = result.current.patch({ show_photo: false });
      p2 = result.current.setRole("j2", true);
    });
    // Both show at once…
    expect(link().show_photo).toBe(false);
    expect(link().roles.find((r) => r.job_id === "j2")!.show_on_link).toBe(true);
    // …but the role write waits its turn.
    expect(mockRole).not.toHaveBeenCalled();

    // The role answer would have come first; it can't, it isn't sent yet.
    // The photo answer is a full link with the OLD role state in it.
    await act(async () => {
      photo.resolve({ ...START, show_photo: false });
    });
    expect(mockRole).toHaveBeenCalledWith("j2", true);
    expect(link().roles.find((r) => r.job_id === "j2")!.show_on_link).toBe(true);
    await act(async () => {
      role.resolve({ job_id: "j2", show_on_link: true });
    });
    await expect(p1).resolves.toBe(true);
    await expect(p2).resolves.toBe(true);
    expect(link().show_photo).toBe(false);
    expect(link().roles.find((r) => r.job_id === "j2")!.show_on_link).toBe(true);
  });

  it("merges back only the patched field, not a stale copy of the rest", async () => {
    const { result, link } = setup();
    mockUpdate.mockResolvedValueOnce({ ...START, indexable: true, intro: "stale", max_open: 3 });
    await act(async () => {
      await result.current.patch({ indexable: true });
    });
    expect(link().indexable).toBe(true);
    expect(link().intro).toBeNull();
    expect(link().max_open).toBe(10);
  });

  it("a handle change also takes the new url from the server", async () => {
    const { result, link } = setup();
    mockUpdate.mockResolvedValueOnce({
      ...START,
      handle: "yosef-w",
      url: "https://backchannel.it.com/r/yosef-w",
      roles: ROLES.map((r) => ({ ...r, url: r.url.replace("/yosef/", "/yosef-w/") })),
    });
    await act(async () => {
      await result.current.patch({ handle: "yosef-w" }, { optimistic: false });
    });
    expect(link().handle).toBe("yosef-w");
    expect(link().url).toBe("https://backchannel.it.com/r/yosef-w");
    expect(link().roles[0].url).toContain("/r/yosef-w/");
  });

  it("a failed save rolls back only if nothing newer replaced it", async () => {
    const first = deferred<SponsorLink>();
    mockUpdate.mockReturnValueOnce(first.promise).mockResolvedValueOnce({ ...START, show_photo: true });
    const { result, link } = setup();
    let p1!: Promise<boolean>;
    await act(async () => {
      p1 = result.current.patch({ show_photo: false }, { quiet: true });
      result.current.patch({ show_photo: true }, { quiet: true });
    });
    expect(link().show_photo).toBe(true);
    await act(async () => {
      first.reject(new ApiError("Down", 503));
    });
    await expect(p1).resolves.toBe(false);
    expect(link().show_photo).toBe(true);
  });
});
