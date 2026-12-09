# Referrals tab: Matches and Inbox merged

One tab replaces Matches and Inbox. Every relationship (an interest, a conversation, a referral) is one row, and each conversation shows its referral status at the top. It sits behind `REFERRALS_TAB_ENABLED` (`constants/config.ts`). Set it to `false` and the old Matches and Inbox tabs come back unchanged. The change is JavaScript only, so it ships as an OTA update in either direction.

**No backend changes were needed.** Everything it uses already existed when it was built (checked against the backend on 2026-12-08):

- The referral lists return `CHECKIN_STAGE` and `CHECKIN_UPDATED_AT`.
- `GET /api/referrals/<id>/checkins/` is readable by both parties.
- A match opens an ACTIVE conversation.
- Match and referral pushes carry `related_user_id` and `related_job_id`.

## Why

In the old layout, people had to check two tabs to answer one question: "where does this stand, and do I owe anyone something?" A match lived in Matches, the conversation in Inbox, and the referral's progress in a modal. Now one row answers that question, and the tab badge counts only what needs action.

## The list

Rows are grouped in this order:

| Group | What lands here |
|---|---|
| **Action needed** | Unread messages, new matches with no messages yet ("Say hello"), referrals that have gone quiet (no check-in for 7 days after being referred, 14 days while interviewing), interest waiting on you (sponsor requests, applicants or sponsors interested in you), and waitlisted roles where someone can now refer you. |
| **In progress** | Live conversations and referrals that need nothing from you right now. |
| **Waiting to hear back** | Interest you've sent and waitlisted roles. Shows 3, then "Show all N". |
| **Closed · N** | Unmatched conversations and finished referrals (hired, not selected, withdrawn). Collapsed by default. |

Inside "Action needed", rows sort by urgency: unread, then new match, then a quiet referral. Every other group is newest first.

Each row shows:

- the avatar or company logo
- the name and the role
- one line explaining why the row is there, or a quoted message preview
- a compact four-step stage bar: Matched → Submitted → Interviewing → Outcome
- one action pill (Update, View, Review) or a status chip

A long press (or the matching accessibility action) opens the referral details.

**The tab badge is the number of rows in "Action needed"**, so the badge and the list always agree.

## A conversation

A status card sits under the thread header. It has:

- the full stage bar
- one line saying what happens next or who last updated it and when
- a **Details** button, which opens the existing referral detail sheet
- an **Update** button, which opens the check-in for that referral only

Sponsors can also withdraw a referral from Details.

## Code map

| Piece | Where |
|---|---|
| Row building, grouping, stage and "gone quiet" rules (pure, unit tested) | `components/referrals/referralRows.ts` |
| Grouped list UI | `components/referrals/ReferralsSections.tsx` |
| Stage bar | `components/referrals/ReferralStageBar.tsx` |
| Status card inside a conversation | `components/referrals/ThreadStatusCard.tsx` |
| Tab badge | `components/referrals/useReferralsActionCount.ts` |
| List host: `MatchesView variant="referrals"` rendered through `MessagesView`'s `renderList` | `app/(tabs)/messages.tsx` |
| `/matches` redirects to the Referrals tab | `app/(tabs)/matches.tsx` |
| Push and notification routing straight into the conversation | `app/(tabs)/_layout.tsx`, `components/NotificationsFeedView.tsx` |

The route is still `messages`. Only the label changed, so deep links and push handlers keep working.

## Tuning

- How long before a referral counts as gone quiet: `STALE_REFERRED_DAYS` and `STALE_INTERVIEWING_DAYS` in `referralRows.ts`.
- Wording for each row's reason: also in `referralRows.ts`. It's covered by `components/referrals/__tests__/referralRows.test.ts`.
