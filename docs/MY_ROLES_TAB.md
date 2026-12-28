# My Roles tab

The sponsor's third tab (`components/JobsView.tsx`). Redesigned 2026-12 around
the sponsor pillar, *effortless to refer someone you'd vouch for*. The old
version had two segments (Browse / My Sponsored), a gate sheet, a four-step
sponsor modal, and a three-hop path from a role to connecting with someone.
The new tab is one page, with your roles first, and every action takes one sheet.

## Layout (top to bottom)

1. **Header**: "Your roles." with a quiet glass **+ New role** pill, which
   opens the create-from-link flow. Below it is one line from `rolesSubline`
   ("3 roles at Acme with your name on them.").
2. **Your roles**: `YourRoleCard`, ordered by `orderRoles`:
   - Each card has the title, then "City · posted N days ago", then **one
     sentence** with at most **one button**.
   - When someone is waiting, the card shows their faces and a name ("Maya
     and 2 more want your referral") with **Review**.
   - Only the first Review is ink. That's the page's one ink shape.
   - No logo: it's always the sponsor's own company.
   - `•••` opens the role's menu.
3. **Open at {company}**: `OpenRolesSection`:
   - Search, rows with an outlined **Sponsor** button, and "Show more".
   - A dashed **Not listed? Paste a job link** row.
   - An empty list shows one-tap did-you-mean company fixes.
4. **First run** (no roles yet): `FirstRoleCard` ("START HERE") takes the
   place of the list, with three open roles inline. The rest follow under
   "MORE OPEN AT …".

## Card states (`components/jobs/mine/yourRoles.ts`)

| State | When | Sentence |
|---|---|---|
| waiting | someone's pending | "Maya and 2 more want your referral" + Review |
| new | posted < 2 days ago, nobody yet | "Live. We'll tell you when someone asks." |
| quiet | older, nobody yet | "No one yet · open until Jan 20" |
| answered | people asked, all handled | "4 asked · you've answered everyone" |

Roles are ordered by state as listed. Ties put more people waiting first,
then the sooner close, then the newest.

Faces come from `getJobApplicantsLikes`:
- Fetched for up to 4 waiting roles, after the list paints.
- Cached at module level by role and pending count.
- If the fetch fails, the card falls back to the count wording.

## The sheets (`components/jobs/mine/`)

- **SponsorRoleSheet**:
  - "How do you know this role?" (On the team / Hiring manager / Elsewhere
    at {company}). The CTA stays disabled until one is picked.
  - "I can refer someone for it" switch, on by default.
  - An optional single take, mapped to insights via `promptAnswersToInsights`.
  - One tap: **Sponsor role**.
- **ReviewInterestSheet**: everyone who asked, waiting first.
  - **Connect** on each row. Once connected it shows **Say hi ›**, which
    opens the thread.
  - Tapping a person opens `ProfileDetailSheet`.
  - Connecting invalidates `["matchesScreen"]`, so Referrals clears that
    person too.
- **RoleMenuSheet**:
  - Edit details, then Replace logo, then **Stop sponsoring** last, in red.
  - Stop asks why with one-tap reasons (the same server values as
    `UNSPONSOR_REASONS`).
- **EditRoleScreen**:
  - Title, where (+ remote), pay ("$140k–$170k"), type chips, and the
    description folded.
  - Saves only the changed fields through `updateJob`.

## Stop with Undo

1. Stopping removes the role right away and shows a toast with **Undo**
   (`useToastStore.showToast(msg, variant, action)`).
2. `unsponsorJob` is only sent after 6 s.
3. The timers live at module level (`pendingStops`), so they survive the tab
   unmounting on blur. `refreshMyJobs` keeps a pending stop hidden.
4. If the call fails, the role comes back and an error toast says so.

## Create-from-link flow (`components/jobs/create/`)

There are three steps, as the sponsor counts them:

1. **New role**: paste the link. The copied-link chip starts reading in one tap.
2. **Check the details**:
   - The read screen moves on by itself, after a short "Got it".
   - Then the review: sentence-case labels, Type as chips, and the
     description folded to "N words · Read or edit".
3. **Add your take**: "Publish without one" replaces "add these later".
   Takes can't be added after publishing yet.

The success button reads "See it in your roles".

## Not built (needs server work)

- **Pass / decline** on someone who asked: no endpoint, so no button.
- **Closing dates** are not shown (2026-12-28): the server stores EXPIRES_AT
  but never closes a role on it (BACKEND_CHANGES_NEEDED §AH 11).
- **Keep it open / extend** a closing role: no endpoint. Cards still show the
  date.
- **Add or edit a take on an existing role**: insights aren't returned by
  `/api/jobs/mine/` and aren't editable via `updateJob`.

## Tests

- `components/jobs/mine/__tests__/yourRoles.test.ts`: states, ordering,
  sentences, dates, pay/type parsing, `roleEdits`.
- `components/jobs/mine/__tests__/myRoles.smoke.test.tsx`: the card, the
  sponsor, review and menu sheets, and the toast's Undo.
- `components/jobs/create/__tests__/createJobScreens.smoke.test.tsx`:
  updated for the new copy, type chips and folded description.
