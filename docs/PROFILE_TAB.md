# Profile tab

The Profile tab is something you **finish once**. Your card sits on top, and you edit it by tapping the part you want to change. While the card has gaps, one **Up next** step sits under it and finishes that gap right there. Once the card is full, the tab goes quiet. The only exception is a short freshness check, months later.

Pillars this serves:
- **Applicant:** the card is their pitch. A sponsor decides from it alone.
- **Sponsor:** the card is their open door. Applicants decide whether to ask from it.

## Layout (top to bottom)

1. **Title + Preview pill.** Preview opens the full card exactly as the other side sees it (`ProfilePreview` inside an `EditorScreen`).
2. **`ProfileCardHero`.** This is the card, and every part of it can be tapped. Missing parts show as dashed "+ Add …" invitations. A segmented bar shows one progress figure, "N of M done", which turns green and reads "Complete" when the card is full.
3. **`ProfileNextStep`.** Shows one step at a time and finishes it in place where it can:
   - **Résumé** (applicants with no résumé): one upload fills experience, education and skills, and progress shows inline.
   - **Photo:** take a photo or choose one. Cancelling returns you to the card, not to the photo sheet.
   - **Bio:** an editable starter built only from what the person already gave us (title, years, latest company, skills). Nothing is saved until they tap Save.
   - **Prompts:** shows an unanswered example question, then opens the prompts editor.
   - **City:** Places autocomplete inline, or a typed "City, ST" if Places isn't available.
   - **Basics / Skills / Background:** opens the right editor.
   - **"Not now"** sends the step to the back of the line for this session. It only shows when another step is waiting.
   - **Tapping a gap on the card** brings that gap's step to the front.
4. **More on your card** (`SoftGroup`). Lists only what the top of the card doesn't show:
   - Applicants: experience, education, prompts, résumé, and name/title/contact.
   - Sponsors: roles you refer for, prompts, and name/title/contact.
   - The roles count appears only once My Roles has loaded `myJobs`. Until then the row stays neutral.
5. **Invite card,** with a reason that fits the person's side.
6. **Account:** the side switcher (dual sides), Notifications, Privacy & security, Help, and Premium rows when that's enabled.
7. **Log out,** as a quiet text link.

## Step order (`components/profile/profileSteps.ts`)

The order is résumé (applicant, none yet, background missing) → photo → bio → prompts (fewer than 2) → city → basics → skills → background.

**Progress:** `profileProgress` counts the required fields from `checkProfileCompleteness` plus one for prompts. That's 11 for applicants and 9 for sponsors.

## Freshness check

`freshnessNudge` fires when:
- the card is complete, and
- the later of "last résumé upload" and "last confirmed" is at least 180 days old.

What it asks:
- **Applicants with a résumé:** "Is your résumé still current?" → *Upload new résumé* / *Still current*.
- **Everyone else:** "Still {title}?" → *Yes, still there* / *I changed roles*.

`confirmedAt` is stored per account on the device (`utils/profileFreshness.ts`, AsyncStorage `profile:confirmedAt:<userId>`). It is recorded the first time a complete card is seen, so a new account is never asked on day one. It is device-local by design: on a new phone the clock simply restarts.

## Tests

- `components/profile/__tests__/profileSteps.test.ts`: order, progress, bio starter, freshness, queue ordering.
- `components/profile/__tests__/ProfileCard.test.tsx`: gaps are tappable, inline bio and city save, "Not now" rules, one-tap freshness confirm.
