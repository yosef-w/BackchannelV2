import { AppToast } from "@/components/ui/AppToast";
import { AppConfigGate } from "@/components/ui/AppConfigGate";
import { OfflineBanner } from "@/components/ui/OfflineBanner";
import { PremiumCelebration } from "@/components/cinema/PremiumCelebration";
import { LaunchDoor } from "@/components/cinema/LaunchDoor";
import { HiredMomentHost } from "@/components/brand/HiredMoment";
import { DoorPassageHost } from "@/components/brand/DoorPassage";
import {
  identifyUser,
  initAnalytics,
  trackAppOpened,
} from "@/lib/analytics/mixpanel";
import { recordFirstSeen } from "@/lib/ratingPrompt";
import { resumeRolelessSignup } from "@/lib/resumeRolelessSignup";
import { initSentry, SentryErrorBoundary, sentryWrap } from "@/lib/sentry";
import { AppErrorFallback } from "@/components/shell/AppErrorFallback";
import { useAuthStore } from "@/stores/useAuthStore";
import { useOnboardingStore } from "@/stores/useOnboardingStore";
import { useSubscriptionStore } from "@/stores/useSubscriptionStore";
import { useUserProfileStore } from "@/stores/useUserProfileStore";
import { DefaultTheme, ThemeProvider } from "expo-router/react-navigation";
import {
  focusManager,
  QueryClient,
  QueryClientProvider,
} from "@tanstack/react-query";
// Imported from each weight's own subpath, NOT the package's barrel index
// — the barrel unconditionally `require()`s every weight (100–900, each
// with an italic), so importing from it bundles ~1MB of fonts this app
// never uses. Subpath imports pull in only the five weights below.
import { DMSans_300Light } from "@expo-google-fonts/dm-sans/300Light";
import { DMSans_400Regular } from "@expo-google-fonts/dm-sans/400Regular";
import { DMSans_500Medium } from "@expo-google-fonts/dm-sans/500Medium";
import { DMSans_600SemiBold } from "@expo-google-fonts/dm-sans/600SemiBold";
import { DMSans_700Bold } from "@expo-google-fonts/dm-sans/700Bold";
import { DMSerifDisplay_400Regular } from "@expo-google-fonts/dm-serif-display/400Regular";
import { DMSerifDisplay_400Regular_Italic } from "@expo-google-fonts/dm-serif-display/400Regular_Italic";
import { useFonts } from "expo-font";
import { router, Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useEffect, useRef } from "react";
import { AppState, AppStateStatus, StyleSheet } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
// Wrapper, NOT the library directly — degrades to a no-op on binaries
// built before the native module existed instead of crashing at import.
import { KeyboardProvider } from "@/components/ui/keyboard";

// Initialize crash reporting at module scope — before any UI mounts — so
// even crashes during the very first render are captured. No-ops when
// EXPO_PUBLIC_SENTRY_DSN is unset (see lib/sentry.ts).
initSentry();

/**
 * Bridges the subscription store's post-purchase flag to the celebration
 * overlay. Lives here (not in a screen) so any paywall entry point —
 * the deck's "unlock more", the profile upgrade, future ones — triggers
 * the same moment without per-screen wiring.
 */
function PremiumCelebrationHost() {
  const celebrationPending = useSubscriptionStore(
    (state) => state.celebrationPending,
  );
  const dismissCelebration = useSubscriptionStore(
    (state) => state.dismissCelebration,
  );
  return (
    <PremiumCelebration
      visible={celebrationPending}
      onDone={dismissCelebration}
    />
  );
}

/**
 * Create ONE QueryClient for the entire app.
 * useRef ensures it persists across re-renders.
 */
