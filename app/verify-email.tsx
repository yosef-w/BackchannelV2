/**
 * /verify-email
 *
 * Handles the deep link from the verification email sent by the backend after
 * registration (PR #38). Reads `?token=<JWT>` from the URL, calls
 * POST /api/auth/verify-email/, and renders a result screen.
 *
 * Deep-link entry points:
 *   - backchannelv2://verify-email?token=<JWT>      (custom scheme; works in dev/standalone)
 *   - https://<universal-link>/verify-email?token=  (if/when we add Apple/Android app links)
 *
 * The endpoint is auth-free (the token in the body carries identity). Tokens
 * are single-use: opening the same link twice fails the second time, so the
 * failure screen allows for an email that is in fact already verified.
 */

import { LOGO_HEADER_CLEARANCE, LogoHeader } from "@/components/brand/LogoHeader";
import { DoorLoader } from "@/components/brand/DoorPieces";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Mail, X } from "@/components/ui/icons";
import { BroadcastMoment } from "@/components/cinema/BroadcastMoment";
import { ConfirmPop } from "@/components/cinema/ConfirmPop";
import React, { useEffect, useState } from "react";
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
    trackResendVerificationRequested,
    trackVerifyEmailFailed,
    trackVerifyEmailOpened,
    trackVerifyEmailSucceeded,
} from "@/lib/analytics/mixpanel";
import { authApi } from "@/lib/auth-api";
import { useAuthStore } from "@/stores/useAuthStore";
import { useUserProfileStore } from "@/stores/useUserProfileStore";
import { AndroidInputFix, Colors, Fonts, Type } from "@/constants/theme";
import { ScreenContainer } from "@/components/ui/ScreenContainer";

type Status = "loading" | "success" | "alreadyVerified" | "error";

