# Brand moments: the door beyond the launch

The logo's door is the brand's one gesture. It appears at **thresholds**, where something opens for someone. It stays out of everyday screens: no tab bar, headers, cards or sheets.

| Door | Meaning |
|---|---|
| Opens | Something is here for you |
| Sealed | Nothing here yet |
| A breathing crack | Still working |
| Partly open | How far a referral has come: a little more per stage, fully open only at Hired |
| Easing shut | Nothing more right now (end of the daily deck) |

**How often decides how big.** Once per person (sign-up, Hired, signing a referral) gets a full-screen moment. Now-and-then wins (sponsoring a role, email verified, publishing a role) get about a second inside the flow. Weekly things (check-ins, the deck's end) get a small mark with no fanfare. Things people do many times a day stay a toast. Bad news (didn't move forward, withdrawn, role closed) never gets the door.

Geometry lives in `components/cinema/launchDoorPath.ts`. It provides `doorPath(p)`, where 0 is the sealed B and 1 is the logo, and the `swing` spring.

## Pieces (`components/brand/`)

| Piece | Use |
|---|---|
| `DoorMark` | The animated B. It has six modes: `sealed`, `open`, `swing` (one open with the latch tick), `breathe` (loader), `level` (stands open by `level`, easing between values) and `shut` (open, then eases shut once, silently). `doorForStage(index, count)` gives the level for a referral stage. It can also be driven by a `progress` shared value. |
| `DoorPop` | `ConfirmPop` whose B swings open. Only for real "a door opened" confirmations. Ordinary confirmations keep the check. |
| `HiredMoment` | Full-screen "You're hired." on ink, hosted in `app/_layout.tsx`. It is triggered by an applicant check-in at stage Hired. |
| `DoorPassage` | After sign-up, the sealed B opens and the camera walks through the doorway into Home. Started by `app/onboarding.tsx`. It is skipped under Reduce Motion. |
| `EmptyDoor` / `EmptyDoorState` | The sealed B in a soft circle, used as the empty-state glyph. |
| `useDoorArrival` | Makes the sealed B swing open for a moment when content replaces an empty state. Used on Referrals. |
| `DoorLoader` | The breathing crack. **Only** for loads that own the screen or sheet. Buttons and inline rows keep the stock spinner. |
| `DoorRefreshControl` + `DoorRefreshIndicator` + `useDoorRefresh` | iOS pull-to-refresh. The native control does the work with its spinner made transparent, and the door sits in the gap. Android keeps its stock spinner. |
| `SignedDoor` (`DoorThreshold.tsx`) | After hold-to-sign, the ivory B opens on the dark screen and paper floods out of the doorway into the receipt. Tap to skip; skipped under Reduce Motion. |
| `LogoHeader` | The welcome screen's logo, at the same spot, for sign-in, verify email and reset password. |

## Where it's used

| Moment | Where |
|---|---|
| `DoorPop` | Sponsoring a role (`SponsorRequestModal`) and work email verified (`WorkEmailVerificationModal`) |
| Hired | `ApplicantCheckInModal`, shown after the sheet closes |
| Passage | `app/onboarding.tsx` `handleComplete` |
| Empty states | Referrals (with the arrival opening), Messages, Matches and Notifications |
| Loader | Messages loading, Review-interest sheet loading and the verify-email check |
| Pull-to-refresh | Referrals (`MatchesView`) and Notifications |
| Logo header | `AuthScreen`, `app/verify-email.tsx` and `app/reset-password.tsx` |
| Signing a referral | `ReferralSigningScreen`: the `door` act between sign and receipt; the receipt's badge is the open B |
| Role published | `CreateJobSuccessScreen`: the `BroadcastMoment` icon is a swinging B (silent; the moment has its own beats) |
| Stage door | `CheckInStack` (badge on the card's logo, and the recap/overview pills) and the thread status strip (`ReferralStageBar` full) |
| Deck's end | `DeckDoneCard`: the caught-up badge's B eases shut |
