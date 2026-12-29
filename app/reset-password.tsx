/**
 * /reset-password
 *
 * Completes the forgot-password flow. The backend emails a link to
 * `{FRONTEND_URL}/reset-password?token=<JWT>` (15-minute expiry); that page
 * deep-links here. The user picks a new password and we call
 * POST /api/reset-password/ with the token.
 *
 * Deep-link entry points:
 *   - backchannelv2://reset-password?token=<JWT>
 *   - https://<universal-link>/reset-password?token=  (if/when app links ship)
 *
 * The endpoint is auth-free — the JWT in the body carries identity. An
 * expired or reused token returns an error; the recovery path is requesting
 * a fresh email from the Sign In screen's "Forgot password?" flow.
 */

import { LOGO_HEADER_CLEARANCE, LogoHeader } from "@/components/brand/LogoHeader";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Lock, X } from "@/components/ui/icons";
import { BroadcastMoment } from "@/components/cinema/BroadcastMoment";
import React, { useEffect, useRef, useState } from "react";
import {
    ActivityIndicator,
    KeyboardAvoidingView,
    Platform,
    SafeAreaView,
    ScrollView,
    StyleSheet,
    Text,
    TextInput,
    TouchableOpacity,
    View,
} from "react-native";
import {
    trackResetPasswordFailed,
    trackResetPasswordOpened,
    trackResetPasswordSucceeded,
} from "@/lib/analytics/mixpanel";
import { errorText } from "@/lib/apiError";
import { authApi } from "@/lib/auth-api";
import { clearPerUserDeviceState } from "@/lib/sessionTeardown";
import { useAuthStore } from "@/stores/useAuthStore";
import { AndroidInputFix, Colors, Fonts, Type } from "@/constants/theme";
import { ScreenContainer } from "@/components/ui/ScreenContainer";

type Status = "form" | "missingToken" | "success";

const MIN_PASSWORD_LENGTH = 8; // mirrors backend MIN_PASSWORD_LENGTH

