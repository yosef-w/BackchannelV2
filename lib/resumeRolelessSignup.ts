// An Apple/Google account is signed in before it has a role. If the app was
// closed before the questionnaire attached one, this puts the sign-up back
// in the onboarding store so the role picker can carry on from there.

import { useAuthStore } from "@/stores/useAuthStore";
import {
  useOnboardingStore,
  type SsoSession,
} from "@/stores/useOnboardingStore";
import { useUserProfileStore } from "@/stores/useUserProfileStore";
import { getPendingSsoSession } from "@/utils/onboardingDraft";

function restore(session: SsoSession): void {
  const store = useOnboardingStore.getState();
  const prefill = {
    firstName: session.givenName ?? "",
    lastName: session.familyName ?? "",
    email: session.email,
  };
  store.setSsoSession(session);
  store.updateApplicantData(prefill);
  store.updateSponsorData(prefill);
}

/**
 * True when the signed-in account still needs a role and the caller should
 * open /choose-role. `profileLoaded`: the server has just confirmed there is
 * no role, so it's safe even without the saved sign-up. Otherwise only the
 * saved one counts: a missing role alone can also mean an install from
 * before roles were stored.
 */
export async function resumeRolelessSignup(
  { profileLoaded }: { profileLoaded: boolean },
): Promise<boolean> {
  const needsRole = () => {
    const auth = useAuthStore.getState();
    return (
      auth.isAuthenticated &&
      !auth.role &&
      !useOnboardingStore.getState().ssoSession
    );
  };
  if (!needsRole()) return false;
  let session = await getPendingSsoSession();
  if (!session && profileLoaded) {
    const { userId, data } = useUserProfileStore.getState();
    if (userId) {
      session = {
        provider: "email",
        userId,
        email: data.personal.email,
        givenName: data.personal.firstName || null,
        familyName: data.personal.lastName || null,
      };
    }
  }
  if (!session || !needsRole()) return false;
  restore(session);
  return true;
}
