# Backend Changes Needed

**Last updated:** 2026-12-28 (§AH added; the rest as of 2026-12-16). Every item rechecked: the backend's `main` is unchanged since `78c0630` (2026-12-08, the dual-sides series), so every code item below is still open. Live checks against prod were rerun on 2026-12-16 where noted. Anything shipped, answered or no longer relevant has been removed; what already shipped is recorded in git and the backend's `docs/KNOWN_ISSUES.md`.

**App status:** version 1.0.4 (build 36) was submitted to App Review on 2026-12-16. Reviewers use the production server, so **please don't change prod behavior (especially `DUAL_SIDES_ENABLED`) until Apple approves.**

**Frontend repo:** `BackchannelV2` · **Backend repo:** `Nico-Rode/BackChannel`

## At a glance

| # | What | Type | When |
|---|---|---|---|
| §AH | Bugs found in the 2026-12-28 full walkthrough | Code | Items 1 to 6 before launch, rest soon after |
| §AF | Dual sides: three fixes, then test on dev, then turn on | Code + ops | Before `DUAL_SIDES_ENABLED` goes on in prod |
| §AG | Listings only for the sponsor's own company | Code | Before dual sides goes on in prod; ideally now |
| §OPS | Production settings and DNS: email, links, feed flags | Ops, no code | Before launch |
| §WEB | Move the public site (privacy, terms, support, app links) to `backchannel.it.com` so we can retire Netlify | Website | Before launch if possible; otherwise soon after |
| §AE | `backchannel.it.com` universal-link file (part of §WEB) | Ops | With §WEB |
| §AA | Dev database has no ATS jobs or personas | Ops | Before dual-sides testing on dev |
| §AD | Moderation and account safety | Code + counsel | Before launch (counsel item), rest soon after |
| §W | Two privacy-policy confirmations | Yes/no answers | Before launch |
| §V | Security leftovers (low), plus the Django security bump (PR #217) | Small code / config | Soon after launch |
| §L | Drop unused personal-data columns | Migration | Soon after launch |
| Later | Lifecycle emails, referral tracking, Premium social proof, sponsor-card fields | Code | Post-launch |

---

## §AH — Bugs from the full walkthrough 🔴 New, 2026-12-28

Every flow was exercised against a local copy of `main` (`78c0630`). Unless marked otherwise, each item was reproduced with live requests. The app now works around the ones it can, and those workarounds stay correct after the server is fixed.

**Before launch**

1. **Sign-up fails when two people share the part before the @.**
   - *Scenario:* jane.doe@gmail.com exists, then jane.doe@yahoo.com signs up and gets 400 `Username already in use`. The app has no username field.
   - *Where:* `services/auth.py` `_validate_registration`.
   - *Fix:* make the username unique on the server, as SSO does with `_synth_username`. The app now adds a random suffix, but older builds don't.
2. **`GET /api/likes/jobs/` returns 500 for some applicants.**
   - *Scenario:* an applicant likes one role with a salary and one without. Every later call fails with `Out of range float values are not JSON compliant: nan`.
   - *Where:* `services/matching.py` `get_liked_jobs`.
   - *Fix:* pass the rows through `sanitize_for_json`.
3. **Threads over 100 messages never return the newest ones.**
   - *Where:* `queries/messaging.py` `get_messages` uses `ORDER BY CREATED_AT ASC LIMIT`.
   - *Fix:* select newest first with the limit, then reverse.
4. **"Can refer you" ignores the sponsor's own answer.**
   - *Scenario:* a sponsor turns on "I can refer someone for it". Applicants still get `can_provide_direct_referral: false`, because it is read from the profile's `REFERRAL_ELIGIBLE`, which the app never sets. The reverse is wrong too.
   - *Where:* `queries/jobs.py` `get_sponsor_info` and the sponsored pack.
   - *Fix:* use `job_postings.CAN_REFER` for that job.
5. **Company matching is a substring match.**
   - *Scenario:* a sponsor at "Zentrix" sees roles from "Zentrixia Labs", can sponsor them, and receives that company's sponsor requests.
   - *Where:* `browse_silver_jobs` and `get_sponsor_requests_received` use `ILIKE '%name%'`.
   - *Fix:* use the word-boundary match in `privacy._company_regex`, and enforce it in `sponsor_job`.
6. **Sponsor requests never close.**
   - *Scenario:* the sponsor says yes, and the request stays `ACTIVE` through the match, the referral and the hire, for every sponsor at the company. There is also no way to decline.
   - *Fix:* stop returning a request once this sponsor has sponsored that job, and add a decline endpoint.

**Soon after launch**

7. **Waitlisted roles** (`get_waitlisted_jobs`): two sponsors on one role return the same `waitlist_id` twice, and an inactive ATS role returns null `title` and `organization`. De-duplicate, keep the title, and return an `expired` flag. Also drop roles the applicant has already liked or matched.
8. **`PENDING_LIKES_COUNT` ignores passes**, so a sponsor who passed on all three people still sees "3 asked". Exclude applicants with a `PASSED` feed row.
9. **Nudging a sponsor request notifies nobody.** A repeat call returns "You have already requested a sponsor for this job" with `notified_count: 0`. Allow a re-notify with a cooldown. The app hides Nudge until then.
10. **The same role can appear twice in one deck**, once sponsored and once as an unsponsored ATS role. `fetch_ats_pack` should skip jobs with an active `job_posting`.
11. **`EXPIRES_AT` is never enforced.** Expired roles stay listed and likeable. The app no longer shows a closing date. An expiry job and an extend endpoint would let us bring it back.
12. **`total_count` is always the page size**, because `_extract_total` looks for `_total_count` and columns come back uppercase. Browse also sorts only by date, so roles repeat or go missing between pages. Must be fixed before the applicant Jobs tab is turned on.
13. **Verification links:** a second tap on a used link returns 400 although the email is verified. Return "already verified". Resend also has no path for work emails.
14. **Message notifications** are always titled "New Message" and stay unread after the thread is read. Put the sender's name in the title and mark them read in `get_history`.
15. **Withdrawing a referral notifies nobody.** The app no longer says it does. Add the notification if you want the applicant told.
16. **Titles over 255 characters return 500 on edit.** ATS titles can be up to 500.
17. **The work-email check exists only on the app's Home screen.** A sponsor with an unverified work email can still match through other screens. If the rule matters, enforce it on like.

**Added by the follow-up sweep, same day.** These were found by reading `main`, not by live requests.

18. **People without a last name show as "Maya None".** Apple sign-in can create an account with no name.
    - *Where:* `queries/jobs.py` `get_sponsor_info` and `services/checkins.py` (two notification texts) format a null into the string. `_format_name` in `services/matching.py` has the opposite problem: it drops the first name when only the last is missing.
    - *Fix:* join only the parts that exist. The app now asks for a missing name at sign-up and hides "None" where it can, but not inside notification text.
19. **Reading a résumé overwrites the person's own name and bio** (`classify_resume`). Fill those only when they're empty. The app now puts them back afterwards.
20. **Blocked people still appear in sponsor requests.** `get_sponsor_requests_received` has no block filter; the likes and browse queries do. Use the same one here, and leave blocked sponsors out of `find_sponsors_by_company`.
21. **Posting the same link twice creates two roles.** `create_job_from_url` has no duplicate check. Return the sponsor's existing active role for that URL.
22. **The 10 per hour limit on `create_job_from_url` also counts links that never use the LLM.** Apply it only when `rawText` is used. `rawText` is also ignored when title and company are sent, so a partly read page loses its description.
23. **Long values return 500 on create.** `job_postings.title`, `company` and `location` are `VARCHAR(255)` with no length check in `create_job` or `create_job_from_url`. `logo_url` is `VARCHAR(255)` in the schema while the edit endpoint accepts 2,000 characters. Please check the live column width.
24. **A chat goes unread while its reader has it open.** `insert_message` always sets the other side's unread flag. The app clears it with an extra history call; skip the flag when that person is connected to the thread.
25. **Conversation paging needs a tiebreaker.** `list_conversations_for_user` sorts only by last message time, so threads with no messages can repeat or go missing between pages. Add `CONVERSATION_ID` to the sort.
26. **Add `OPEN_TO_REFERRALS` to the public profile and the applicant's `CURRENT_ROLE` to conversations.** The app has a place for both.
27. **Stored listings may contain `&amp;` and `<p>`.** Older app versions saved them that way. The app cleans them when showing them; a one-off cleanup of `job_postings` would also fix notifications.

---

## §AF — Dual sides: fix three things, then turn it on 🔴 Before prod

**Context.** Dual sides lets a sponsor add a second, private job-search profile to their account and switch between the two. The promise that makes it work is **nobody at their own company can ever see that they're looking**. Your series (PRs #209, #211–#215) is merged and deployed. We reviewed it against the app on 2026-12-08 and 12-09. The contract matches (header, roles, add-a-side, summary, push `role`, per-side scoping), and the app needed only small fixes, which are done.

**Why the flag matters.** The app's dual-sides screens are already live in production. They stay hidden until `GET /api/profile/` returns `ROLES`, which only happens with `DUAL_SIDES_ENABLED` on. So turning the flag on in prod launches the feature for every sponsor immediately, with no app release. It's off on dev and prod today. Prod was rechecked on 2026-12-16: the demo sponsor's `GET /api/profile/` has no `ROLES`. **Keep it off in prod at least until App Review approves 1.0.4**, because the reviewer is testing against prod.

**Fix before the flag goes on in prod:**

1. **A coworker can find out someone is job hunting (privacy, must fix).**
   - *Scenario:* Rachel and Bob both work at Duolingo. Rachel turns on her job-search side. Bob, as a sponsor, creates a listing under another company's name, say "Coursera". The own-employer checks compare the *job's* company (Coursera) with Rachel's employer (Duolingo), see no match, and let her see and like it. Bob then gets a `job_like` push with her name and sees her in his interested applicants.
   - *Where:* `privacy.is_own_employer_company` on like, waitlist and request-sponsor, and the own-employer exclusion in the applicant job pack and browse. All of them only look at the job's company.
   - *Fix:* also exclude, and refuse with the same 400, sponsored jobs whose **sponsor** works at the caller's employer. Use the same company and work-email-domain comparison (`employer_fingerprint`) the sponsor deck already applies to the viewer.
   - §AG below closes the most common route (a sponsor posting for another company), but this check should exist regardless.
2. **The employer check fails open.**
   - *Where:* `employer_fingerprint` returns `(None, None)` if the sponsor-profile lookup throws, and `fetch_profile_pack` then runs with no employer exclusion at all.
   - *Effect:* during a brief database error, a coworker's deck can show the dual account.
   - *Fix:* fail closed for privacy. On a lookup error, either return an error (the app already handles a failed pack) or exclude every applicant who also holds a sponsor side for that request.
3. **The per-side bio is saved but never shown to anyone else.**
   - *Where:* `PATCH /api/profile/update/` correctly writes a dual account's bio to `applicant_profiles.bio` / `sponsor_profiles.bio`, and `GET /api/profile/` reads it back to its owner. But the two places other people see a bio still read the shared `user_profiles.BIO`: `queries/profiles.get_public_profile` (`up.BIO`; the sub-profile queries don't select `BIO`) and `fetch_profile_pack` (`up.BIO`).
   - *Effect:* sponsors see the bio Rachel wrote as a sponsor on her job-search card, and the job-search bio she writes never appears.
   - *Fix:* select `BIO` in both sub-profile queries, and show the bio of the side being shown, using the same rule `get_profile` already uses. The added (job-search) side shows its own bio with no fallback. The original side shows its own, falling back to the shared one. In the pack: `CASE WHEN EXISTS (SELECT 1 FROM user_info.sponsor_profiles s WHERE s.user_id = ap.user_id) THEN ap.BIO ELSE up.BIO END`.

