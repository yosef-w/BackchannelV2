import { getNotifications, markNotificationAsRead } from "@/lib/api";
import { markConversationNotificationsRead } from "../conversationNotifications";

jest.mock("@/lib/api", () => ({
  getNotifications: jest.fn(),
  markNotificationAsRead: jest.fn(async () => ({})),
}));

it("marks only this conversation's message notifications", async () => {
  const n = (id: string, TYPE: string, conv: string | null) => ({
    NOTIFICATION_ID: id,
    TYPE,
    RELATED_CONVERSATION_ID: conv,
  });
  (getNotifications as jest.Mock).mockResolvedValue({
    notifications: [n("1", "message", "c"), n("2", "message", "other"), n("3", "match", null)],
  });
  expect(await markConversationNotificationsRead("c")).toBe(1);
  expect((markNotificationAsRead as jest.Mock).mock.calls).toEqual([["1"]]);
});