export default function ResetPasswordRoute() {
  const router = useRouter();
  const { token, done } = useLocalSearchParams<{
    token?: string;
    done?: string;
  }>();
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);

  const [status, setStatus] = useState<Status>("form");
  const showing: Status = done ? "success" : status;
  // The link is spent: nothing typed here can work, so the way out leads.
  const [linkExpired, setLinkExpired] = useState(false);
  const confirmRef = useRef<TextInput>(null);
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [submitting, setSubmitting] = useState(false);

  // A newer link opened from Mail lands on this same screen: start over.
  const [shownToken, setShownToken] = useState(token);
  if (token !== shownToken) {
    setShownToken(token);
    setLinkExpired(false);
    setErrorMessage("");
    setStatus("form");
  }

  useEffect(() => {
    if (done) return;
    const hasToken = typeof token === "string" && token.length > 0;
    trackResetPasswordOpened({ hasToken });
    if (!hasToken) {
      setStatus("missingToken");
      trackResetPasswordFailed("missing_token");
    }
  }, [token, done]);

  const handleSubmit = async () => {
    if (submitting) return;
    setErrorMessage("");
    if (newPassword.length < MIN_PASSWORD_LENGTH) {
      setErrorMessage(
        `Password must be at least ${MIN_PASSWORD_LENGTH} characters.`,
      );
      return;
    }
    if (newPassword !== confirmPassword) {
      setErrorMessage("Passwords don't match.");
      return;
    }

    setSubmitting(true);
    try {
      await authApi.resetPassword(String(token), newPassword);
      trackResetPasswordSucceeded();
      // The reset ended every session, this phone's included. Drop it now:
      // left alone, the app underneath finds out from its next request and
      // pulls this screen away mid-read. The signed-in screens go with it,
      // and this one comes back on its own to say it worked.
      if (useAuthStore.getState().isAuthenticated) {
        await useAuthStore.getState().clearAuth();
        await clearPerUserDeviceState();
        if (router.canDismiss()) router.dismissAll();
        router.replace({ pathname: "/reset-password", params: { done: "1" } });
      }
      setStatus("success");
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      // The most common failure is an expired token (15-minute lifetime).
      const expired =
        msg.toLowerCase().includes("expired") ||
        msg.toLowerCase().includes("invalid");
      setLinkExpired(expired);
      setErrorMessage(
        expired
          ? isAuthenticated
            ? "This reset link has expired or was already used. You can request a new one from the sign-in screen after logging out."
            : "This reset link has expired or was already used. Tap \"Forgot password?\" on the sign-in screen to get a new one."
          : errorText(err, "Couldn't reset your password. Please try again."),
      );
      trackResetPasswordFailed(msg || "unknown");
    } finally {
      setSubmitting(false);
    }
  };

  const handleGoToSignIn = () => {
    // Straight to sign-in, not the splash screen — a user who just reset
    // their password shouldn't have to walk role-selection + onboarding
    // slides again to log back in.
    //
    // dismissAll() first — this screen is reached via a deep link and can
    // sit under choose-role/intro/onboarding (all pushed, not replaced, so
    // the signup funnel's swipe-back works — see e.g. a user who requested
    // a reset from onboarding's "already have an account" recovery path).
    // A plain replace() here only swaps reset-password for sign-in; intro's
    // cinema film (and its infinite-looping haptic clock) stays mounted
    // underneath indefinitely — the same bug already fixed at every other
    // cross-auth-boundary exit point (sign-in.tsx, verify-email.tsx,
    // onboarding.tsx, splash.tsx), just missed here.
    if (router.canDismiss()) router.dismissAll();
    router.replace("/sign-in");
  };

  /** Out of here without resetting. Nothing changed, so a signed-in session
   * stays. */
  const handleLeave = () => {
    if (!isAuthenticated) handleGoToSignIn();
    else if (router.canGoBack()) router.back();
    else router.replace("/splash");
  };
  const leaveLabel = isAuthenticated ? "Back to app" : "Back to sign in";

  const canSubmit =
    newPassword.length > 0 && confirmPassword.length > 0 && !submitting;

  return (
    <View style={styles.container}>
    {/* The welcome screen's logo, at its exact spot. */}
    <LogoHeader />
    <SafeAreaView style={styles.flex}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
        >
        <ScreenContainer variant="form" style={styles.content}>
          {showing === "form" && (
            <View style={styles.center}>
              <View style={styles.iconCircle}>
                <Lock color={Colors.paper} size={32} strokeWidth={2.5} />
              </View>
              <Text style={styles.title}>Choose a new password</Text>
              <Text style={styles.subtitle}>
                Enter a new password for your account. It must be at least{" "}
                {MIN_PASSWORD_LENGTH} characters.
              </Text>

              <View style={styles.formBlock}>
                <TextInput
                  style={styles.input}
                  placeholder="New password"
                  placeholderTextColor={Colors.muted}
                  value={newPassword}
                  onChangeText={setNewPassword}
                  secureTextEntry
                  autoCapitalize="none"
                  autoCorrect={false}
                  textContentType="newPassword"
                  autoComplete="new-password"
                  accessibilityLabel="New password"
                  returnKeyType="next"
                  submitBehavior="submit"
                  onSubmitEditing={() => confirmRef.current?.focus()}
                />
                <TextInput
                  ref={confirmRef}
                  style={styles.input}
                  placeholder="Confirm new password"
                  placeholderTextColor={Colors.muted}
                  value={confirmPassword}
                  onChangeText={setConfirmPassword}
                  secureTextEntry
                  autoCapitalize="none"
                  autoCorrect={false}
                  textContentType="newPassword"
                  autoComplete="new-password"
                  accessibilityLabel="Confirm new password"
                  returnKeyType="go"
                  onSubmitEditing={() => {
                    if (canSubmit) handleSubmit();
                  }}
                />

                {errorMessage !== "" && (
                  <Text style={styles.errorText}>{errorMessage}</Text>
                )}

                {linkExpired ? (
                  <TouchableOpacity
                    style={styles.primaryButton}
                    onPress={handleLeave}
                    activeOpacity={0.8}
                    accessibilityRole="button"
                  >
                    <Text style={styles.primaryButtonText}>{leaveLabel}</Text>
                  </TouchableOpacity>
                ) : (
                  <TouchableOpacity
                    style={[
                      styles.primaryButton,
                      !canSubmit && styles.primaryButtonDisabled,
                    ]}
                    onPress={handleSubmit}
                    disabled={!canSubmit}
                    activeOpacity={0.8}
                    accessibilityRole="button"
                  >
                    {submitting ? (
                      <ActivityIndicator color={Colors.paper} />
                    ) : (
                      <Text style={styles.primaryButtonText}>
                        Reset password
                      </Text>
                    )}
                  </TouchableOpacity>
                )}
                {!linkExpired && (
                  <TouchableOpacity
                    style={styles.leaveLink}
                    onPress={handleLeave}
                    disabled={submitting}
                    accessibilityRole="button"
                  >
                    <Text style={styles.leaveLinkText}>{leaveLabel}</Text>
                  </TouchableOpacity>
                )}
              </View>
            </View>
          )}

          {showing === "missingToken" && (
            <View style={styles.center}>
              <View style={styles.iconCircleError}>
                <X color={Colors.paper} size={36} strokeWidth={3} />
              </View>
              <Text style={styles.title}>Link not valid</Text>
              <Text style={styles.subtitle}>
                This reset link is missing its token. Please open the link
                directly from your email, or request a new one from the
                sign-in screen.
              </Text>
              <TouchableOpacity
                style={styles.primaryButton}
                onPress={handleLeave}
                activeOpacity={0.8}
              >
                <Text style={styles.primaryButtonText}>{leaveLabel}</Text>
              </TouchableOpacity>
            </View>
          )}

          {showing === "success" && (
            <View style={styles.broadcastFill}>
              {/* Milestone confirmation on the shared Broadcast. */}
              <BroadcastMoment
                words={[
                  { word: "Password" },
                  { word: "updated.", accent: true },
                ]}
                subtitle="Your password has been reset. Sign in with your new password to continue."
              />
              <TouchableOpacity
                style={[styles.primaryButton, styles.broadcastCta]}
                onPress={handleGoToSignIn}
                activeOpacity={0.8}
              >
                <Text style={styles.primaryButtonText}>Go to sign in</Text>
              </TouchableOpacity>
            </View>
          )}
        </ScreenContainer>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.paper },
  flex: { flex: 1 },
  scrollContent: {
    paddingTop: LOGO_HEADER_CLEARANCE,
    flexGrow: 1,
    justifyContent: "center",
  },
  content: { flex: 1, paddingHorizontal: 28, paddingVertical: 32 },
  // Full-bleed container for BroadcastMoment (it manages its own
  // centering) with the CTA beneath its caption zone.
  broadcastFill: { flex: 1, alignItems: "stretch" },
  broadcastCta: { alignSelf: "center", marginBottom: 8 },
  center: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 16,
  },
  iconCircle: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: Colors.ink,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 8,
  },
  iconCircleError: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: Colors.danger,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 8,
  },
  title: {
    ...Type.title,
    fontSize: 26,
    lineHeight: 30,
    color: Colors.ink,
    textAlign: "center",
  },
  subtitle: {
    fontFamily: Fonts.sans,
    fontSize: 15,
    color: Colors.body,
    textAlign: "center",
    lineHeight: 22,
    paddingHorizontal: 12,
  },
  formBlock: {
    width: "100%",
    gap: 10,
    marginTop: 16,
  },
  input: {
    backgroundColor: Colors.surface,
    borderRadius: 14,
    paddingHorizontal: 16,
    height: 50,
    fontSize: 15,
    color: Colors.ink,
    // Fixed height with no separate wrapper — pin vertical centering
    // directly (see AndroidInputFix's doc comment).
    ...AndroidInputFix,
  },
  errorText: {
    fontFamily: Fonts.sans,
    fontSize: 13,
    color: Colors.danger,
    textAlign: "center",
    lineHeight: 18,
  },
  primaryButton: {
    backgroundColor: Colors.ink,
    height: 52,
    borderRadius: 26,
    paddingHorizontal: 32,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 16,
    minWidth: 180,
  },
  primaryButtonDisabled: {
    backgroundColor: Colors.faint,
  },
  leaveLink: {
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  leaveLinkText: {
    fontFamily: Fonts.sansSemiBold,
    fontSize: 15,
    color: Colors.muted,
  },
  primaryButtonText: {
    color: Colors.paper,
    fontSize: 16,
    fontFamily: Fonts.sansBold,
  },
});