**Then:**

1. Turn `DUAL_SIDES_ENABLED` on in **dev**. It also needs dev data to be testable (§AA).
2. We run the end-to-end checks in the app. The checklist is in `docs/DUAL_SIDES.md` "Needs testing". The key cases:
   - two accounts at the same company
   - a coworker-created listing (fix 1)
   - a push for the side that isn't open
   - both inboxes and referral lists staying separate
3. Then turn it on in prod when Yosef says go.

A dev sponsor login (or the `rachel.adler` persona's password) would let us run step 2 ourselves.

---

## §AG — A sponsor can only post roles at their own company 🔴 New, 2026-12-09

**Context.** Sponsors can create a listing by pasting a link to any job posting. Today the company on that listing is whatever the page says or whatever the sponsor types: `create_job` and `create_job_from_url` take `company` from the request, and the AI fallback reads it from the page text. So a Duolingo sponsor can post a Coursera job. That's the root of §AF fix 1. It also doesn't fit the product, because a sponsor's value is referring people into the company they work at. **Decision (Yosef, 2026-12-09): listings are for the sponsor's own company only.** Parent and sister companies (a Meta sponsor posting an Instagram job) are out of scope for now; we'll revisit them later.

**What the app already does (shipped in PR #33, live in production):**
- The company on a new listing is locked to the sponsor's `sponsor_profiles.COMPANY`. It's shown locked on the review step and always sent as `structured.company`.
- After the link is read, the app checks whether the posting is for another company. If it is, the sponsor gets a clear "you can only post roles at Duolingo" message and a way to paste a different link before filling anything in.
  - *Signals it uses:* the posting's structured company name, and the link (a hiring-site path or subdomain such as `boards.greenhouse.io/duolingo` or `duolingo.wd5.myworkdayjobs.com`, or the company's own careers domain).
  - *Rule:* it only stops a link when something points to another company **and** nothing points to the sponsor's.
- A sponsor with no company on file is asked to add one first.

**What the server needs to do (the real guarantee; old app versions and direct API calls skip the app's check):**

1. In `create_job` and `create_job_from_url`, **ignore the request's `company`** and always store the sponsor's own `sponsor_profiles.COMPANY`. Do the same for the company the AI fallback extracts.
2. **Refuse an obvious mismatch** with `400 {"error": "You can only post roles at your own company"}`. The app shows a friendly message for any error containing "your own company".
   - *Obvious mismatch:* the posting's structured company, or the company in the link (hiring-site slug or careers domain), clearly names another company, and nothing names the sponsor's.
   - *Suggested comparison:* `_normalize_company` plus the word-boundary match `privacy._company_regex` already uses, and the sponsor's work-email domain against the link's host.
   - *When unsure, store it and let it through.* The company is forced to the sponsor's anyway.
3. **A sponsor with no company** gets `400` (browse already requires one: "Please add your company to your sponsor profile before browsing jobs").
4. **Existing listings:** please run a one-off report of active sponsored jobs whose `COMPANY` doesn't match the sponsor's company, so Yosef can decide what to do with them. Don't change any automatically.

---

## §OPS — Production settings and DNS 🟠 Before launch, no code

Things only someone with access to the DigitalOcean app and DNS can do. **Please reply with which are already done.** We can't see env values from the repo.

| Setting | Value | Status |
|---|---|---|
| `SUPPORT_EMAIL` | `support@backchannel.it.com` | Not verifiable from here |
| `MODERATION_ALERT_EMAIL` | `support@backchannel.it.com` | Not verifiable. Until it's set, report alerts go nowhere (the server only logs a startup warning). |
| `DEFAULT_FROM_EMAIL` | `BackChannel <noreply@backchannel.it.com>` | Not verifiable |
| SPF + DKIM TXT records for `backchannel.it.com` | Google Workspace values | **Still missing** (rechecked 2026-12-16): MX points at Google, but the domain has only a site-verification TXT and `p=none` DMARC, no SPF or DKIM. Without them, verification and reset emails are likely to land in spam. |
| `FRONTEND_URL` | `https://backchannelapp.netlify.app` (it serves the verify/reset pages and the app's universal-link file today) | Not verifiable. The code default is `http://localhost:3000`, which would break every email link. Moves to `https://backchannel.it.com` as part of §WEB. |
| `FEED_SCOPE_SPONSOR_DECK`, `FEED_SCOPE_APPLICANT_DECK` | `true` once they look right on dev | Off by default. Both top up from the unfiltered pool, so neither can empty a deck. Tell us when each is on so we know which decks testers see. |
| `DUAL_SIDES_ENABLED` | Dev first, prod later | See §AF |

---

## §WEB — Make `backchannel.it.com` the only website, then retire Netlify 🟠 New, 2026-12-16

**Context.** `backchannelapp.netlify.app` started as the beta testers' checklist. Since then the app and the App Store listing have come to depend on it: the privacy policy, terms, support page, invite links and the iPhone link file all live there. **Decision (Yosef, 2026-12-16): `backchannel.it.com` becomes the single home for all of it, and the Netlify site gets retired.** Netlify's source is in the `yosef-w/BackChannel-Netlify` repo (branch `main`). Copy anything from there.

**What `backchannel.it.com` serves today** (checked 2026-12-16): the homepage, `/verify-email` and `/reset-password` work. Everything else below returns 404, and the site has no favicon.

**What's on Netlify, who depends on it, and where it should go:**

| Netlify page | What it is | Who depends on it | New address |
|---|---|---|---|
| `privacy.html` | Privacy Policy | The app (sign-up and Account), the App Store listing (required field), the App Store description | `/privacy` |
| `terms.html` | Terms of Service | The app (sign-up and Account), the App Store description | `/terms` |
| `support.html` | Support page: contact email + FAQ (delete account, report/block, password reset, sponsor verification…) | The App Store "Support URL" (required field; Apple checks it has contact info) | `/support` |
| `open.html` + `_redirects` | Page shown when someone taps a BackChannel link without the app: explains the link and offers "Open in BackChannel" / App Store | Invite and shared-job links the app sends (`/invite/*`, `/job/*`) | Serve it at `/job/*` and `/invite/*` |
| `.well-known/apple-app-site-association` | The file that makes iPhones open our links in the app | Every email and invite link | See §AE below |
| `home.html` | Public landing page with an App Store button (built for launch, not yet the front page) | Nobody yet | Fold into the existing homepage |
| `index.html`, `applicant.html`, `sponsor.html` | Beta tester checklist (TestFlight + Discord) | Current beta testers | Drop, or `/beta` if we keep recruiting testers |

**What we need on `backchannel.it.com`, and why each one matters:**

1. **`/privacy` and `/terms` pages.**
   - *Why:* Apple requires a working privacy-policy link on the App Store listing, and the app links to both pages at sign-up and from Account. If the link ever breaks, Apple can pull the listing or reject the next update. Users also have to be able to read what they agreed to.
   - *How:* copy the text word for word from `privacy.html` / `terms.html` and restyle freely. The wording was rewritten to match what the product actually does (§W depends on it staying accurate), so check with Yosef before changing any of it. Keep the "Last updated" dates and `support@backchannel.it.com` as the contact.
   - Add **301 redirects from `/privacy.html` and `/terms.html`** to the clean paths. *Why:* then any link that only swaps the domain still works.
2. **A `/support` page.**
   - *Why:* the App Store's "Support URL" is a required field, and App Review checks that it leads to a real way to contact us. A support link with no contact details is a common rejection reason; we fixed exactly that for this submission. The page also answers the most common questions (delete account, report/block, password reset, sponsor verification) so fewer of them land in the inbox.
   - *How:* copy `support.html` as-is, plus a 301 from `/support.html`.
3. **The iPhone link file and the "open in the app" pages (details in §AE below).**
   - *Why:* every email link (verify email, reset password) and every invite or shared-job link should open straight in the app when it's installed. iOS only does that if the domain serves Apple's link file. Without the fallback pages, someone who taps an invite without the app gets a 404 instead of being told what it is and where to download it, and that's exactly the person an invite is meant to convert.
   - *Today:* all of this works on Netlify; on `backchannel.it.com` the file and `/job/*`, `/invite/*` return 404.
4. **Homepage: App Store badge and footer links.**
   - *Why:* once the app is live, `backchannel.it.com` is the address on the App Store listing ("Marketing URL"), in our emails and in anything we share, so it's where people go to download the app. Footer links to Privacy, Terms and Support are what Apple, users and anyone checking us out expect to find on a company site.
   - *How:* badge links to `https://apps.apple.com/app/id6762495044`. That link returns 404 until the app's first public release (it's in App Review now), then works by itself. `home.html` on Netlify has launch copy you can reuse.
5. **Logo, favicon and link previews.**
   - *Why:* the Netlify site never had a logo or icon, so a browser tab or bookmark shows a blank page icon, and links shared in Messages, Slack or LinkedIn show a bare URL. Branded previews make invite and job links look trustworthy, which matters for an app built on strangers vouching for each other.
   - *How:*
     - a favicon and an `apple-touch-icon` made from the app icon (`assets/images/icon.png` and `assets/images/favicon.png` in this repo)
     - the wordmark in the header
     - `og:title`, `og:description` and an `og:image` on the homepage and the "open in the app" page
6. **Reply with the live URLs when done.**
   - *Why:* we check each one (status code, content type, the link file's exact body) before pointing anything at it. Switching the app or the App Store listing to a page that isn't right yet would break links for real users.

**What we do once those are live (in this order, nothing for you except step 3):**

1. **App:** point the Terms and Privacy links (`constants/config.ts`) and the invite link (`lib/invite.ts`) at `backchannel.it.com`. This is a JS-only change, so it ships as an OTA update with no App Store review. The app already trusts both domains for links (`app.json`), so no new build is needed.
2. **App Store Connect:** change the Privacy Policy URL, the Support URL and the description's links to the new addresses. We'll do this only when the app isn't mid-review.
3. **You:** switch `FRONTEND_URL` to `https://backchannel.it.com` (§OPS), once §AE checks out. *Why:* that setting decides which domain the server puts in verify and reset emails.
4. **Netlify:** replace every page with a 301 redirect to its new address.
   - *Why not delete it straight away:* app builds already on phones, invites already sent and old emails still point at Netlify.
   - Keep the redirects up for a few months. Then delete the site and drop the Netlify domains from `app.json` in a later native build.

---

## §AE — `backchannel.it.com` needs the universal-link file 🟢 Part of §WEB

**Context.** Email links (verify email, reset password) are regular `https://` links that open straight in the app when it's installed. That only works if the domain serves Apple's association file. Today we use the Netlify host, which works (confirmed again 2026-12-16: the file returns 200 JSON). `backchannel.it.com` is the intended long-term home, and the app already trusts both hosts, so switching needs no app rebuild. But `https://backchannel.it.com/.well-known/apple-app-site-association` still returns **404 HTML** (rechecked 2026-12-16). The domain now points at the Django app (its `/verify-email` page answers), so this can be served from Django.

1. **Serve `/.well-known/apple-app-site-association`** with HTTP 200, `Content-Type: application/json`, no redirect, exactly this body (copied from the working Netlify file):
   ```json
   {
     "applinks": {
       "details": [
         {
           "appIDs": ["ZWFR8LC25W.com.yosefwolday.backchannelv2"],
           "components": [
             { "/": "/verify-email" },
             { "/": "/reset-password" },
             { "/": "/job/*" },
             { "/": "/invite/*" }
           ]
         }
       ]
     },
     "webcredentials": { "apps": ["ZWFR8LC25W.com.yosefwolday.backchannelv2"] }
   }
   ```
2. **Make sure Cloudflare doesn't challenge `/.well-known/*`.** Bot Fight Mode or a WAF rule silently breaks Apple's check.
3. **Pages for people without the app at `/job/*` and `/invite/*`.** `/verify-email` and `/reset-password` already exist. The Netlify repo's `open.html` can be reused.

Check with `curl -sI https://backchannel.it.com/.well-known/apple-app-site-association` (expect 200, `application/json`, no `location:`), then tell us and we'll switch `FRONTEND_URL`.

---

## §AA — Dev database has no ATS jobs or test personas 🟠 Before dual-sides testing

**Context.** The app's development builds can point at `backchannel-dev`, but its database has almost no data. The 2026-12-08 integration gate on dev reported "No SILVER_JOBS found" and "No ATS job ID found". So on dev the marketplace is empty and the decks are thin, and we can't properly test dual sides there (§AF), which is exactly what dev is for. The ATS import (`scripts/ats_etl.py`) and the staleness purge only run as scheduled jobs on the prod app.

1. **Backfill once:** `python scripts/ats_etl.py --max-pages 2` against the dev database.
2. **Seed personas:** `python manage.py seed_personas --execute` against dev. That includes the dual-side `rachel.adler`.
3. **Keep it fresh:** add `ats_etl` (daily, `--max-pages 2`) and the purge as scheduled jobs on the dev app, or copy `ats.silver_jobs` nightly from prod (no user data in that table).

---

## §AD — Moderation and account safety 🟠

**Context.** App Review and basic safety need a working way to act on reports. Already done and removed from here: richer alert emails, report evidence snapshots, withdrawing referrals on report, deactivated accounts blocked from refresh and SSO, the health endpoint no longer leaking errors.

1. **Reports can only be handled through the JSON API.** There's no reports page among the admin templates (dashboard, users and personas exist), so resolving a report means hand-crafting a request. And deactivating isn't a ban: the person can sign up again with a new email (easy with Apple's Hide My Email). **Ask:** a simple admin reports page with "resolve" and "resolve + deactivate" buttons, and consider blocking re-registration by SSO subject.
2. **Counsel: CSAM / NCMEC duty** (no image scanning, photos are public links, no login IPs stored). Counsel should confirm the reporting duty and process **before launch**.
3. **No global push kill switch,** and no documented Sentry alert rules or uptime monitors (suggestions in our `docs/ops/INCIDENT_PLAN.md`).
4. **Open chat sockets aren't closed on deactivation.** Low: sends already fail with 403 and reconnects fail.

---

## §W — Two privacy-policy confirmations 🟢 Yes/no answers

**Context.** Our privacy policy has to describe what the server does with data. Two things we can't confirm from the app side:

1. **Snowflake Cortex autofill** (`/api/autofill/`, Mistral Large 2). The app never calls it, so the policy names Anthropic as the only AI provider. Is anything else calling it in production? If a feature using it ships, the policy has to be updated first.
2. **Job-search text.** Are applicant search queries (`title` / `location` on browse) logged or kept on the server? If yes, we add "search history" to the policy.

---

## §V — Security leftovers 🟢 Low, soon after launch

Rechecked 2026-12-16; all still present (API docs still return 200 on both `oyster-app-4pg5w.ondigitalocean.app` and `backchannel.it.com`).

- **Merge Dependabot PR #217** (Django 5.2.18 → 5.2.20, open since 2026-12-13). Django patch releases are usually security fixes. It's a small bump, but please do it after App Review approves, not during.

- **API docs are public in prod.** `GET /api/schema/` and `/api/docs/` return 200. Consider gating them behind admin login.
- **`ACTION_TOKEN_DUAL_READ` defaults to `true`.** The migration window is long past: set it to false and delete the legacy readers.
- **`?token=` WebSocket fallback** (`ws_auth.py`). The app uses the subprotocol on every current build, so this can go once the oldest build testers have is retired. We'll confirm.
- **Sentry `traces_sample_rate=1.0`.** Cost, not security; lower it before real traffic.
- **Profile photos are public links** (accepted for launch and disclosed in the policy; `KNOWN_ISSUES` 1c). Move them to private and presigned like résumé photos, post-launch, and tell us so we can update the policy.
- **Confirm** `ALLOWED_HOSTS` is set in the DO app (it defaults to localhost), and that the Logo.dev token in logo URLs is the publishable key.

---

## §L — Drop personal-data columns nothing uses 🟢 Soon after launch

**Context.** The privacy policy says we don't collect phone, date of birth, street address or postal code, but those columns still exist (no migration has dropped them). The app collects and sends none of them. Keeping them is pure liability, and it blocks an honest "download my data" export.

- **Drop (or stop ever writing):** `PHONE_NUMBER`, `DATE_OF_BIRTH`, street, `ZIP`, country, `LINKED_IN`.
- **Keep `PORTFOLIO_URL`.** Sponsors see it in the referral flow.
- **Check first** that résumé classify (`services/documents.py`) and autofill don't write to any column you drop.

---

## Later (post-launch, nothing needed now)

- **Lifecycle emails** (re-engagement). They need a scheduler, `last_active_at`, a user timezone and an unsubscribe endpoint, and a privacy-policy update first.
- **Referral tracking on signup.** Accept an optional `referred_by` user id on register and SSO onboarding, and store it. Ignore invalid or self ids, and never fail a signup over it. The app's invite links already track this in analytics; this would enable rewards and reporting. The app sends it once the field exists.
- **Premium social proof** (only when Premium comes back). `REQUEST_COUNT_7D` on applicant browse rows: distinct applicants who requested a sponsor for that job (or liked it, for sponsored rows) in the last 7 days.
- **Optional fields for the sponsor's applicant card.** The app reads each one if present and hides it otherwise. `WORK_PREFERENCES` already ships.
  - `TARGET_COMP_MIN` / `TARGET_COMP_MAX` / `TARGET_COMP_CURRENCY`: needs a new field and explicit applicant opt-in.
  - `START_AVAILABILITY`, `SENIORITY_LEVEL`.
  - `LIKED_AT` on pack rows where the applicant liked the job.
  - On experience entries: `employmentType`, `location`, `companyLogo`.
  - On education entries: `startYear`, `activities`, `logo`.
