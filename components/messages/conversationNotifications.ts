// Opening a conversation reads it, but the server leaves its "New Message"
// notifications unread, so the bell kept counting messages the person had
// already seen. Mark them here until the server does it itself (after that
// there's simply nothing left to mark).

import { getNotifications, markNotificationAsRead } from "@/lib/api";

/** Marks this conversation's message notifications read. Returns how many. */
export async function markConversationNotificationsRead(
  conversationId: string,
): Promise<number> {
  const { notifications } = await getNotifications({
    limit: 200,
    unread_only: true,
  });
  const ids = notifications
    .filter(
      (n) => n.TYPE === "message" && n.RELATED_CONVERSATION_ID === conversationId,
    )
    .map((n) => n.NOTIFICATION_ID);
  // A few at a time: a busy thread can have dozens.
  for (let i = 0; i < ids.length; i += 5) {
    await Promise.all(ids.slice(i, i + 5).map((id) => markNotificationAsRead(id)));
  }
  return ids.length;
}
