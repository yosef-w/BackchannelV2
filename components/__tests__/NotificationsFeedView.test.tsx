import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import { Image } from "expo-image";
import React from "react";
import { SectionList } from "react-native";

jest.mock("@react-native-async-storage/async-storage", () =>
  require("@react-native-async-storage/async-storage/jest/async-storage-mock"),
);
jest.mock("@/components/ui/icons", () => {
  const stub = () => null;
  return new Proxy({}, { get: () => stub });
});
jest.mock("@/lib/analytics/mixpanel", () => new Proxy({}, { get: () => jest.fn() }));
jest.mock("@/lib/api");

import * as api from "@/lib/api";
import { notificationBody, NotificationsFeedView } from "../NotificationsFeedView";

const row = (i: number, over: object = {}) => ({
  NOTIFICATION_ID: `n${i}`,
  USER_ID: "me",
  TYPE: "match",
  TITLE: `Title ${i}`,
  BODY: "Body",
  IS_READ: true,
  RELATED_USER_ID: null,
  RELATED_JOB_ID: null,
  RELATED_CONVERSATION_ID: null,
  CREATED_AT: new Date(Date.now() - i * 60_000).toISOString(),
  RELATED_USER_NAME: null,
  RELATED_USER_PHOTO_URL: null,
  RELATED_JOB_TITLE: null,
  RELATED_JOB_COMPANY: null,
  ...over,
});

let client: QueryClient;
let all: ReturnType<typeof row>[];
let ui: ReturnType<typeof render>;
const serve = () =>
  (api.getNotifications as jest.Mock).mockImplementation(
    async ({ limit = 20, offset = 0 }) => ({ notifications: all.slice(offset, offset + limit) }),
  );
const show = async (unread = 0) => {
  serve();
  (api.getUnreadNotificationCount as jest.Mock).mockResolvedValue({ unread_count: unread });
  ui = render(
    <QueryClientProvider client={client}>
      <NotificationsFeedView onBack={jest.fn()} onOpenConversation={jest.fn()} onOpenTab={jest.fn()} />
    </QueryClientProvider>,
  );
  await waitFor(() => expect(loaded()).toBe(Math.min(50, all.length)));
  return ui;
};
const list = () => ui.UNSAFE_getByType(SectionList).props;
const loaded = () => list().sections.reduce((n: number, s: any) => n + s.data.length, 0);
const toEnd = () => act(async () => list().onEndReached());

beforeEach(() => {
  jest.clearAllMocks();
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
});
afterEach(() => {
  ui.unmount();
  client.clear();
});

it("scrolling to the end brings the older ones, until there are none", async () => {
  all = Array.from({ length: 120 }, (_, i) => row(i));
  await show();
  await toEnd();
  expect(loaded()).toBe(100);
  await toEnd();
  expect(loaded()).toBe(120);
  (api.getNotifications as jest.Mock).mockClear();
  await toEnd();
  expect(api.getNotifications).not.toHaveBeenCalled();
});

it("a failed load of older ones keeps the list and can be retried", async () => {
  all = Array.from({ length: 80 }, (_, i) => row(i));
  await show();
  (api.getNotifications as jest.Mock).mockRejectedValue(new Error("offline"));
  await toEnd();
  expect(loaded()).toBe(50);
  serve();
  await toEnd();
  expect(loaded()).toBe(80);
});

it("the unread count is the bell's, not just what's loaded", async () => {
  all = [row(0, { IS_READ: false }), ...Array.from({ length: 60 }, (_, i) => row(i + 1))];
  await show(7);
  await waitFor(() => ui.getByText("7 unread"));
  (api.markNotificationAsRead as jest.Mock).mockResolvedValue({});
  await act(async () => {
    fireEvent.press(ui.getByLabelText(/^Unread, Title 0/));
  });
  await waitFor(() => ui.getByText("6 unread"));
  (api.markAllNotificationsAsRead as jest.Mock).mockResolvedValue({});
  await act(async () => {
    fireEvent.press(ui.getByText("Mark all read"));
  });
  await waitFor(() => ui.getByText("You're all caught up"));
});

it("a photo that won't load becomes initials", async () => {
  all = [row(0, { RELATED_USER_NAME: "Ana Quill", RELATED_USER_PHOTO_URL: "https://x.test/gone.jpg" })];
  await show();
  expect(ui.queryByText("AQ")).toBeNull();
  act(() => ui.UNSAFE_getByType(Image).props.onError?.({ error: "404" }));
  expect(ui.getByText("AQ")).toBeTruthy();
});

it("one from an earlier year says which", async () => {
  all = [row(0, { CREATED_AT: "2024-03-05T12:00:00" })];
  await show();
  expect(ui.getByText(/2024/)).toBeTruthy();
});

it.each([
  ["checkin", 'Maya None updated their status to "Offer"', 'Maya updated their status to "Offer"'],
  ["checkin", "Mary Ann None updated their status", "Mary Ann updated their status"],
  ["checkin", "None None updated their status", "Someone updated their status"],
  ["checkin", 'Bo Li updated "None of the above"', 'Bo Li updated "None of the above"'],
  ["job_like", "Interested in R&amp;D Lead", "Interested in R&D Lead"],
  ["message", "None of us use &amp; here", "None of us use &amp; here"],
])("%s: %s", (TYPE, BODY, shown) => {
  expect(notificationBody({ TYPE, BODY } as Parameters<typeof notificationBody>[0])).toBe(shown);
});