export default function VerifyEmailRoute() {
  const router = useRouter();
  const { token } = useLocalSearchParams<{ token?: string }>();

  const [status, setStatus] = useState<Status>("loading");
  const [errorMessage, setErrorMessage] = useState<string>("");
  // The link itself was refused, as opposed to the request not going through.
  const [linkRejected, setLinkRejected] = useState(false);
  const [resendError, setResendError] = useState("");

  // Whatever is underneath still thinks a work email is unverified (the
  // gate on a sponsor's Home), so refresh the profile. Keyed on the session
  // too: opened cold, the link can be verified before the tokens load.
  const verified = status === "success" || status === "alreadyVerified";
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  useEffect(() => {
    if (verified && isAuthenticated) {
      useUserProfileStore.getState().fetchFromBackend();
    }
  }, [verified, isAuthenticated]);
  // Resending below only covers the sign-in email.
  const needsWorkEmail = useUserProfileStore(
    (state) => !!state.data.personal.workEmail && !state.workEmailVerified,
  );
  const isSponsor = useAuthStore((state) => state.role === "Sponsor");

  // Resend state — used when verification fails (e.g. expired token)
  const [resendEmail, setResendEmail] = useState("");
  const [resending, setResending] = useState(false);
  const [resendSent, setResendSent] = useState(false);

  useEffect(() => {
    const verify = async () => {
      trackVerifyEmailOpened({
        hasToken: typeof token === "string" && token.length > 0,
      });
      if (!token || typeof token !== "string") {
        setStatus("error");
        setErrorMessage(
          "This verification link is missing its token. Please open the link directly from your email.",
        );
        trackVerifyEmailFailed("missing_token");
        return;
      }

      try {
        const res = await authApi.verifyEmail(token);
        // Backend uses two distinct messages — both are 200 OK.
        const alreadyVerified =
          typeof res.message === "string" &&
          res.message.toLowerCase().includes("already");
        if (alreadyVerified) {
          setStatus("alreadyVerified");
        } else {
          setStatus("success");
        }
        trackVerifyEmailSucceeded({ alreadyVerified });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        const rejected = /invalid|expired/i.test(msg);
        setLinkRejected(rejected);
        setStatus("error");
        setErrorMessage(
          rejected
            ? "It has expired or was already used. If you've opened it before, your email is already verified and there's nothing else to do."
            : msg || "We couldn't check this link. Please try again.",
        );
        trackVerifyEmailFailed(msg || "unknown");
      }
    };

    verify();
  }, [token]);

  const handleResend = async () => {
    const email = resendEmail.trim();
    if (!email) return;
    trackResendVerificationRequested({ source: "verify_email_screen" });
    setResendError("");
    try {
      setResending(true);
      await authApi.resendVerificationEmail(email);
      // Endpoint always returns 200 (anti-enumeration), so we always show the
      // same success state regardless of whether the email actually exists.
      setResendSent(true);
    } catch (err) {
      // 429 = rate-limited; surface it so the user knows to back off.
      const msg = err instanceof Error ? err.message : String(err);
      setResendError(
        /429|throttled|rate/i.test(msg)
          ? "Too many attempts. Please try again in a few minutes."
          : "Couldn't send the verification email. Try again later.",
      );
    } finally {
      setResending(false);
    }
  };

  const handleContinue = () => {
    // This screen is reached from a link, so whatever the user was doing
    // is still underneath it: the questionnaire mid-signup (the applicant
    // account — and this email — is created at its FIRST step, so tapping
    // the link while the app is open is the common case), or the tabs
    // shell for an already-onboarded user. Going "to the dashboard" from
    // here used to dismissAll() + replace, which threw away an in-progress
    // questionnaire and left a half-filled profile — exactly what splash's
    // pendingRole routing exists to prevent. Return to wherever they were.
    // Opened cold (no history), hand the decision to splash: it knows
    // about auth state and a pending signup, and hasn't latched yet.
    if (router.canGoBack()) router.back();
    else router.replace("/splash");
  };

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
        {status === "loading" && (
          <View style={styles.center}>
            <DoorLoader size={34} label="Verifying your email" />
            <Text style={styles.loadingText}>Verifying your email…</Text>
          </View>
        )}

        {(status === "success" || status === "alreadyVerified") && (
          <View style={styles.broadcastFill}>
            {/* Milestone confirmation on the shared Broadcast — freshly
                verified gets the full moment; "already verified" is old
                news, so its beat plays silently (no haptics). */}
            <BroadcastMoment
              haptics={status === "success"}
              words={
                status === "success"
                  ? [{ word: "Email" }, { word: "verified.", accent: true }]
                  : [{ word: "Already" }, { word: "verified.", accent: true }]
              }
              subtitle={
                status === "success"
                  ? "Thanks for confirming. You're all set."
                  : "Your email was already verified. Nothing else to do."
              }
            />
            <TouchableOpacity
              style={[styles.primaryButton, styles.broadcastCta]}
              onPress={handleContinue}
              activeOpacity={0.8}
            >
              <Text style={styles.primaryButtonText}>Continue</Text>
            </TouchableOpacity>
          </View>
        )}

        {status === "error" && (
          <View style={styles.center}>
            <View style={styles.iconCircleError}>
              <X color={Colors.paper} size={36} strokeWidth={3} />
            </View>
            <Text style={styles.title}>
              {linkRejected ? "This link didn't work" : "Verification failed"}
            </Text>
            <Text style={styles.subtitle}>{errorMessage}</Text>
            {isAuthenticated && isSponsor && needsWorkEmail && (
              <Text style={styles.subtitle}>
                Was it for your work email? Go back to the app and tap
                &ldquo;Verify your work email&rdquo; on your Feed to get a new
                link.
              </Text>
            )}

            {resendSent ? (
              <View style={styles.resendSentBlock}>
                <ConfirmPop size={56} icon={<Mail color={Colors.paper} size={22} />} />
                <Text style={styles.resendSentText}>
                  If you sign in with that address and it isn&apos;t verified
                  yet, a new link is on its way.
                </Text>
              </View>
            ) : (
              <View style={styles.resendBlock}>
                <Text style={styles.resendLabel}>
                  Send a new link to the email you sign in with
                </Text>
                <TextInput
                  style={styles.input}
                  placeholder="you@example.com"
                  placeholderTextColor={Colors.muted}
                  value={resendEmail}
                  onChangeText={setResendEmail}
                  keyboardType="email-address"
                  autoCapitalize="none"
                  autoCorrect={false}
                  textContentType="emailAddress"
                  autoComplete="email"
                  returnKeyType="send"
                  onSubmitEditing={handleResend}
                />
                <TouchableOpacity
                  style={[
                    styles.primaryButton,
                    (!resendEmail.trim() || resending) &&
                      styles.primaryButtonDisabled,
                  ]}
                  onPress={handleResend}
                  disabled={!resendEmail.trim() || resending}
                  activeOpacity={0.8}
                >
                  {resending ? (
                    <ActivityIndicator color={Colors.paper} />
                  ) : (
                    <Text style={styles.primaryButtonText}>Resend</Text>
                  )}
                </TouchableOpacity>
                {resendError !== "" && (
                  <Text style={styles.subtitle}>{resendError}</Text>
                )}
              </View>
            )}

            <TouchableOpacity
              style={styles.secondaryButton}
              onPress={handleContinue}
              activeOpacity={0.7}
            >
              <Text style={styles.secondaryButtonText}>Back to app</Text>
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
  center: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 16,
  },
  // Full-bleed container for BroadcastMoment (it manages its own
  // centering) with the Continue button beneath its caption zone.
  broadcastFill: {
    flex: 1,
    alignItems: "stretch",
  },
  broadcastCta: { alignSelf: "center", marginBottom: 8 },
  loadingText: { fontFamily: Fonts.sans, fontSize: 14, color: Colors.body, marginTop: 12 },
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
  primaryButtonText: {
    color: Colors.paper,
    fontSize: 16,
    fontFamily: Fonts.sansBold,
  },
  secondaryButton: {
    paddingVertical: 14,
    paddingHorizontal: 24,
    marginTop: 4,
  },
  secondaryButtonText: {
    color: Colors.body,
    fontSize: 14,
    fontFamily: Fonts.sansSemiBold,
  },
  resendBlock: {
    width: "100%",
    gap: 10,
    marginTop: 16,
  },
  resendLabel: {
    fontSize: 13,
    fontFamily: Fonts.sansBold,
    color: Colors.body,
    textAlign: "center",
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
  // Column layout — the ConfirmPop sits above the copy (the old row put
  // a static Mail icon beside it).
  resendSentBlock: {
    alignItems: "center",
    gap: 4,
    backgroundColor: Colors.surface,
    borderRadius: 14,
    paddingHorizontal: 16,
    paddingVertical: 14,
    marginTop: 4,
  },
  resendSentText: {
    flex: 1,
    fontFamily: Fonts.sans,
    fontSize: 13,
    color: Colors.body,
    lineHeight: 18,
  },
});
