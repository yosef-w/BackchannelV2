// ─── API ──────────────────────────────────────────────────────────────────────
//
// Single source of truth for the backend host — both lib/api.ts (REST + WS)
// and stores/useAuthStore.ts (its own direct token-refresh fetch) import
// this instead of each hardcoding the same fallback. They used to define it
// independently specifically to avoid a circular import (useAuthStore →
// lib/api.ts → useAuthStore), which is why this constant lives in this
// file — a leaf module with no imports of its own, safely importable from
// both sides of that cycle. Set per environment via EXPO_PUBLIC_API_BASE_URL
// (see .env.example / eas.json's per-environment config); the fallback
// below is production and only applies if that's ever unset.

export const API_BASE_URL =
  process.env.EXPO_PUBLIC_API_BASE_URL ??
  "https://oyster-app-4pg5w.ondigitalocean.app";

// ─── App Feature Flags ────────────────────────────────────────────────────────
//
// Flip these booleans to enable / disable features globally.
// When a flag is false the app behaves exactly as it does today.
// When a flag is true the corresponding feature activates on every screen that
// checks it — no other code changes needed.

/**
 * PREMIUM_ENABLED
 *
 * false (default) — subscriptions are disabled. The app runs in free / test
 *   mode: no paywalls, no premium gates, no subscription prompts. This is the
 *   behaviour during development and internal testing.
 *
 * true — subscriptions are active. Paywalls, premium-user checks, and any
 *   gated features will be enforced. Set to true when you are ready to test
 *   or ship paid subscriptions.
 */
export const PREMIUM_ENABLED = false;

/**
 * APPLICANT_MARKETPLACE_ENABLED — the applicant's Jobs tab (browse + search
 * every open role, ApplicantJobsBrowseView).
 *
 * The marketplace is mainly a Premium tool (acting on its roles is what Pro
 * unlocks), so it ships with Premium: off at launch, back when Premium is.
 * false — applicants don't get a Jobs tab; their app is the daily deck.
 *   Sponsors always keep Jobs (it's where they manage their listings).
 * Follows PREMIUM_ENABLED today; set it on its own if that ever changes.
 */
export const APPLICANT_MARKETPLACE_ENABLED = PREMIUM_ENABLED;

/**
 * REFERRALS_TAB_ENABLED — Matches and Inbox merged into one Referrals tab
 * (docs/REFERRALS_TAB.md).
 *
 * true — one tab: every relationship (interest, conversation, referral) is
 *   one row grouped by Action needed / In progress / Waiting / Closed, and
 *   each conversation carries its referral status at the top.
 * false — the old separate Matches and Inbox tabs, untouched.
 * JS-only either way, so flipping it ships as an OTA update.
 */
export const REFERRALS_TAB_ENABLED = true;

/**
 * SSO_ENABLED — Sign in with Apple / Google (docs/BACKEND_CHANGES_NEEDED.md §S)
 *
 * false (default) — the SSO buttons never render, regardless of platform or
 *   whether Google client IDs are configured below. This stays false until
 *   ALL THREE are true: (1) the backend's POST /api/auth/sso/ AND
 *   POST /api/auth/complete-onboarding/ are live, (2) real Apple/Google
 *   console credentials are configured (see GOOGLE_IOS_CLIENT_ID etc. below,
 *   and the "Sign in with Apple" capability on the App ID in the Apple
 *   Developer portal), and (3) a native build that includes
 *   expo-apple-authentication / @react-native-google-signin/google-signin
 *   has actually shipped (installing the packages alone doesn't link them
 *   into a running binary — same class of gap as the expo-clipboard native-
 *   module lesson).
 *
 * true — the buttons appear on the sign-in and sign-up screens (Apple only
 *   on iOS; Google on both platforms once its client IDs are non-empty).
 */
export const SSO_ENABLED = true;

/**
 * PLATES_ENABLED — the "Skim & Dive" home deck (components/home/plates).
 * true: each deck entry renders as a slide-through row of full-bleed plates
 * (one idea each) above the full dossier, with the deck gauge ticking the
 * current card's segment per plate. false: the previous single-scroll card.
 */
export const PLATES_ENABLED = true;

/**
 * SPONSOR_DECK_V2 — the PM redesign of the sponsor's applicant card
 * (components/home/sponsor, from Tori's "Home & Matches" Figma). true: the
 * sponsor deck renders SponsorApplicantCard in a single scroll with the
 * role-context row, pill Pass/Connect and no plate row; the applicant-side
 * job deck is untouched (still PLATES_ENABLED). false: the Dossier + plates
 * sponsor deck exactly as before — a one-line kill switch.
 */
