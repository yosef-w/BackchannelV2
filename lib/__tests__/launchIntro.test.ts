import { pickLaunchMode, type LaunchSignals } from "../launchIntro";

const base: LaunchSignals = {
  version: "1.0.3",
  seenVersion: "1.0.3",
  pushId: null,
  lastPushId: null,
  initialUrl: null,
};

describe("pickLaunchMode", () => {
  it("plays the full film on the very first launch", () => {
    expect(pickLaunchMode({ ...base, seenVersion: null })).toBe("full");
  });

  it("plays the full film again after an app update", () => {
    expect(pickLaunchMode({ ...base, seenVersion: "1.0.2" })).toBe("full");
  });

  it("plays the short cut on an ordinary open", () => {
    expect(pickLaunchMode(base)).toBe("short");
  });

  it("skips on a cold start from a fresh notification tap", () => {
    expect(pickLaunchMode({ ...base, pushId: "abc" })).toBe("skip");
  });

  it("ignores a stale notification response the OS is still holding", () => {
    expect(pickLaunchMode({ ...base, pushId: "abc", lastPushId: "abc" })).toBe("short");
  });

  it("skips on a cold start from a link", () => {
    expect(pickLaunchMode({ ...base, initialUrl: "backchannelv2://matches" })).toBe("skip");
    expect(pickLaunchMode({ ...base, initialUrl: "https://example.com/r/x" })).toBe("skip");
  });

  it("doesn't treat a dev-client launch URL as a link", () => {
    expect(
      pickLaunchMode({ ...base, initialUrl: "exp+backchannelv2://expo-development-client/?url=x" }),
    ).toBe("short");
    expect(pickLaunchMode({ ...base, initialUrl: "exp://192.168.0.2:8081" })).toBe("short");
  });
});
