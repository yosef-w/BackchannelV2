# Home deck — "one card, two sides" (2026-12)

Home is the most important tab. An applicant sees a role and a sponsor sees a person, but both cards are built from the same layers and materials, so the two sides feel like one product.

## The pillars this serves

- **Applicant:** access they'd never reach alone; seen as a whole person; told where they stand.
- **Sponsor:** effortless to refer someone they'd vouch for; time and reputation protected.

## The shared card (`components/home/shared/CardParts.tsx`)

Each card has the same seven layers, top to bottom:

| Layer | Applicant (JobBriefCard) | Sponsor (SponsorApplicantCard → ApplicantHeroCard) |
|---|---|---|
| Context chip | Status: Waitlisted / Sponsor requested / Applied | RoleChip: "Asked for …" / "Suggested for …" (role switcher) |
| Hero | Company logo on warm paper with grain (`shared/PaperLight.tsx`) | Full-bleed photo, with a dark fade placed just above the name |
| Where you stand | Skills list in the read (the hero's skill-count tag was removed) | "Strong match", now in the strip ahead of the fit count. It stays on the photo only when there's no strip. |
| Serif headline | Role title, on the paper | Name, on the photo |
| Ledger (on paper) | 2×2: Salary · Where · Level · Type | A fact band joined under the photo (`FactBand`): up to three of Experience · Comp · Work style · Seeking. `factBandLayout.ts` picks 3 or 2 columns from real glyph widths, or a 2-row list at accessibility text sizes. Facts that don't fit go to "More details" in the read, so none are lost. |
| ConnectionStrip (joined under the hero) | "Your way in · Daniel can refer you" → opens the sponsor's card. With no sponsor: "No sponsor yet · Ask, and we'll find you one" | "For your role · ● Strong match · Fits 4 of 5 · level is a step up" + "Asked for your referral 2d ago" / "Hasn't asked yet. Connect invites them." Tapping it opens the fit table. |
| The read | Sponsor's note first, then the brief and skills | About, experience, education, … |

If you change a material in CardParts (corner radius, glass recipe, ledger type), both sides change together. The hero measures the strip's height, so hero and strip together still end above the floating decision pills (`stageLayout.heroPhotoHeight`).

The text for the sponsor's tag and strip comes from `sponsorStanding()` in `sponsor/facts.ts`. The applicant's comes from `fitLine` in `applicant/jobFacts.ts`. Both follow the data honesty rule: no count when nothing compares, and no "asked" when they didn't.

## Decisions (HomeView)

- **Pass has Undo.** The deck moves on at once. The feed action and its analytics are sent after `UNDO_MS` (5s, under the toast's 5.5s). Undo cancels the send and steps the deck back. Only one decision waits at a time: a new decision, a role switch, or Home unmounting sends the waiting one straight away.
- **Ask for a sponsor is one tap.** It replaced "Waitlist" and the two-step GetSponsorModal, which is deleted. It uses the same Undo window. `commitAsk` then sends request-sponsor and join-waitlist together, and marks only the call that succeeded.
- **Quiet connect (sponsor).** A sponsor sees the full-screen match celebration only on their first connect ever (AsyncStorage `home.sponsorFirstConnectCelebrated`). After that a match shows the toast "Connected with Maya." with a "Say hi" button. Applicants always get the celebration.
- **Gates that remember** (`heldDecision.ts`):
  - Only accepts are gated. A pass tells nobody anything.
  - When a gate stops an accept, the decision is held. It is sent when the gate clears: the profile becomes complete, or the work email is verified. The toast says "Your interest in Stripe went out."
  - A slim `GateLine` above the card says what's left before that ("Finish your card to send interest · 2 left").
  - The gate sheets name who the decision is held for ("Finish your card, then Daniel sees it").
  - Held decisions live in memory only. A cold start forgets them on purpose.

## Sponsor deck order (`sponsor/deckOrder.ts`)

- People who asked for the sponsor's referral come first. The sort is stable, so the server's ranking still decides the order within each group.
- `SponsorDivider` sits before the first suggested card: "That's everyone who asked for Product Designer". It offers two next steps:
  - Switch to another role where people are waiting.
  - "See N more we think fit".
  It is shown in place of a card, so the deck index doesn't move.
- `roleToOpen`: a remembered role keeps its place unless nobody is waiting on it and someone is waiting on another role. This check runs once, on the first myJobs hydration, and only before the first decision.

## Done card

`DeckDoneCard` takes one `upNext`, and a fresh match outranks it.

- **Sponsor:** "4 asked for Staff Engineer · Switch".
- **Applicant:** "Sponsors read your card next · Open my card". This shows only after they sent interest.

## Known server gaps (designed around, not hidden)

- There is no decline API, so an applicant is never told about a pass.
- Held decisions are client-side only.
- `likesCount` on other roles can be stale until myJobs refetches.