export const SPONSOR_DECK_V2 = true;

/**
 * APPLICANT_DECK_V2 — the "role brief" redesign of the applicant's job card
 * (components/home/applicant), the mirror of SPONSOR_DECK_V2. true: the
 * applicant deck renders JobBriefCard in a single scroll — an ink role card,
 * the same ledger and Pass / Interested capsule the sponsor deck uses, a
 * short read, and the long description behind a disclosure; no plate row,
 * no gauge. false: the plates deck exactly as before — a one-line kill
 * switch.
 */
export const APPLICANT_DECK_V2 = true;

/**
 * DUAL_SIDES_ENABLED — one account, two sides (docs/DUAL_SIDES.md).
 * true: a sponsor can add a job search (sponsors only),
 * with a switcher in the top bar and on the Account tab; each side keeps
 * its own feed, matches and inbox. false: every entry point is hidden and
 * an account is exactly the one role it signed up with — a one-line kill
 * switch.
 *
 * Adding a side needs backend support (the contract is in the doc). Until
 * it ships, the "add" call fails and the screen says so.
 */
export const DUAL_SIDES_ENABLED = true;

/**
 * DUAL_SIDES_PREVIEW — development builds only. When the backend rejects
 * the "add a side" call because the endpoint doesn't exist yet, pretend it
 * succeeded and keep the second side on this device, so the switcher and
 * both sides' screens can be reviewed. The other side then talks to a
 * backend that still sees ONE role, so expect its lists to be empty or to
 * error. Never true in a release build.
 */
export const DUAL_SIDES_PREVIEW = __DEV__;

/**
 * SPONSOR_CARD_LAYOUT — which of the Figma's three card openings leads the
 * sponsor card. All three share everything below the opening (about,
 * experience, education, achievements, skills, prompts).
 *   "hero"      — iPhone 17-13/-9: role row + full-bleed photo card with
 *                 the strong-match badge and frosted stat grid.
 *   "connector" — iPhone 17-38/-40: applicant → company connector,
 *                 "Amy wants *your role.*", stats card.
 *   "fit"       — iPhone 17-39: identity row + "Wants your *Role.*" and
 *                 the applicant-vs-your-role fit table.
 */
export type SponsorCardLayout = "hero" | "connector" | "fit";
export const SPONSOR_CARD_LAYOUT: SponsorCardLayout = "hero";

// ─── RevenueCat ───────────────────────────────────────────────────────────────
//
// API keys are loaded from env vars so they are never committed to git.
// Set EXPO_PUBLIC_REVENUECAT_IOS_KEY and EXPO_PUBLIC_REVENUECAT_ANDROID_KEY
// in your .env.development / .env.test / .env.production files.
//
// The entitlement name must match exactly what you created in the RevenueCat
// dashboard. Products: monthly, yearly, lifetime.

export const REVENUECAT_API_KEY_IOS =
  process.env.EXPO_PUBLIC_REVENUECAT_IOS_KEY ?? "";

export const REVENUECAT_API_KEY_ANDROID =
  process.env.EXPO_PUBLIC_REVENUECAT_ANDROID_KEY ?? "";

/** The entitlement ID as configured in the RevenueCat dashboard. */
export const RC_ENTITLEMENT_ID = "Backchannel Pro";

// ─── Deck & Like Limits ────────────────────────────────────────────────────
//
// Daily caps on an APPLICANT's outbound interest ("Interested"), per
// subscription tier. Sponsors are deliberately uncapped — they can connect
// with every one of their daily candidates, and they're not who we ask to
// subscribe. Centralized here so tuning either cap later is a
// one-line change: nothing else in the app hardcodes these numbers, and the
// paywall/gate copy that mentions them (MarketplaceGateModal, DeckDoneCard)
// reads straight from this object too, so the copy can't silently drift out
// of sync with the actual enforcement again (see docs/BACKEND_CHANGES_
// NEEDED.md §Y — that's exactly what happened with the old "unlimited deck"
// claim, which the enforcement never actually delivered).
//
// This object only controls how many cards a user may swipe right on per
// day. How many cards they SEE is DAILY_DECK_SIZE below.
export const DAILY_LIKE_LIMITS = {
  free: 2,
  premium: 5,
} as const;

