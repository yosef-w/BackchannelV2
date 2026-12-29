// Per-user state that lives on the DEVICE: AsyncStorage keyed by nothing
// more specific than the role, and the in-memory stores. Without this it
// survives a logout and is inherited by whoever signs in on this phone next:
// the previous account's photo, bio and skills fill the new account's empty
// fields (and its unsaved edits were even sent to the new account), its held
// likes get sent from the new account's paywall, its daily like cap is
// already spent, its first-run Home intro plays, its check-in stages show,
// and its registered-but-unfinished-signup flag routes the new account into
// the old account's questionnaire on the next cold start.
//
// One list, called from every "this session is over" path: manual logout,
// account deletion, abandoning sign-up, a password reset, and the
// session-expiry watcher in the tabs shell. A session that expires while the
// app is closed never reaches that watcher, so signing in checks again
// (clearDataOfOtherAccount) and creating an account always starts clean
// (clearLocalAccountData). The React Query cache is cleared by the tabs
// shell, which has the query client.

import AsyncStorage from "@react-native-async-storage/async-storage";
import { clearHeldDecision } from "@/components/home/heldDecision";
import { cancelCheckInNudges } from "@/lib/checkInNudges";
import { clearDailyLikesUsed } from "@/lib/dailyLikeLimit";
import { clearFreeSponsorRequest } from "@/lib/freeSponsorRequest";
import { clearHeldLikes } from "@/lib/heldLikes";
import { HOME_INTRO_PENDING_KEY } from "@/lib/homeIntroPending";
import {
  cancelDailyDeckReminder,
  cancelUnfinishedDeckReminder,
} from "@/lib/localNotifications";
import { clearWelcomeMessage } from "@/lib/welcomeMessage";
import { useAuthStore } from "@/stores/useAuthStore";
import { useJobsStore } from "@/stores/useJobsStore";
import { useOnboardingStore } from "@/stores/useOnboardingStore";
import { useUserProfileStore } from "@/stores/useUserProfileStore";
import { clearLocalCheckInCache } from "@/utils/checkInStageCache";
import {
  clearOnboardingRegistered,
  clearPendingSsoSession,
} from "@/utils/onboardingDraft";
import { clearSponsorRequestCache } from "@/utils/sponsorRequestCache";

/**
 * Everything on this phone that belongs to an account, except the sign-up in
 * progress (useOnboardingStore), so it can also run while one is finishing.
 */
export async function clearLocalAccountData(): Promise<void> {
  // In memory, all before the first await: nothing loaded for the next
  // account can land in between and be wiped.
  clearHeldDecision();
  clearWelcomeMessage();
  useJobsStore.getState().reset();
  const profileCleared = useUserProfileStore.getState().clearData();
  // Each helper swallows its own storage errors; the Promise.all here is
  // only so one slow write doesn't serialize the rest.
  await Promise.all([
    profileCleared,
    // Scheduled on the phone itself, and some name a company: they'd keep
    // appearing to whoever holds it. Both sides, whichever was open.
    cancelDailyDeckReminder(),
    cancelUnfinishedDeckReminder(),
    cancelCheckInNudges("applicant"),
    cancelCheckInNudges("sponsor"),
    clearOnboardingRegistered(),
    AsyncStorage.removeItem(HOME_INTRO_PENDING_KEY).catch(() => {}),
    clearDailyLikesUsed(),
    clearHeldLikes(),
    clearFreeSponsorRequest(),
    clearLocalCheckInCache().catch(() => {}),
    clearSponsorRequestCache().catch(() => {}),
  ]);
}

/**
 * The session is over: call AFTER clearAuth(). Does nothing while someone is
 * signed in, because the tabs shell runs it 800ms after a sign-out and a
 * quick sign-in must not lose the profile it just loaded. (That sign-in did
 * its own clearing, below.)
 */
export async function clearPerUserDeviceState(): Promise<void> {
  if (useAuthStore.getState().isAuthenticated) return;
  useOnboardingStore.getState().clearProfile();
  await Promise.all([clearLocalAccountData(), clearPendingSsoSession()]);
}

/**
 * Signing in: drop what this phone still holds unless it's the same
 * person's. Call before storing the new tokens, so nothing is fetched or
 * synced on top of the old data.
 */
export async function clearDataOfOtherAccount(account: {
  userId: string;
  email: string;
}): Promise<void> {
  const { userId, data } = useUserProfileStore.getState();
  const storedEmail = data.personal.email.trim().toLowerCase();
  const same = userId
    ? userId === account.userId
    : !!storedEmail && storedEmail === account.email.trim().toLowerCase();
  if (!same) await clearLocalAccountData();
}