function RootLayout() {
  // Keys here MUST match constants/theme.ts's Fonts values exactly — that
  // file documents which weight is for what, this just supplies the bytes.
  //
  // Loaded in the BACKGROUND — intentionally NO render gate, NO module-level
  // preventAutoHideAsync, and NO hideAsync choreography. That combination
  // put the gesture-handler native root in a half-attached state on real
  // iPhones and bottom-of-screen taps (the floating tab bar) dropped
  // intermittently across every tab — verified by reproduction on the
  // ui-redesign-v2 branch (commit 3b1bd30, June 2026), which is where this
  // fix comes from. Text renders in the system font for ~200ms on a true
  // cold start, then swaps to DM Sans / DM Serif Display; the in-app splash
  // masks that window almost entirely (now fully: the launch door film,
  // components/cinema/LaunchDoor.tsx, plays over it). The brief flash is
  // the accepted cost for reliable touches. A no-FOUT solution later
  // should bundle the fonts at BUILD time via the expo-font config plugin — never runtime
  // splash-screen choreography.
  useFonts({
    DMSerifDisplay_400Regular,
    DMSerifDisplay_400Regular_Italic,
    DMSans_300Light,
    DMSans_400Regular,
    DMSans_500Medium,
    DMSans_600SemiBold,
    DMSans_700Bold,
  });

  const queryClientRef = useRef<QueryClient | null>(null);

  if (!queryClientRef.current) {
    queryClientRef.current = new QueryClient({
      defaultOptions: {
        queries: {
          retry: 1,
          staleTime: 1000 * 60, // 1 minute
          refetchOnWindowFocus: true,
        },
      },
    });
  }

  // React Query's `refetchOnWindowFocus` relies on browser focus events, which
  // don't exist in React Native — so without this bridge the setting is a
  // silent no-op and lists (matches, "interested in you", etc.) never refresh
  // when the app returns to the foreground. Wire focusManager to AppState so
  // every query re-validates on foreground, the way it would on the web.
  useEffect(() => {
    const onAppStateChange = (status: AppStateStatus) => {
      focusManager.setFocused(status === "active");
    };
    const sub = AppState.addEventListener("change", onAppStateChange);
    return () => sub.remove();
  }, []);

  const loadTokens = useAuthStore((state) => state.loadTokens);
  const loadUserProfileData = useUserProfileStore(
    (state) => state.loadFromStorage,
  );
  const fetchFromBackend = useUserProfileStore(
    (state) => state.fetchFromBackend,
  );
  const flushSyncNow = useUserProfileStore((state) => state.flushSyncNow);
  const accessToken = useAuthStore((state) => state.accessToken);
  const initSubscriptions = useSubscriptionStore((state) => state.initialize);

  /**
   * 🔄 Load persisted auth tokens and autofill data on app startup.
   * Also boots Mixpanel and RevenueCat (when PREMIUM_ENABLED) and fires the
   * App Opened event — all are fire-and-forget and never throw into the app
   * boot path.
   */
  useEffect(() => {
    const initializeApp = async () => {
      // Kick off analytics first; it's async but we don't await it because
      // nothing downstream depends on it.
      initAnalytics().then(() => trackAppOpened());
      recordFirstSeen();
      // Boot RevenueCat in the background. The store is a no-op when
      // PREMIUM_ENABLED = false so this is safe to call unconditionally.
      initSubscriptions();
      // The saved profile first: the tokens start the sync below, which
      // has to find any unsent edits already restored.
      await loadUserProfileData();
      await loadTokens();
    };

    initializeApp();
  }, [loadTokens, loadUserProfileData, initSubscriptions]);

  /**
   * 🔄 Push any pending local edits, then fetch latest profile from
   * backend, once authenticated.
   *
   * flushSyncNow() runs first — if the app was killed with dirty fields
   * still pending (the 2s debounce never fired, or the request was in
   * flight), loadFromStorage() restored `needsSync`/`dirtyFields` from
   * AsyncStorage on startup, and this is what actually retries pushing
   * them instead of leaving the edit stuck on-device forever. Flushing
   * before fetching means the subsequent pull already reflects the
   * just-pushed edit rather than racing it.
   */
  useEffect(() => {
    if (accessToken) {
      flushSyncNow()
        .catch((error) => {
          console.warn("[Layout] Failed to flush pending profile sync:", error);
        })
        .finally(() => {
          fetchFromBackend()
            .then(() => {
              // The server says no role was ever picked (an Apple/Google
              // sign-up that was cut short, opened from a stored session
              // that guessed one): back to picking it.
              if (useUserProfileStore.getState().userId) {
                resumeRolelessSignup({ profileLoaded: true }).then((resume) => {
                  if (!resume) return;
                  if (router.canDismiss()) router.dismissAll();
                  router.replace("/choose-role");
                });
              }
              // Re-identify against Mixpanel AND Sentry from the freshly-
              // fetched profile. This runs on every authenticated app
              // launch, not just fresh login/signup — without it, a
              // returning user's session carries no identity at all: the
              // in-memory user_type resets to "unknown" on every cold
              // start (identifyUser/setSentryUser are otherwise only
              // called from AuthScreen/the questionnaires), so Mixpanel's
              // Applicant-vs-Sponsor funnels and Sentry's user attribution
              // both silently stopped working after the user's first
              // session. fetchFromBackend() is what populates userId and
              // userType (via IS_SPONSOR), so this has to live here.
              const { data, workEmailVerified, userId } =
                useUserProfileStore.getState();
              const { userType } = useOnboardingStore.getState();
              if (userId && userType) {
                identifyUser({
                  userId,
                  userType,
                  firstName: data.personal.firstName || undefined,
                  lastName: data.personal.lastName || undefined,
                  email: data.personal.email || undefined,
                  company: data.professional.company || undefined,
                  jobTitle: data.professional.title || undefined,
                  location: data.personal.address.city || undefined,
                  currentRole: data.professional.currentRole || undefined,
                  workEmailVerified,
                });
              }
            })
            .catch((error) => {
              console.warn(
                "[Layout] Failed to sync profile from backend:",
                error,
              );
              // Don't show error to user - they'll just see cached data or login screen
            });
        });
    }
  }, [accessToken, fetchFromBackend, flushSyncNow]);

  return (
    <QueryClientProvider client={queryClientRef.current}>
      {/* Every screen in this app hardcodes a white background and
          dark-content status bar — there's no dark-mode styling anywhere
          (the scaffold's ThemedText/ThemedView/useColorScheme were removed
          as dead code — see docs/AUDIT_REMEDIATION_PLAN.md Phase 1).
          Following the system color scheme here previously left dark-mode
          users with mismatched nav chrome and, via StatusBar style="auto",
          a light status bar rendered on a white background. Pin to light
          until the app actually supports dark mode end-to-end. */}
      <ThemeProvider value={DefaultTheme}>
        <GestureHandlerRootView style={styles.root}>
          {/* Powers KeyboardAwareScrollView (AuthScreen's sign-up/sign-in
              form) — auto-scrolls the focused field above the keyboard. */}
          <KeyboardProvider>
            <StatusBar style="dark" />

            {/* Main navigation stack for BackChannel. Wrapped (not the whole
                tree above) so a render crash still falls back inside
                GestureHandlerRootView/KeyboardProvider/ThemeProvider rather
                than losing them too — see lib/sentry.ts's SentryErrorBoundary
                doc comment for why Sentry.wrap alone doesn't catch this. */}
            <SentryErrorBoundary
              fallback={({ resetError }) => (
                <AppErrorFallback resetError={resetError} />
              )}
            >
              <Stack initialRouteName="splash">
                <Stack.Screen name="splash" options={{ headerShown: false }} />
                <Stack.Screen
                  name="choose-role"
                  options={{ headerShown: false }}
                />
                {/* Role-tailored product films — splash → choose-role → intro
                  (IntroCinema or SponsorCinema by ?mode=) → onboarding
                  (sign-up; the "10 a day" slides only appear post-signup,
                  on first Home view — see components/ui/HomeIntro.tsx). */}
                <Stack.Screen name="intro" options={{ headerShown: false }} />
                <Stack.Screen
                  name="onboarding"
                  options={{ headerShown: false }}
                />
                {/* Direct sign-in entry for returning users — skips role
                  selection and the intro film. */}
                <Stack.Screen name="sign-in" options={{ headerShown: false }} />
                {/* Legacy alias — redirects into the (tabs) shell, preserving
                  ?tab= / ?mode= params from older navigation call sites. */}
                <Stack.Screen
                  name="dashboard"
                  options={{ headerShown: false }}
                />
                <Stack.Screen
                  name="(tabs)"
                  options={{
                    headerShown: false,
                    // Prevent iOS swipe-back from ever leaving the authenticated
                    // shell — tab switching happens inside the Tabs navigator.
                    gestureEnabled: false,
                  }}
                />
                {/* Add the other side to an account (docs/DUAL_SIDES.md) —
                  pushed over the shell from the Account tab. */}
                <Stack.Screen name="add-side" options={{ headerShown: false }} />
                {/* Deep-link target for `backchannelv2://verify-email?token=…` */}
                <Stack.Screen
                  name="verify-email"
                  options={{ headerShown: false }}
                />
                {/* Deep-link target for `backchannelv2://reset-password?token=…` */}
                <Stack.Screen
                  name="reset-password"
                  options={{ headerShown: false }}
                />
                {/* Invite links — no UI, but undeclared it flashed a header
                  reading "invite/[code]". */}
                <Stack.Screen
                  name="invite/[code]"
                  options={{ headerShown: false, animation: "none" }}
                />
                <Stack.Screen
                  name="+not-found"
                  options={{ headerShown: false }}
                />
              </Stack>
            </SentryErrorBoundary>

            {/* Global overlays — connectivity strip, then the toast above it */}
            <OfflineBanner />
            <AppToast />

            {/* Server-declared "update required" / maintenance blocker —
                renders nothing unless the server asks (fail-open). */}
            <AppConfigGate />

            {/* Post-purchase celebration — global so every paywall entry
                point (deck, profile, future ones) gets it. Renders in an
                RN Modal, so stack position is irrelevant; dormant while
                PREMIUM_ENABLED is off (the pending flag can't be set). */}
            <PremiumCelebrationHost />

            {/* "You're hired." — the door opens large on ink after an
                applicant checks in as Hired. RN Modal, like the above. */}
            <HiredMomentHost />

            {/* Finishing sign-up: the door opens into Home. Covers the
                onboarding → dashboard swap; clears itself (~2s). */}
            <DoorPassageHost />

            {/* Cold-start brand film: the closed B from the native launch
                screen swings its door open into the logo. Last child so it
                covers everything; unmounts itself when done (~3s, tap to
                skip). Also hides the ~200ms font swap described above. */}
            <LaunchDoor />
          </KeyboardProvider>
        </GestureHandlerRootView>
      </ThemeProvider>
    </QueryClientProvider>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
});

// Sentry's root wrapper adds the top-level error boundary + touch/navigation
// instrumentation. Harmless no-op shell when the DSN isn't configured.
export default sentryWrap(RootLayout);