/** The daily like cap for a given entitlement state. */
export function getDailyLikeCap(isPremium: boolean): number {
  return isPremium ? DAILY_LIKE_LIMITS.premium : DAILY_LIKE_LIMITS.free;
}

/**
 * How many cards a day's deck holds, per tier — for both the applicant's
 * job deck and the sponsor's applicant deck. Must match the backend's pack
 * sizes (DEFAULT_*_PACK_LIMIT / PREMIUM_*_PACK_LIMIT, backend #204), which
 * only sends the larger pack once IT has verified the subscription via the
 * RevenueCat webhook — never on the app's say-so. The app caps the deck at
 * whichever is smaller, this or what actually arrived, so a premium user
 * the server doesn't know about yet simply sees 10.
 */
export const DAILY_DECK_SIZE = {
  free: 10,
  premium: 30,
} as const;

/** The deck size for a given entitlement state. */
export function getDeckSize(isPremium: boolean): number {
  return isPremium ? DAILY_DECK_SIZE.premium : DAILY_DECK_SIZE.free;
}

// ─── Google Places ────────────────────────────────────────────────────────────
//
// API key for Google Places Autocomplete, used by the profile editor's address
// field. Set EXPO_PUBLIC_GOOGLE_PLACES_API_KEY in your .env.* files. The key
// should be restricted in GCP by API (Places API) and by app (bundle ID /
// package + SHA-1) so a leak cannot be abused.

export const GOOGLE_PLACES_API_KEY =
  process.env.EXPO_PUBLIC_GOOGLE_PLACES_API_KEY ?? "";

// ─── Google Sign-In (SSO) ───────────────────────────────────────────────────
//
// OAuth 2.0 client IDs from a Google Cloud Console project (console.cloud.
// google.com → APIs & Services → Credentials). Three SEPARATE client IDs are
// needed — Google issues one per platform, they are not interchangeable:
//   - iOS client ID: type "iOS", bundle ID must match app.json's
//     ios.bundleIdentifier exactly.
//   - Web client ID: type "Web application". Required even though this is a
//     native app — @react-native-google-signin/google-signin uses it as the
//     `webClientId` to obtain a verifiable ID token (the "audience" the
//     backend checks against per docs/SSO_PROPOSAL.md §4). No client secret
//     needed on this side; the secret stays server-side if the backend ever
//     needs offline access.
//   - Android client ID: type "Android", needs the release keystore's SHA-1
//     fingerprint registered against the package name.
//
// Getting the iOS client ID also gives you the "reversed client ID"
// (com.googleusercontent.apps.<id>) that app.json's google-signin plugin
// needs as `iosUrlScheme` — see the plugin entry in app.json for why that's
// left unconfigured until this exists (a placeholder value would either
// throw at prebuild or silently misconfigure the native URL scheme).
//
// Leave any of these empty during development — SSO_ENABLED above gates the
// UI regardless, and lib/sso.ts checks these before calling GoogleSignin.configure().

export const GOOGLE_IOS_CLIENT_ID =
  process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID ?? "";

export const GOOGLE_WEB_CLIENT_ID =
  process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID ?? "";

export const GOOGLE_ANDROID_CLIENT_ID =
  process.env.EXPO_PUBLIC_GOOGLE_ANDROID_CLIENT_ID ?? "";

// ─── Legal ──────────────────────────────────────────────────────────────────
// Single source of truth — was duplicated as local constants in
// PrivacySecurityScreen.tsx; AuthScreen's signup consent line reads the same
// two URLs, so they moved here rather than being copied a second time.

export const TERMS_URL = "https://backchannelapp.netlify.app/terms.html";
export const PRIVACY_POLICY_URL =
  "https://backchannelapp.netlify.app/privacy.html";

// ─── App Store ──────────────────────────────────────────────────────────────
// Same ID as eas.json's submit.production.ios.ascAppId. Used by the
// force-update screen (components/ui/AppConfigGate.tsx) and anywhere else
// that needs to send someone to the store page.
export const APP_STORE_ID = "6762495044";
export const APP_STORE_URL = `https://apps.apple.com/app/id${APP_STORE_ID}`;

// ─── Support ────────────────────────────────────────────────────────────────
// Single source of truth for the support address (was a local constant in
// PrivacySecurityScreen.tsx). NOTE: the backchannel.app domain has no MX
// records yet (docs/BACKEND_CHANGES_NEEDED.md §W #4/#5) — mail to this
// address bounces until that's set up. Nothing else in the app changes when
// it is.
export const SUPPORT_EMAIL = "support@backchannel.it.com";
