// pushRouting — where a tapped notification leads, kept pure so every type
// the server (or this device) can send has a tested destination.

import { REFERRALS_TAB_ENABLED } from "@/constants/config";

export type PushData = Record<string, string | undefined>;

export type PushDestination =
  | { to: "relationship"; jobId: string; userId: string }
  | { to: "conversation"; conversationId: string }
  | { to: "referrals" }
  | { to: "feed" }
  | { to: "checkIn"; role: "applicant" | "sponsor" }
  | { to: "notifications" };

export function pushDestination(data: PushData): PushDestination {
  switch (data.type) {
    case "match":
    case "referral":
      // The match or referral IS a conversation on the Referrals tab: open
      // it, status strip and all, instead of a list.
      return REFERRALS_TAB_ENABLED && data.related_job_id && data.related_user_id
        ? {
            to: "relationship",
            jobId: data.related_job_id,
            userId: data.related_user_id,
          }
        : { to: "referrals" };
    case "message":
      return data.related_conversation_id
        ? { to: "conversation", conversationId: data.related_conversation_id }
        : { to: "referrals" };
    // Each of these gets a card of its own on the Referrals list. That
    // includes a waitlisted role that found a sponsor: it usually isn't in
    // today's deck.
    case "job_like":
    case "profile_like":
    case "sponsor_request":
    case "waitlist":
      return { to: "referrals" };
    // Local reminders: straight to the deck, or the check-in sheet for the
    // role they were scheduled for.
    case "daily_deck_ready":
    case "unfinished_deck":
      return { to: "feed" };
    case "checkin_nudge":
      return {
        to: "checkIn",
        role: data.role === "sponsor" ? "sponsor" : "applicant",
      };
    default:
      return { to: "notifications" };
  }
}

/** One tap, however many times iOS reports it. Id plus delivery time: our
 * local reminders reuse fixed ids, so the id alone dropped the next day's
 * tap. */
export function pushTapKey(notification: {
  date: number;
  request: { identifier: string };
}): string {
  return `${notification.request.identifier}@${notification.date}`;
}
