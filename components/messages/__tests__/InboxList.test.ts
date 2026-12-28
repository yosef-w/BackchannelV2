import { formatInboxTime } from "../InboxList";

jest.mock("@/components/ui/icons", () => new Proxy({}, { get: () => () => null }));

beforeEach(() => jest.useFakeTimers({ now: new Date("2026-12-28T12:00:00Z") }));
afterEach(() => jest.useRealTimers());

it("names the year once it isn't this one", () => {
  expect(formatInboxTime("2025-03-04T12:00:00+00:00")).toBe("Mar 4, 2025");
  expect(formatInboxTime("2026-03-04T12:00:00+00:00")).toBe("Mar 4");
});

it("reads a time with no zone as UTC, and nothing as nothing", () => {
  expect(formatInboxTime("2026-12-28T10:00:00")).toBe("2h ago");
  expect(formatInboxTime("")).toBe("");
});
