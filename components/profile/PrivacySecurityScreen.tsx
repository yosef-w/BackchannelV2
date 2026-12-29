// Full-screen Privacy & Security editor. Change Password / Change Email /
// Delete Account are all sub-steps pushed within this same screen (via
// EditorScreen's onBack) instead of the old pattern of closing this modal
// and opening a second one on top of it.

import { errorText } from "@/lib/apiError";
import { ChevronRight, Lock, Mail, Trash2 } from "@/components/ui/icons";
import React, { useRef, useState } from "react";
import {
  ActivityIndicator,
  Linking,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import {
  trackChangeEmailRequested,
  trackContactSupportTapped,
  trackPasswordChanged,
  trackPrivacyPolicyTapped,
  trackTermsTapped,
} from "@/lib/analytics/mixpanel";
import { Sentry } from "@/lib/sentry";
import { changeEmail, changePassword } from "@/lib/api";
import { authApi } from "@/lib/auth-api";
import {
  isAppleSignInSupported,
  isGoogleSignInSupported,
  signInWithApple,
  signInWithGoogle,
} from "@/lib/sso";
import { isValidEmail } from "@/lib/validation";
import { useAuthStore, whileSwappingTokens } from "@/stores/useAuthStore";
import { useToastStore } from "@/stores/useToastStore";
import { useUserProfileStore } from "@/stores/useUserProfileStore";
import { EditorScreen } from "./EditorScreen";
import { AndroidInputFix, Colors, Fonts, Type } from "@/constants/theme";
import {
  PRIVACY_POLICY_URL,
  SUPPORT_EMAIL,
  TERMS_URL,
} from "@/constants/config";

type Step = "main" | "password" | "delete" | "email";

interface Props {
  visible: boolean;
  onClose: () => void;
  /** Called AFTER the backend confirms permanent deletion — the parent runs
   * its local teardown (analytics, notification schedules, stores, auth) and
   * navigates away. The API call itself lives here so a wrong password stays
   * an inline field error instead of tearing anything down. */
  onAccountDeleted: () => void | Promise<void>;
}

export function PrivacySecurityScreen({
  visible,
  onClose,
  onAccountDeleted,
}: Props) {
  const [step, setStep] = useState<Step>("main");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [passwordError, setPasswordError] = useState("");
  const [updating, setUpdating] = useState(false);
  // Return moves down the form, then submits it.
  const newPasswordRef = useRef<TextInput>(null);
  const confirmPasswordRef = useRef<TextInput>(null);
  const emailPasswordRef = useRef<TextInput>(null);
  const [deletePassword, setDeletePassword] = useState("");
  const [deleteError, setDeleteError] = useState("");
  const [deleting, setDeleting] = useState(false);
  // Apple Guideline 5.1.1(v): a passwordless (SSO-only) account must be
  // able to delete itself without a working password-reset email — Apple's
  // private-relay addresses silently drop mail from senders it hasn't
  // registered (see renderSetPasswordGate's email path above, which this
  // replaces for deletion specifically). Re-verifies with a FRESH identity
  // token from the same provider instead of a password.
  const [ssoDeleteProvider, setSsoDeleteProvider] = useState<
    "apple" | "google" | null
  >(null);
  const [ssoDeleteError, setSsoDeleteError] = useState("");
  const [newEmail, setNewEmail] = useState("");
  const [emailPassword, setEmailPassword] = useState("");
  const [emailError, setEmailError] = useState("");
  const [changingEmail, setChangingEmail] = useState(false);
  // True once the backend has sent the confirmation link — the email isn't
  // live yet (only the redeemed link flips it), so this swaps the form for
  // a "check your inbox" message rather than a success toast.
  const [emailRequestSent, setEmailRequestSent] = useState(false);
  const refreshToken = useAuthStore((s) => s.refreshToken);
  // False only for a pure-SSO (Apple/Google) account. The three password-
  // gated flows on this screen (change password/email, delete) all 400
  // server-side without one, so each swaps its form for a "set a password
  // first" gate that emails the existing forgot-password link.
  const hasPassword = useAuthStore((s) => s.hasPassword);
  const accountEmail = useUserProfileStore((s) => s.data.personal.email);
  const [setupLinkSending, setSetupLinkSending] = useState(false);
  const [setupLinkSent, setSetupLinkSent] = useState(false);
  const showToast = useToastStore((s) => s.showToast);

  const handleSendSetupLink = async () => {
    if (!accountEmail || setupLinkSending) return;
    setSetupLinkSending(true);
    try {
      await authApi.forgotPassword(accountEmail);
      setSetupLinkSent(true);
    } catch (err) {
      showToast(
        errorText(err, "Couldn't send the setup link. Please try again."),
        "error",
      );
    } finally {
      setSetupLinkSending(false);
    }
  };

  /**
   * Shown in place of any password-gated form while the account has no
   * password (pure-SSO). Sends the existing forgot-password email, which
   * doubles as "create your first password" for a passwordless account.
   */
  const renderSetPasswordGate = (headline: string, subtitle: string) => (
    <>
      <View style={styles.deleteIconCircle}>
        <Lock color={Colors.ink} size={26} strokeWidth={2.2} />
      </View>
      {setupLinkSent ? (
        <>
          <Text style={styles.deleteHeadline}>Check your inbox</Text>
          <Text style={styles.deleteSubtitle}>
            We sent a password setup link to {accountEmail}. Open it to
            create your password, then come back here. Check your spam
            folder if it doesn&apos;t show up in a minute.
          </Text>
        </>
      ) : (
        <>
          <Text style={styles.deleteHeadline}>{headline}</Text>
          <Text style={styles.deleteSubtitle}>{subtitle}</Text>
          <TouchableOpacity
            accessibilityRole="button"
            style={[
              styles.updateBtn,
              (setupLinkSending || !accountEmail) && { opacity: 0.6 },
            ]}
            onPress={handleSendSetupLink}
            disabled={setupLinkSending || !accountEmail}
            activeOpacity={0.8}
          >
            {setupLinkSending ? (
              <ActivityIndicator size="small" color={Colors.paper} />
            ) : (
              <Text style={styles.updateBtnText}>Email me a setup link</Text>
            )}
          </TouchableOpacity>
        </>
      )}
    </>
  );

  const resetPasswordFields = () => {
    setCurrentPassword("");
    setNewPassword("");
    setConfirmPassword("");
    setPasswordError("");
  };

  const resetDeleteFields = () => {
    setDeletePassword("");
    setDeleteError("");
    setSsoDeleteError("");
  };

  const resetEmailFields = () => {
    setNewEmail("");
    setEmailPassword("");
    setEmailError("");
    setEmailRequestSent(false);
  };

  const handleClose = () => {
    resetPasswordFields();
    resetDeleteFields();
    resetEmailFields();
    setSetupLinkSent(false);
    setStep("main");
    onClose();
  };

  const handleConfirmDelete = async () => {
    if (!deletePassword || deleting) return;
    setDeleteError("");
    setDeleting(true);
    try {
      await authApi.deleteAccount(deletePassword, refreshToken);
      // Deletion is done server-side; hand off to the parent for local
      // teardown + navigation. Don't reset `deleting` on this path — the
      // button stays in its spinner state for the beat until we route away,
      // instead of flashing back to a tappable "Delete" on a dead account.
      await onAccountDeleted();
    } catch (err) {
      const msg: string = err instanceof Error ? err.message : "";
      const wrongPassword = msg.toLowerCase().includes("password");
      // A failed DELETION (not a mistyped password) is a legal/App-Store
      // promise breaking — worth a Sentry issue, not just a toast.
      if (!wrongPassword) {
        Sentry.captureException(err, { tags: { flow: "account_delete" } });
      }
      setDeleteError(
        wrongPassword
          ? "That password is incorrect. Please try again."
          : errorText(err, "Couldn't delete your account. Please try again."),
      );
      setDeleting(false);
    }
  };

  const handleSsoDelete = async (provider: "apple" | "google") => {
    if (ssoDeleteProvider) return;
    setSsoDeleteError("");
    setSsoDeleteProvider(provider);
    try {
      const identity =
        provider === "apple"
          ? await signInWithApple()
          : await signInWithGoogle();
      if (!identity) {
        // User cancelled the native sheet — not an error, just back out.
        setSsoDeleteProvider(null);
        return;
      }
      await authApi.deleteAccountWithSso(
        provider,
        identity.identityToken,
        refreshToken,
      );
      // Same as handleConfirmDelete: stay in the spinner state for the
      // beat until the parent tears down and navigates away, rather than
      // flashing back to tappable buttons on a dead account.
      await onAccountDeleted();
    } catch (err) {
      Sentry.captureException(err, {
        tags: { flow: "account_delete_sso", provider },
      });
      setSsoDeleteError(
        errorText(err, "Couldn't delete your account. Please try again."),
      );
      setSsoDeleteProvider(null);
    }
  };

  const handlePasswordChange = async () => {
    setPasswordError("");

    if (!currentPassword || !newPassword || !confirmPassword) {
      setPasswordError("All fields are required");
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError("New passwords don't match");
      return;
    }
    if (newPassword.length < 8) {
      setPasswordError("Password must be at least 8 characters");
      return;
    }

    setUpdating(true);
    try {
      await whileSwappingTokens(async (refreshToken, stillSignedIn) => {
        const result = await changePassword(
          currentPassword,
          newPassword,
          refreshToken,
        );
        if (result.access_token && result.refresh_token && stillSignedIn()) {
          await useAuthStore
            .getState()
            .setAuthTokens(result.access_token, result.refresh_token);
        }
      });
      trackPasswordChanged();
      resetPasswordFields();
      setStep("main");
      showToast("Password changed successfully.", "success");
    } catch (err) {
      setPasswordError(
        errorText(err, "Failed to change password. Please try again."),
      );
    } finally {
      setUpdating(false);
    }
  };

  const handleChangeEmail = async () => {
    setEmailError("");

    if (!newEmail.trim() || !emailPassword) {
      setEmailError("Both fields are required");
      return;
    }
    if (!isValidEmail(newEmail.trim())) {
      setEmailError("Enter a valid email address");
      return;
    }

    setChangingEmail(true);
    try {
      await changeEmail(newEmail.trim(), emailPassword);
      trackChangeEmailRequested();
      setEmailRequestSent(true);
    } catch (err) {
      const msg: string = err instanceof Error ? err.message : "";
      setEmailError(
        msg.toLowerCase().includes("password")
          ? "That password is incorrect. Please try again."
          : errorText(
              err,
              "Couldn't request the email change. Please try again.",
            ),
      );
    } finally {
      setChangingEmail(false);
    }
  };

  if (step === "password") {
    if (!hasPassword) {
      return (
        <EditorScreen
          visible={visible}
          onClose={handleClose}
          onBack={() => {
            // Same shared-state concern as handleSendSetupLink's own
            // comment: setupLinkSending/setupLinkSent are single screen-
            // level state reused by all three "no password yet" gates
            // (password/email/delete). Leaving THIS gate while its own
            // request is in flight, then opening a DIFFERENT gate, used to
            // show that other gate a spinner/result it never triggered.
            // Blocking navigation away while sending keeps every gate's
            // request confined to the screen the user actually triggered
            // it from.
            if (setupLinkSending) return;
            setSetupLinkSent(false);
            setStep("main");
          }}
          title="Set a password"
        >
          {renderSetPasswordGate(
            "Set a password",
            "You signed in with Apple or Google, so this account doesn't " +
              "have a password yet. We'll email you a link to create one. " +
              "After that, both sign-in methods work.",
          )}
        </EditorScreen>
      );
    }
    return (
      <EditorScreen
        visible={visible}
        onClose={handleClose}
        onBack={() => {
          // Same guard as the Delete step below: resetPasswordFields()
          // clears passwordError too, and navigating away doesn't cancel
          // the in-flight changePassword() call — a failure landing after
          // the user has already backed out to "main" set passwordError on
          // a step the UI no longer renders, so it went completely
          // unnoticed (no toast, no visible error) with no way to tell
          // whether the password actually changed.
          if (updating) return;
          resetPasswordFields();
          setStep("main");
        }}
        title="Change password"
      >
        <Text style={styles.subtitle}>
          Choose a strong password with at least 8 characters
        </Text>

        <Text style={styles.fieldLabel}>CURRENT PASSWORD</Text>
        <View style={styles.inputWrapper}>
          <Lock color={Colors.faint} size={18} />
          <TextInput
            style={styles.input}
            placeholder="Enter current password"
            accessibilityLabel="Current password"
            returnKeyType="next"
            submitBehavior="submit"
            onSubmitEditing={() => newPasswordRef.current?.focus()}
            placeholderTextColor={Colors.muted}
            value={currentPassword}
            onChangeText={setCurrentPassword}
            secureTextEntry
            autoCapitalize="none"
            textContentType="password"
            autoComplete="password"
          />
        </View>

        <Text style={styles.fieldLabel}>NEW PASSWORD</Text>
        <View style={styles.inputWrapper}>
          <Lock color={Colors.faint} size={18} />
          <TextInput
            style={styles.input}
            ref={newPasswordRef}
            placeholder="Enter new password"
            accessibilityLabel="New password"
            returnKeyType="next"
            submitBehavior="submit"
            onSubmitEditing={() => confirmPasswordRef.current?.focus()}
            placeholderTextColor={Colors.muted}
            value={newPassword}
            onChangeText={setNewPassword}
            secureTextEntry
            autoCapitalize="none"
            textContentType="newPassword"
            autoComplete="password-new"
          />
        </View>

        <Text style={styles.fieldLabel}>CONFIRM NEW PASSWORD</Text>
        <View style={styles.inputWrapper}>
          <Lock color={Colors.faint} size={18} />
          <TextInput
            style={styles.input}
            ref={confirmPasswordRef}
            placeholder="Re-enter new password"
            accessibilityLabel="Confirm new password"
            returnKeyType="go"
            onSubmitEditing={() => {
              if (!updating) handlePasswordChange();
            }}
            placeholderTextColor={Colors.muted}
            value={confirmPassword}
            onChangeText={setConfirmPassword}
            secureTextEntry
            autoCapitalize="none"
            textContentType="newPassword"
            autoComplete="password-new"
          />
        </View>

        {passwordError ? (
          <Text style={styles.errorText}>{passwordError}</Text>
        ) : null}

        <TouchableOpacity
          accessibilityRole="button"
          style={[styles.updateBtn, updating && { opacity: 0.6 }]}
          onPress={handlePasswordChange}
          disabled={updating}
        >
          <Text style={styles.updateBtnText}>
            {updating ? "Updating…" : "Update password"}
          </Text>
        </TouchableOpacity>
      </EditorScreen>
    );
  }

  if (step === "email") {
    if (!hasPassword) {
      return (
        <EditorScreen
          visible={visible}
          onClose={handleClose}
          onBack={() => {
            // Same shared-state concern as handleSendSetupLink's own
            // comment: setupLinkSending/setupLinkSent are single screen-
            // level state reused by all three "no password yet" gates
            // (password/email/delete). Leaving THIS gate while its own
            // request is in flight, then opening a DIFFERENT gate, used to
            // show that other gate a spinner/result it never triggered.
            // Blocking navigation away while sending keeps every gate's
            // request confined to the screen the user actually triggered
            // it from.
            if (setupLinkSending) return;
            setSetupLinkSent(false);
            setStep("main");
          }}
          title="Change email"
        >
          {renderSetPasswordGate(
            "Set a password first",
            "Changing your email requires confirming a password, and this " +
              "account doesn't have one yet because you signed in with Apple " +
              "or Google. We'll email you a link to create one.",
          )}
        </EditorScreen>
      );
    }
    return (
      <EditorScreen
        visible={visible}
        onClose={handleClose}
        onBack={() => {
          // Same reasoning as the Change Password step's onBack above.
          if (changingEmail) return;
          resetEmailFields();
          setStep("main");
        }}
        title="Change email"
      >
        {emailRequestSent ? (
          <>
            <View style={styles.deleteIconCircle}>
              <Mail color={Colors.ink} size={26} strokeWidth={2.2} />
            </View>
            <Text style={styles.deleteHeadline}>Check your new inbox</Text>
            <Text style={styles.deleteSubtitle}>
              We sent a confirmation link to {newEmail.trim()}. Your email
              won&apos;t change until you open it and confirm. Check your
              spam folder if it doesn&apos;t show up in a minute.
            </Text>
            <TouchableOpacity
              accessibilityRole="button"
              style={styles.updateBtn}
              onPress={() => {
                resetEmailFields();
                setStep("main");
              }}
              activeOpacity={0.8}
            >
              <Text style={styles.updateBtnText}>Done</Text>
            </TouchableOpacity>
          </>
        ) : (
          <>
            <Text style={styles.subtitle}>
              We&apos;ll send a confirmation link to your new address. Your
              email won&apos;t change until you open it.
            </Text>

            <Text style={styles.fieldLabel}>NEW EMAIL</Text>
            <View style={styles.inputWrapper}>
              <Mail color={Colors.faint} size={18} />
              <TextInput
                style={styles.input}
                placeholder="name@example.com"
                accessibilityLabel="New email"
                textContentType="emailAddress"
                autoComplete="email"
                returnKeyType="next"
                submitBehavior="submit"
                onSubmitEditing={() => emailPasswordRef.current?.focus()}
                placeholderTextColor={Colors.muted}
                value={newEmail}
                onChangeText={setNewEmail}
                keyboardType="email-address"
                autoCapitalize="none"
                autoCorrect={false}
              />
            </View>

            <Text style={styles.fieldLabel}>CURRENT PASSWORD</Text>
            <View style={styles.inputWrapper}>
              <Lock color={Colors.faint} size={18} />
              <TextInput
                style={styles.input}
                ref={emailPasswordRef}
                placeholder="Enter your password to confirm"
                accessibilityLabel="Current password"
                returnKeyType="go"
                onSubmitEditing={() => {
                  if (!changingEmail) handleChangeEmail();
                }}
                placeholderTextColor={Colors.muted}
                value={emailPassword}
                onChangeText={setEmailPassword}
                secureTextEntry
                autoCapitalize="none"
                textContentType="password"
                autoComplete="password"
              />
            </View>

            {emailError ? (
              <Text style={styles.errorText}>{emailError}</Text>
            ) : null}

            <TouchableOpacity
              accessibilityRole="button"
              style={[styles.updateBtn, changingEmail && { opacity: 0.6 }]}
              onPress={handleChangeEmail}
              disabled={changingEmail}
            >
              {changingEmail ? (
                <ActivityIndicator size="small" color={Colors.paper} />
              ) : (
                <Text style={styles.updateBtnText}>Send confirmation link</Text>
              )}
            </TouchableOpacity>
          </>
        )}
      </EditorScreen>
    );
  }

  if (step === "delete") {
    if (!hasPassword) {
      const appleSupported = isAppleSignInSupported();
      const googleSupported = isGoogleSignInSupported();
      const ssoBusy = !!ssoDeleteProvider;
      return (
        <EditorScreen
          visible={visible}
          onClose={handleClose}
          onBack={() => {
            if (ssoBusy || setupLinkSending) return;
            resetDeleteFields();
            setSetupLinkSent(false);
            setStep("main");
          }}
          title="Delete account"
        >
          <View style={styles.deleteIconCircle}>
            <Trash2 color={Colors.ink} size={26} strokeWidth={2.2} />
          </View>

          <Text style={styles.deleteHeadline}>This is permanent</Text>
          <Text style={styles.deleteSubtitle}>
            Deleting your account erases everything, right away. There is
            no grace period and no way to undo it. Since you signed in
            with {appleSupported && googleSupported
              ? "Apple or Google"
              : appleSupported
                ? "Apple"
                : "Google"}, verify with that provider again to confirm
            it&apos;s you.
          </Text>

          <View style={styles.deleteWarningCard}>
            {[
              "Your profile, photo, and résumé are permanently erased",
              "All matches and conversations are deleted for good",
              "Your expressed interest, referrals, and check-in history are removed",
            ].map((line) => (
              <View key={line} style={styles.deleteWarningRow}>
                <View style={styles.deleteWarningDot} />
                <Text style={styles.deleteWarningText}>{line}</Text>
              </View>
            ))}
          </View>

          {ssoDeleteError ? (
            <Text style={styles.errorText}>{ssoDeleteError}</Text>
          ) : null}

          {appleSupported && (
            <TouchableOpacity
              accessibilityRole="button"
              style={[
                styles.deleteConfirmBtn,
                ssoBusy && styles.deleteConfirmBtnDisabled,
              ]}
              onPress={() => handleSsoDelete("apple")}
              disabled={ssoBusy}
              activeOpacity={0.8}
            >
              {ssoDeleteProvider === "apple" ? (
                <ActivityIndicator size="small" color={Colors.paper} />
              ) : (
                <Text style={styles.deleteConfirmBtnText}>
                  Verify with Apple to delete
                </Text>
              )}
            </TouchableOpacity>
          )}
          {googleSupported && (
            <TouchableOpacity
              accessibilityRole="button"
              style={[
                styles.deleteConfirmBtn,
                ssoBusy && styles.deleteConfirmBtnDisabled,
                appleSupported && { marginTop: 10 },
              ]}
              onPress={() => handleSsoDelete("google")}
              disabled={ssoBusy}
              activeOpacity={0.8}
            >
              {ssoDeleteProvider === "google" ? (
                <ActivityIndicator size="small" color={Colors.paper} />
              ) : (
                <Text style={styles.deleteConfirmBtnText}>
                  Verify with Google to delete
                </Text>
              )}
            </TouchableOpacity>
          )}

          <TouchableOpacity
            accessibilityRole="button"
            style={styles.deleteCancelBtn}
            onPress={() => {
              if (ssoBusy) return;
              resetDeleteFields();
              setStep("main");
            }}
            disabled={ssoBusy}
            activeOpacity={0.7}
          >
            <Text style={styles.deleteCancelBtnText}>Keep my account</Text>
          </TouchableOpacity>

          {/* Never a dead end: on the rare device where neither native SSO
              module is available, fall back to the email-setup-link gate
              instead of leaving no path to delete at all. */}
          {!appleSupported &&
            !googleSupported &&
            renderSetPasswordGate(
              "Set a password first",
              "Deleting your account requires confirming a password, and " +
                "this account doesn't have one yet because you signed in " +
                "with Apple or Google. We'll email you a link to create " +
                "one. Once it's set, come back here to delete your account.",
            )}
        </EditorScreen>
      );
    }
    return (
      <EditorScreen
        visible={visible}
        onClose={handleClose}
        onBack={() => {
          if (deleting) return;
          resetDeleteFields();
          setStep("main");
        }}
        title="Delete account"
      >
        <View style={styles.deleteIconCircle}>
          <Trash2 color={Colors.ink} size={26} strokeWidth={2.2} />
        </View>

        <Text style={styles.deleteHeadline}>This is permanent</Text>
        <Text style={styles.deleteSubtitle}>
          Deleting your account erases everything, right away. There is no
          grace period and no way to undo it.
        </Text>

        <View style={styles.deleteWarningCard}>
          {[
            "Your profile, photo, and résumé are permanently erased",
            "All matches and conversations are deleted for good",
            "Your expressed interest, referrals, and check-in history are removed",
          ].map((line) => (
            <View key={line} style={styles.deleteWarningRow}>
              <View style={styles.deleteWarningDot} />
              <Text style={styles.deleteWarningText}>{line}</Text>
            </View>
          ))}
        </View>

        <Text style={styles.fieldLabel}>CONFIRM YOUR PASSWORD</Text>
        <View style={styles.inputWrapper}>
          <Lock color={Colors.faint} size={18} />
          <TextInput
            style={styles.input}
            placeholder="Enter your password to continue"
            accessibilityLabel="Password"
            placeholderTextColor={Colors.muted}
            value={deletePassword}
            onChangeText={(t) => {
              setDeletePassword(t);
              if (deleteError) setDeleteError("");
            }}
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
            editable={!deleting}
            textContentType="password"
            autoComplete="password"
          />
        </View>

        {deleteError ? (
          <Text style={styles.errorText}>{deleteError}</Text>
        ) : null}

        <TouchableOpacity
          accessibilityRole="button"
          style={[
            styles.deleteConfirmBtn,
            (!deletePassword || deleting) && styles.deleteConfirmBtnDisabled,
          ]}
          onPress={handleConfirmDelete}
          disabled={!deletePassword || deleting}
          activeOpacity={0.8}
        >
          {deleting ? (
            <ActivityIndicator size="small" color={Colors.paper} />
          ) : (
            <Text style={styles.deleteConfirmBtnText}>
              Permanently delete my account
            </Text>
          )}
        </TouchableOpacity>

        <TouchableOpacity
          accessibilityRole="button"
          style={styles.deleteCancelBtn}
          onPress={() => {
            if (deleting) return;
            resetDeleteFields();
            setStep("main");
          }}
          disabled={deleting}
          activeOpacity={0.7}
        >
          <Text style={styles.deleteCancelBtnText}>Keep my account</Text>
        </TouchableOpacity>
      </EditorScreen>
    );
  }

  return (
    <EditorScreen visible={visible} onClose={handleClose} title="Privacy & security">
      <Text style={styles.groupLabel}>PROFILE</Text>
      <View style={styles.group}>
        <View style={styles.row}>
          <View style={{ flex: 1, marginRight: 12 }}>
            <Text style={styles.rowLabel}>Profile visibility</Text>
            <Text style={styles.rowDescription}>Who can see your profile</Text>
          </View>
          <Text style={styles.rowValue}>Public</Text>
        </View>
      </View>

      <Text style={styles.groupLabel}>SECURITY</Text>
      <View style={styles.group}>
        <TouchableOpacity
          accessibilityRole="button"
          style={styles.actionRow}
          onPress={() => setStep("password")}
        >
          <View style={{ flex: 1, marginRight: 12 }}>
            <Text style={styles.rowLabel}>
              {hasPassword ? "Change password" : "Set a password"}
            </Text>
            <Text style={styles.rowDescription}>
              {hasPassword
                ? "Update your password"
                : "Create a password for your account"}
            </Text>
          </View>
          <ChevronRight color={Colors.faint} size={20} />
        </TouchableOpacity>
        <TouchableOpacity
          accessibilityRole="button"
          style={[styles.actionRow, { borderBottomWidth: 0 }]}
          onPress={() => setStep("email")}
        >
          <View style={{ flex: 1, marginRight: 12 }}>
            <Text style={styles.rowLabel}>Change email</Text>
            <Text style={styles.rowDescription}>
              Update the email you log in with
            </Text>
          </View>
          <ChevronRight color={Colors.faint} size={20} />
        </TouchableOpacity>
      </View>

      <Text style={styles.groupLabel}>SUPPORT</Text>
      <View style={styles.group}>
        <TouchableOpacity
          accessibilityRole="button"
          style={[styles.actionRow, { borderBottomWidth: 0 }]}
          onPress={() => {
            trackContactSupportTapped();
            Linking.openURL(`mailto:${SUPPORT_EMAIL}`).catch(() =>
              showToast(
                `Couldn't open your mail app. Reach us at ${SUPPORT_EMAIL}.`,
                "error",
              ),
            );
          }}
        >
          <View style={{ flex: 1, marginRight: 12 }}>
            <Text style={styles.rowLabel}>Contact support</Text>
            <Text style={styles.rowDescription}>
              Report a problem or get help at {SUPPORT_EMAIL}
            </Text>
          </View>
          <ChevronRight color={Colors.faint} size={20} />
        </TouchableOpacity>
      </View>

      <Text style={styles.groupLabel}>LEGAL</Text>
      <View style={styles.group}>
        <TouchableOpacity
          accessibilityRole="button"
          style={styles.actionRow}
          onPress={() => {
            trackTermsTapped();
            Linking.openURL(TERMS_URL).catch(() =>
              showToast("Couldn't open that link.", "error"),
            );
          }}
        >
          <View style={{ flex: 1, marginRight: 12 }}>
            <Text style={styles.rowLabel}>Terms of Service</Text>
            <Text style={styles.rowDescription}>Read our terms of service</Text>
          </View>
          <ChevronRight color={Colors.faint} size={20} />
        </TouchableOpacity>
        <TouchableOpacity
          accessibilityRole="button"
          style={[styles.actionRow, { borderBottomWidth: 0 }]}
          onPress={() => {
            trackPrivacyPolicyTapped();
            Linking.openURL(PRIVACY_POLICY_URL).catch(() =>
              showToast("Couldn't open that link.", "error"),
            );
          }}
        >
          <View style={{ flex: 1, marginRight: 12 }}>
            <Text style={styles.rowLabel}>Privacy Policy</Text>
            <Text style={styles.rowDescription}>How we handle your data</Text>
          </View>
          <ChevronRight color={Colors.faint} size={20} />
        </TouchableOpacity>
      </View>

      <Text style={styles.groupLabel}>ACCOUNT REMOVAL</Text>
      <TouchableOpacity
        accessibilityRole="button"
        style={styles.deleteRow}
        onPress={() => setStep("delete")}
      >
        <Trash2 color={Colors.ink} size={18} />
        <View style={{ flex: 1, marginLeft: 12 }}>
          <Text style={styles.deleteTitle}>Delete account</Text>
          <Text style={styles.rowDescription}>
            Remove your account permanently
          </Text>
        </View>
        <ChevronRight color={Colors.faint} size={20} />
      </TouchableOpacity>
    </EditorScreen>
  );
}

const styles = StyleSheet.create({
  groupLabel: {
    fontSize: 12,
    fontFamily: Fonts.sansBold,
    color: Colors.muted,
    letterSpacing: 0.8,
    marginBottom: 10,
    marginTop: 4,
  },
  // Flat hairline group — the Docket rebrand retired the recessed box;
  // rows sit on the paper between rules, same as HubSection.
  group: {
    borderTopWidth: 1,
    borderTopColor: Colors.border,
    marginBottom: 28,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  actionRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  rowLabel: { fontSize: 15, fontFamily: Fonts.sansBold, color: Colors.ink },
  rowDescription: {
    fontFamily: Fonts.sans,
    fontSize: 12,
    color: Colors.muted,
    marginTop: 2,
    lineHeight: 16,
  },
  rowValue: { fontSize: 14, fontFamily: Fonts.sansBold, color: Colors.muted },
  deleteRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 14,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: Colors.border,
    marginBottom: 12,
  },
  deleteTitle: { fontSize: 15, fontFamily: Fonts.sansBold, color: Colors.ink },
  subtitle: {
    fontFamily: Fonts.sans,
    fontSize: 13,
    color: Colors.muted,
    marginBottom: 20,
    lineHeight: 18,
  },
  fieldLabel: {
    fontSize: 12,
    fontFamily: Fonts.sansBold,
    color: Colors.muted,
    letterSpacing: 0.6,
    marginBottom: 8,
  },
  inputWrapper: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: Colors.offWhite,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingHorizontal: 14,
    // minHeight (not height) — a fixed height clips the input at large
    // Dynamic Type; paddingVertical keeps single-line text centered while
    // letting the wrapper grow if it ever needs to.
    minHeight: 48,
    paddingVertical: 8,
    marginBottom: 20,
  },
  input: {
    flex: 1,
    fontSize: 15,
    color: Colors.ink,
    // The wrapper owns the height — zero the input's own padding and pin
    // vertical centering (see AndroidInputFix's doc comment).
    paddingVertical: 0,
    ...AndroidInputFix,
  },
  errorText: {
    fontSize: 13,
    color: Colors.danger,
    fontFamily: Fonts.sansSemiBold,
    marginBottom: 16,
  },
  updateBtn: {
    backgroundColor: Colors.ink,
    borderRadius: 14,
    // minHeight (not height) — lets the button grow instead of clipping
    // its label at large Dynamic Type or in a narrow window.
    minHeight: 52,
    paddingVertical: 14,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 8,
  },
  updateBtnText: { color: Colors.paper, fontSize: 15, fontFamily: Fonts.sansBold },
  // ── Delete-account confirmation step ────────────────────────────────
  // Monochrome like the rest of the app's primary/destructive actions
  // (Unmatch, Send, etc.) — severity is carried by the copy, the warning
  // list, and the required password, not by color.
  deleteIconCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: Colors.surface,
    alignItems: "center",
    justifyContent: "center",
    alignSelf: "center",
    marginTop: 8,
    marginBottom: 18,
  },
  // Also used by the "Set a password first" gate (same modal shell) —
  // 22px, above the serif floor, same tier as the other modal titles.
  deleteHeadline: {
    ...Type.heading,
    color: Colors.ink,
    textAlign: "center",
    marginBottom: 10,
  },
  deleteSubtitle: {
    fontSize: 14,
    color: Colors.body,
    textAlign: "center",
    lineHeight: 21,
    fontFamily: Fonts.sansMedium,
    marginBottom: 22,
    paddingHorizontal: 4,
  },
  // Flat between hairlines, not a tinted box.
  deleteWarningCard: {
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: Colors.border,
    paddingVertical: 14,
    marginBottom: 24,
    gap: 10,
  },
  deleteWarningRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
  },
  deleteWarningDot: {
    width: 5,
    height: 5,
    borderRadius: 3,
    backgroundColor: Colors.ink,
    marginTop: 7,
  },
  deleteWarningText: {
    flex: 1,
    fontSize: 13,
    color: Colors.body,
    lineHeight: 19,
    fontFamily: Fonts.sansSemiBold,
  },
  deleteConfirmBtn: {
    backgroundColor: Colors.ink,
    borderRadius: 14,
    // minHeight (not height) — "Permanently delete my account" (15pt,
    // weight 800) can wrap at large Dynamic Type or in a narrow window
    // (Slide Over); a fixed height clipped it instead of growing.
    minHeight: 52,
    paddingVertical: 14,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 4,
  },
  deleteConfirmBtnDisabled: {
    opacity: 0.4,
  },
  deleteConfirmBtnText: { color: Colors.paper, fontSize: 15, fontFamily: Fonts.sansBold },
  deleteCancelBtn: {
    minHeight: 44,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 14,
  },
  deleteCancelBtnText: { color: Colors.muted, fontSize: 14, fontFamily: Fonts.sansSemiBold },
});
