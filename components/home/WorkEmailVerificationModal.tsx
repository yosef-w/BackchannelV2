import { isRateLimited } from "@/lib/apiError";
import { SheetOverlay } from "@/components/ui/SheetOverlay";
import { ChevronRight, Info } from "@/components/ui/icons";
import React, { useEffect, useState } from "react";
import {
  ActivityIndicator,
  Linking,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { authApi } from "@/lib/auth-api";
import {
  trackTesterModeEnabled,
  trackWorkEmailResendRequested,
  trackWorkEmailUpdated,
  trackWorkEmailVerifyChecked,
} from "@/lib/analytics/mixpanel";
import { useUserProfileStore } from "@/stores/useUserProfileStore";
import { DismissibleSheet, SheetScrollView } from "../ui/DismissibleSheet";
import { DoorPop } from "@/components/brand/DoorPieces";
import { Colors, Fonts, Radii, Type } from "@/constants/theme";
import { hitSlopTo44 } from "@/lib/responsive";

interface WorkEmailVerificationModalProps {
  visible: boolean;
  onClose: () => void;
  /** Parent flips the shared isTester flag and closes the modal; this
   * component only triggers the analytics event. */
  onTesterBypass: () => void;
  /** Who the held connect is for (Home's gates that remember). Named in
   * the sheet so they know it isn't lost. */
  heldFor?: string | null;
}

/**
 * Soft gate blocking sponsor swiping until their work email is verified.
 * Extracted from HomeView as a self-contained modal: isEditingWorkEmail/
 * editedWorkEmail/emailVerifStatus/emailVerifyLoading have zero readers
 * outside this UI (confirmed by a state-ownership audit before extraction).
 * pendingWorkEmail, profileData, fetchFromBackend, and updatePersonalStore
 * all come straight from useUserProfileStore, so this component reads them
 * directly rather than needing them threaded in as props.
 */
export function WorkEmailVerificationModal({
  visible,
  onClose,
  onTesterBypass,
  heldFor = null,
}: WorkEmailVerificationModalProps) {
  const profileData = useUserProfileStore((state) => state.data);
  const pendingWorkEmail = useUserProfileStore(
    (state) => state.pendingWorkEmail,
  );
  const setPendingWorkEmail = useUserProfileStore(
    (state) => state.setPendingWorkEmail,
  );
  const fetchFromBackend = useUserProfileStore(
    (state) => state.fetchFromBackend,
  );
  const updatePersonalStore = useUserProfileStore(
    (state) => state.updatePersonal,
  );

  const [isEditingWorkEmail, setIsEditingWorkEmail] = useState(false);
  const [editedWorkEmail, setEditedWorkEmail] = useState("");
  // One status line under the buttons, but with a TONE — "Sent!" used to
  // render in the same danger red as real failures because everything
  // funneled through a single error string (PM: success reading as
  // "something went wrong"). No green exists in this palette by design,
  // so success = ink, info = body gray, error = danger.
  const [emailVerifStatus, setEmailVerifStatus] = useState<{
    text: string;
    tone: "error" | "success" | "info";
  } | null>(null);
  const [emailVerifyLoading, setEmailVerifyLoading] = useState(false);
  const [resending, setResending] = useState(false);
  // Brief "you're in" beat between verification confirming and the gate
  // closing itself — see the "I've Verified" handler.
  const [showVerifiedBeat, setShowVerifiedBeat] = useState(false);

  // Clear any stale error message whenever the gate re-opens — mirrors the
  // original handleSwipe() call site, which cleared this right before
  // setting the modal visible (the Modal's `visible` prop toggles without
  // unmounting this component, so state would otherwise persist).
  useEffect(() => {
    if (visible) setEmailVerifStatus(null);
  }, [visible]);

  const resetAndClose = () => {
    setShowVerifiedBeat(false);
    setIsEditingWorkEmail(false);
    setEditedWorkEmail("");
    setEmailVerifStatus(null);
    onClose();
  };

  const displayedEmail = (pendingWorkEmail || profileData?.personal?.workEmail || "").trim();
  // With no address on file nothing was sent, so there is no mail to open or
  // link to resend: ask for the address first.
  const editing = isEditingWorkEmail || !displayedEmail;

  // Extracted so both the "Save & resend" button's onPress AND the
  // TextInput's Return key (added for keyboard-only submission — a short
  // sheet in Split View/Stage Manager can otherwise leave a lone Save
  // button pushed under the keyboard with no visible way to submit) call
  // the exact same logic.
  const handleSaveWorkEmail = async () => {
    const trimmed = editedWorkEmail.trim();
    if (!/^\S+@\S+\.\S+$/.test(trimmed)) {
      setEmailVerifStatus({
        text: "That doesn't look like a valid email.",
        tone: "error",
      });
      return;
    }
    setEmailVerifyLoading(true);
    setEmailVerifStatus(null);
    try {
      // Two coordinated backend calls + a local mirror:
      //   1. PATCH sponsor profile so the backend
      //      persists work_email immediately and
      //      auto-flips work_email_verified=FALSE
      //      (services/profiles.py:162). Without this
      //      the column doesn't update until the user
      //      clicks the verification link.
      //   2. Send the verification email — backend
      //      embeds the email in a JWT; on link click
      //      it re-saves and flips verified=TRUE.
      // Run them in parallel since they're independent.
      await Promise.all([
        authApi.updateWorkEmail(trimmed),
        authApi.sendWorkEmailVerification(trimmed),
      ]);
      await setPendingWorkEmail(trimmed);
      trackWorkEmailUpdated();
      // Mirror to data.personal.workEmail so ProfileView
      // reflects the new address immediately without
      // waiting for a full profile refetch.
      await updatePersonalStore({ workEmail: trimmed });
      setIsEditingWorkEmail(false);
      setEditedWorkEmail("");
      setEmailVerifStatus({
        text: `Sent! Check ${trimmed}, including your spam folder.`,
        tone: "success",
      });
    } catch (err) {
      setEmailVerifStatus({
        text: isRateLimited(err)
          ? "Too many sends. Please wait a bit and try again."
          : "Couldn't send to that address. Please try again.",
        tone: "error",
      });
    } finally {
      setEmailVerifyLoading(false);
    }
  };

  return (
    <SheetOverlay
      onClose={resetAndClose}
      keyboardAvoiding
      style={styles.emailVerifOverlay}
    >
      <DismissibleSheet
        onDismiss={resetAndClose}
        scrollDismiss
        fitsScreen
        style={styles.emailVerifModal}
      >
        {showVerifiedBeat ? (
          /* The unlock beat — replaces the whole sheet body for ~1.4s
             before the gate closes itself. */
          <View style={styles.verifiedBeat}>
            <DoorPop size={72} />
            <Text style={styles.emailVerifTitle}>Verified. You&apos;re in.</Text>
            <Text style={styles.verifiedBeatSub}>
              {heldFor ? `Your connect with ${heldFor} is on its way.` : "You can connect now."}
            </Text>
          </View>
        ) : (
          <>
        <SheetScrollView keyboardShouldPersistTaps="handled">
        <Text style={styles.emailVerifEyebrow}>
          {heldFor ? `YOUR CONNECT WITH ${heldFor.toUpperCase()} IS SAVED` : "FOR SPONSORS"}
        </Text>
        <Text style={styles.emailVerifTitle}>
          {displayedEmail ? "Verify" : "Add"} your <Text style={styles.emailVerifTitleEm}>work email.</Text>
        </Text>

        {editing ? (
          <Text style={styles.emailVerifSubtitle}>
            {displayedEmail
              ? "We'll send a new link to the address you enter."
              : "To connect with applicants, confirm where you work. We'll send a link to this address."}
          </Text>
        ) : (
          <>
            <Text style={styles.emailVerifSubtitle}>
              To connect with applicants, open the link we sent to{" "}
              <Text style={styles.emailVerifAddress}>{displayedEmail}</Text>
            </Text>
            <TouchableOpacity
              onPress={() => {
                setEditedWorkEmail(displayedEmail);
                setIsEditingWorkEmail(true);
                setEmailVerifStatus(null);
              }}
              activeOpacity={0.7}
              hitSlop={hitSlopTo44(160, 30)}
              accessibilityRole="button"
            >
              <Text style={styles.emailVerifEditLink}>
                Wrong email? Update it
              </Text>
            </TouchableOpacity>

            <View style={styles.emailVerifSpamHint}>
              <Info color={Colors.muted} size={13} strokeWidth={2} />
              <Text style={styles.emailVerifSpamHintText}>
                Don&apos;t see it? Check your spam or junk folder. It can take a
                minute to arrive.
              </Text>
            </View>

            <View style={styles.emailVerifInfoBox}>
              <Text style={styles.emailVerifInfoText}>
                This keeps the network trusted. Every applicant knows
                they&apos;re talking to a real, verified professional.
              </Text>
            </View>
          </>
        )}
        </SheetScrollView>

        {/* Below the scrolling part, so it stays in view above the keyboard. */}
        {editing ? (
          <View style={styles.emailVerifEditBlock}>
            <TextInput
              value={editedWorkEmail}
              onChangeText={setEditedWorkEmail}
              placeholder="name@company.com"
              placeholderTextColor={Colors.muted}
              style={styles.emailVerifEditInput}
              keyboardType="email-address"
              textContentType="emailAddress"
              autoComplete="email"
              autoCapitalize="none"
              autoCorrect={false}
              autoFocus
              returnKeyType="send"
              onSubmitEditing={handleSaveWorkEmail}
              editable={!emailVerifyLoading}
              accessibilityLabel="Work email"
            />
            <View style={styles.emailVerifEditActions}>
              {!!displayedEmail && (
                <TouchableOpacity
                  onPress={() => {
                    setIsEditingWorkEmail(false);
                    setEditedWorkEmail("");
                    setEmailVerifStatus(null);
                  }}
                  style={styles.emailVerifEditCancel}
                  activeOpacity={0.7}
                  disabled={emailVerifyLoading}
                  accessibilityRole="button"
                >
                  <Text style={styles.emailVerifEditCancelText}>Cancel</Text>
                </TouchableOpacity>
              )}
              <TouchableOpacity
                onPress={handleSaveWorkEmail}
                style={styles.emailVerifEditSave}
                activeOpacity={0.8}
                disabled={emailVerifyLoading}
                accessibilityRole="button"
                accessibilityState={{ disabled: emailVerifyLoading, busy: emailVerifyLoading }}
              >
                {emailVerifyLoading ? (
                  <ActivityIndicator size="small" color={Colors.paper} />
                ) : (
                  <Text style={styles.emailVerifEditSaveText}>
                    {displayedEmail ? "Save and resend" : "Send link"}
                  </Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        ) : (
          <>
        <TouchableOpacity
          style={styles.emailVerifPrimaryBtn}
          accessibilityRole="button"
          onPress={() => {
            Linking.openURL("message:").catch(() => {
              setEmailVerifStatus({
                text: "Couldn't open Mail. Open your email app to find the link.",
                tone: "info",
              });
            });
          }}
          activeOpacity={0.8}
        >
          <Text style={styles.emailVerifPrimaryBtnText}>Open mail</Text>
          <ChevronRight color={Colors.paper} size={20} />
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.emailVerifSecondaryBtn}
          accessibilityRole="button"
          onPress={async () => {
            setEmailVerifyLoading(true);
            setEmailVerifStatus(null);
            try {
              // fetchFromBackend keeps the cached profile when it can't
              // reach the server, so a new sync time is the only proof the
              // answer is real.
              const before = useUserProfileStore.getState().lastSyncedAt;
              await fetchFromBackend();
              if (useUserProfileStore.getState().lastSyncedAt === before) {
                throw new Error("Profile not refreshed");
              }
              const isNowVerified =
                useUserProfileStore.getState().workEmailVerified;
              trackWorkEmailVerifyChecked({ verified: isNowVerified });
              if (isNowVerified) {
                // A real unlock (sponsor swiping opens up) deserves a
                // beat, not a silent close — brief verified state, then
                // the gate lifts.
                setShowVerifiedBeat(true);
                setTimeout(resetAndClose, 1400);
              } else {
                setEmailVerifStatus({
                  text: "Still pending. Click the link in your inbox to finish.",
                  tone: "info",
                });
              }
            } catch {
              setEmailVerifStatus({
                text: "Couldn't check. Look at your connection and try again.",
                tone: "error",
              });
            } finally {
              setEmailVerifyLoading(false);
            }
          }}
          disabled={emailVerifyLoading}
          activeOpacity={0.8}
        >
          {emailVerifyLoading ? (
            <ActivityIndicator size="small" color={Colors.ink} />
          ) : (
            <Text style={styles.emailVerifSecondaryBtnText}>
              I&apos;ve verified it
            </Text>
          )}
        </TouchableOpacity>
          </>
        )}

        {emailVerifStatus ? (
          <Text
            style={[
              styles.emailVerifStatusText,
              emailVerifStatus.tone === "error"
                ? styles.emailVerifStatusError
                : emailVerifStatus.tone === "success"
                  ? styles.emailVerifStatusSuccess
                  : styles.emailVerifStatusInfo,
            ]}
          >
            {emailVerifStatus.text}
          </Text>
        ) : null}

        {/* Resend (PR #42) — re-trigger the verification email if the user
          never received it. Prefers the in-modal pendingWorkEmail (the
          corrected address from the "Update it" flow) over whatever's on
          file. Backend rate-limits to 5/hour per user. */}
        {!editing && (
        <TouchableOpacity
          style={styles.emailVerifTesterBtn}
          accessibilityRole="button"
          disabled={resending}
          onPress={async () => {
            // Only async action in this file with no in-flight guard before
            // this fix — a fast double-tap fired two concurrent resend
            // requests. Backend rate-limits (5/hr) so it failed safe, but
            // with no UI feedback either; guard it like every sibling
            // action in this file.
            if (resending) return;
            setEmailVerifStatus(null);
            setResending(true);
            try {
              await authApi.sendWorkEmailVerification(displayedEmail);
              trackWorkEmailResendRequested();
              setEmailVerifStatus({
                text: "Sent! Check your inbox and spam folder.",
                tone: "success",
              });
            } catch (err) {
              setEmailVerifStatus({
                text: isRateLimited(err)
                  ? "Too many resends. Please wait a bit and try again."
                  : "Couldn't resend. Please try again.",
                tone: "error",
              });
            } finally {
              setResending(false);
            }
          }}
          activeOpacity={0.8}
        >
          {resending ? (
            <ActivityIndicator size="small" color={Colors.ink} />
          ) : (
            <Text style={styles.emailVerifTesterBtnText}>Resend email</Text>
          )}
        </TouchableOpacity>
        )}

        {/* Dev-only bypass for internal testing — never shown in a
            production build. This gate exists to keep unverified
            sponsors off the real applicant deck; a public bypass button
            defeated that entirely. __DEV__ is stripped from release
            bundles. */}
        {__DEV__ && (
          <TouchableOpacity
            style={styles.emailVerifTesterBtn}
            onPress={() => {
              trackTesterModeEnabled({ source: "email_verification_modal" });
              onTesterBypass();
            }}
            activeOpacity={0.8}
          >
            <Text style={styles.emailVerifTesterBtnText}>
              I am a tester (dev only)
            </Text>
          </TouchableOpacity>
        )}
          </>
        )}
      </DismissibleSheet>
    </SheetOverlay>
  );
}

const styles = StyleSheet.create({
  emailVerifOverlay: { flex: 1, justifyContent: "flex-end" },
  emailVerifModal: {
    backgroundColor: Colors.paper,
    borderTopLeftRadius: Radii.xl,
    borderTopRightRadius: Radii.xl,
    // Gripper hugs the sheet edge (PM: it floated too far down) —
    // 12 matches the sheets that already looked right.
    paddingTop: 12,
    paddingHorizontal: 28,
    paddingBottom: 44,
  },
  emailVerifEyebrow: {
    fontFamily: Fonts.sansBold,
    fontSize: 12,
    letterSpacing: 2,
    color: Colors.muted,
    marginBottom: 12,
  },
  emailVerifTitleEm: {
    fontFamily: Fonts.serifItalic,
    color: Colors.muted,
  },
  verifiedBeat: {
    alignItems: "center",
    paddingVertical: 24,
    gap: 4,
  },
  verifiedBeatSub: {
    fontFamily: Fonts.sans,
    fontSize: 14,
    color: Colors.body,
    textAlign: "center",
  },
  emailVerifTitle: {
    ...Type.heading,
    color: Colors.ink,
    textAlign: "center",
    marginBottom: 12,
  },
  emailVerifSubtitle: {
    fontFamily: Fonts.sans,
    fontSize: 15,
    color: Colors.body,
    textAlign: "center",
    lineHeight: 22,
    marginBottom: 24,
  },
  emailVerifAddress: {
    fontFamily: Fonts.sansBold,
    color: Colors.ink,
  },
  emailVerifSpamHint: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    paddingHorizontal: 12,
    marginTop: 14,
    marginBottom: 18,
  },
  emailVerifSpamHintText: {
    flex: 1,
    fontSize: 12.5,
    color: Colors.muted,
    fontFamily: Fonts.sansMedium,
    lineHeight: 17,
  },
  emailVerifInfoBox: {
    backgroundColor: Colors.offWhite,
    borderRadius: 16,
    padding: 20,
    marginBottom: 28,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  emailVerifInfoText: {
    fontFamily: Fonts.sans,
    fontSize: 14,
    color: Colors.body,
    lineHeight: 20,
    textAlign: "center",
  },
  emailVerifPrimaryBtn: {
    backgroundColor: Colors.ink,
    height: 54,
    borderRadius: 27,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    marginBottom: 12,
  },
  emailVerifPrimaryBtnText: {
    color: Colors.paper,
    fontSize: 16,
    fontFamily: Fonts.sansSemiBold,
  },
  emailVerifSecondaryBtn: {
    height: 48,
    alignItems: "center",
    justifyContent: "center",
  },
  emailVerifSecondaryBtnText: {
    color: Colors.ink,
    fontSize: 16,
    fontFamily: Fonts.sansSemiBold,
  },
  emailVerifStatusText: {
    fontFamily: Fonts.sans,
    fontSize: 13,
    textAlign: "center",
    marginTop: 4,
    marginBottom: 4,
  },
  emailVerifStatusError: { color: Colors.danger },
  emailVerifStatusSuccess: { color: Colors.ink, fontFamily: Fonts.sansSemiBold },
  emailVerifStatusInfo: { color: Colors.body },
  emailVerifTesterBtn: {
    height: 44,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 8,
  },
  emailVerifTesterBtnText: {
    color: Colors.muted,
    fontSize: 13,
    fontFamily: Fonts.sansSemiBold,
    textTransform: "uppercase",
    letterSpacing: 0.5,
  },
  // Inline "Wrong email? Update it" affordance + edit form for fixing typos
  // in the modal without leaving the verification flow. Muted gray to match
  // the modal's neutral palette (no bright accent — the existing primary CTA
  // already owns the visual emphasis).
  emailVerifEditLink: {
    color: Colors.body,
    fontSize: 13,
    fontFamily: Fonts.sansSemiBold,
    textAlign: "center",
    marginTop: 6,
    marginBottom: 6,
    textDecorationLine: "underline",
  },
  emailVerifEditBlock: {
    width: "100%",
    marginVertical: 8,
  },
  emailVerifEditInput: {
    width: "100%",
    fontSize: 15,
    fontFamily: Fonts.sansMedium,
    color: Colors.ink,
    paddingVertical: 12,
    paddingHorizontal: 14,
    backgroundColor: Colors.offWhite,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  emailVerifEditActions: {
    flexDirection: "row",
    gap: 10,
    marginTop: 10,
  },
  emailVerifEditCancel: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.border,
    alignItems: "center",
    justifyContent: "center",
  },
  emailVerifEditCancelText: {
    color: Colors.body,
    fontSize: 14,
    fontFamily: Fonts.sansSemiBold,
  },
  emailVerifEditSave: {
    flex: 1,
    paddingVertical: 12,
    borderRadius: 12,
    backgroundColor: Colors.ink,
    alignItems: "center",
    justifyContent: "center",
  },
  emailVerifEditSaveText: {
    color: Colors.paper,
    fontSize: 14,
    fontFamily: Fonts.sansBold,
  },
});
