# Referrals tab: Matches and Inbox merged

One tab replaces Matches and Inbox. Every relationship (an interest, a conversation, a referral) is one row, and each conversation shows its referral status at the top. It sits behind `REFERRALS_TAB_ENABLED` (`constants/config.ts`). Set it to `false` and the old Matches and Inbox tabs come back unchanged. The change is JavaScript only, so it ships as an OTA update in either direction.

**No backend changes were needed.** Everything it uses already existed when it was built (checked against the backend on 2026-12-08):

- The referral lists return `CHECKIN_STAGE` and `CHECKIN_UPDATED_AT`.
- `GET /api/referrals/<id>/checkins/` is readable by both parties.
- A match opens an ACTIVE conversation.
- Match and referral pushes carry `related_user_id` and `related_job_id`.

## Why

In the old layout, people had to check two tabs to answer one question: "where does this stand, and do I owe anyone something?" A match lived in Matches, the conversation in Inbox, and the referral's progress in a modal. Now one row answers that question, and the tab badge counts only what needs action.

## The list (queue redesign, 2026-12)

The tab is a queue, not a ledger. From the top:

| Piece | What it does |
|---|---|
| **Momentum strip** | Three numbers. Applicants: Your move · In motion · Interviewing. Sponsors: Your move · Referred · Hired. |
| **Up next card** | One person at a time from "Your move": who they are, what's going on in plain words, and the button that **finishes** it. "1 of N" dots, plus **Not now** (moves it to the back until the next app launch). |
| **Also your move** | The rest of the queue. Tapping a row brings it up to the card. |
| **In motion** | Matched or referred and moving; nothing to do. Tapping opens the thread as before. |
| **Waiting to hear back** | Interest you've sent and waitlisted roles. Shows 3, then "Show all N". |
| **Show N closed** | A quiet link. Unmatched conversations and finished referrals sit behind it. |

When nothing is waiting, the card becomes "You're all caught up" with one button (applicant: Find more sponsors; sponsor: See today's applicants).

"Your move" is the same set as the old "Action needed": unread messages, new matches with no messages yet, referrals that have gone quiet (7 days after being referred, 14 while interviewing), interest waiting on you, and waitlisted roles that now have a sponsor. Rows sort by urgency: interest and unread first, then new match, then quiet. Every other group is newest first.

Sections sit in soft grey cards (`Glass.group`) with hairlines only **between** rows, so a rule never sits on top of another rule.

Each row shows the avatar (gradient initials when there's no photo), the name, the role, and **one** plain status line (`row.what`), such as "Sent you a message", "Referred · with the hiring team" or "No update in 9 days". Rows in "Your move" end with the verb; other rows end with a chevron. A long press opens the referral details.

### What the card's button does

| Row | Button | What happens |
|---|---|---|
| A sponsor wants to refer you / an applicant wants your referral | **Connect** | Likes back right there. No profile to open first. Sponsors also see **Why they fit**: the applicant's skills that the role lists, what they're looking for, and where they are. |
| An applicant asked you to sponsor a role | **Review** | Opens the sponsor-request sheet. It's a multi-step flow, so it can't be one tap. |
| Unread message | **Reply** | Opens the thread. Sponsors who haven't referred yet also get **Refer {name}**, which opens the thread with the referral flow already up. |
| New match, nobody has spoken | **Say hi** | Opens the thread with a suggested opener already typed. It's editable and is never sent automatically. |
| Quiet referral | Status chips | One tap saves it: Still waiting / No change, Interviewing / Next round, Got an offer, It ended (Offer adds Hired). **More options** opens the full check-in sheet. |
| A waitlisted role now has a sponsor | **Find it** | Goes to today's roles, where that sponsor can be connected with. |

"How it works" (a glass pill in the header) opens a four-step sheet for each side and explains "Your move".

**The tab badge is the number of rows in "Your move"**, so the badge and the list always agree.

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
| Row kind / status line / verb (`kind`, `what`, `verb`) | `components/referrals/referralRows.ts` (`describeRow`, `stageWhat`) |
| Up next copy, status chips, fit lines, queue order, momentum (pure, unit tested) | `components/referrals/upNext.ts` |
| Up next card | `components/referrals/UpNextCard.tsx` |
| One-tap check-in (same API, cache and analytics as the sheets) | `components/referrals/quickCheckIn.ts` |
| "How it works" sheet | `components/referrals/HowItWorksSheet.tsx` |
| Opener draft / open-the-referral-flow handoff to the thread | `components/messages/threadIntent.ts`, `components/messages/conversationStarters.ts` |
| Queue list UI | `components/referrals/ReferralsSections.tsx` |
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
