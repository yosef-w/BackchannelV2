import { pushDestination, pushTapKey } from "../pushRouting";

describe("pushDestination", () => {
  // Every notif_type the backend passes to create_notification.
  it.each(["job_like", "profile_like", "sponsor_request", "waitlist"])(
    "%s lands on the Referrals list",
    (type) => {
      expect(pushDestination({ type, related_job_id: "j" })).toEqual({
        to: "referrals",
      });
    },
  );
  it.each(["match", "referral"])("%s opens the relationship", (type) => {
    expect(
      pushDestination({ type, related_job_id: "j", related_user_id: "u" }),
    ).toEqual({ to: "relationship", jobId: "j", userId: "u" });
    expect(pushDestination({ type })).toEqual({ to: "referrals" });
  });
  it("message opens the conversation it names", () => {
    expect(
      pushDestination({ type: "message", related_conversation_id: "c" }),
    ).toEqual({ to: "conversation", conversationId: "c" });
  });
  it("routes local reminders", () => {
    expect(pushDestination({ type: "daily_deck_ready" }).to).toBe("feed");
    expect(pushDestination({ type: "unfinished_deck" }).to).toBe("feed");
    expect(pushDestination({ type: "checkin_nudge", role: "sponsor" })).toEqual({
      to: "checkIn",
      role: "sponsor",
    });
  });
  it("falls back to the notifications list", () => {
    expect(pushDestination({ type: "new_kind" }).to).toBe("notifications");
  });
});

it("tells apart two deliveries of a reminder that reuses its id", () => {
  const tap = (date: number) =>
    pushTapKey({ date, request: { identifier: "checkin-nudge-applicant" } });
  expect(tap(1)).toBe(tap(1));
  expect(tap(1)).not.toBe(tap(2));
});
