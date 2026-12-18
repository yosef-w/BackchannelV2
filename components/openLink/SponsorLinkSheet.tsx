// SponsorLinkSheet — someone's personal referral link, opened in the app
// (canvas "InApp" boards 1–3 + "Edges"). A sheet over whatever tab the
// person was on, with four steps inside ONE Modal (iOS presents one modal
// at a time, so stacking sheets for each step would race):
//
//   sponsor  who they are, verified where, their intro, the roles they'll
//            refer for (each says if you've already asked)
//   role     the usual job card, with "<First> can refer you · Via their
//            link" in the way-in strip, and the ask
//   note     an optional note (500), keyboard-safe; doesn't use a daily like
//   sent     the confirmation, and a way into Referrals
//
// Every "no" keeps the sheet up with a next step: paused or full, already
// asked, the role closed, the link gone, offline, or this viewer can't ask
// from here (own company / sponsor side / their own link).

import { BlurView } from "expo-blur";
import * as Haptics from "expo-haptics";
import React, { useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  Share,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from "react-native";
import Animated, { FadeIn } from "react-native-reanimated";
import { JobBriefCard } from "@/components/home/applicant/JobBriefCard";
import { CharCounter } from "@/components/ui/CharCounter";
import { DismissibleSheet, SheetScrollView } from "@/components/ui/DismissibleSheet";
import { AlertCircle, CheckCircle2, ChevronLeft, X } from "@/components/ui/icons";
import { Colors, Fonts, Radii } from "@/constants/theme";
import { trackLinkOpened } from "@/lib/analytics/mixpanel";
import { forgetStoredPendingLink, type PendingSponsorLink } from "@/lib/pendingSponsorLink";
import { FontScale, hitSlopTo44, sheetMaxHeight } from "@/lib/responsive";
import { withSource, type PublicLinkRole, type PublicSponsorLink } from "@/lib/sponsorLinks";
import {
  blockedCopy,
  firstNameOf,
  NOTE_MAX,
  openedState,
  roleAskState,
  roleFacts,
  roleStatusLabel,
  screenState,
  type ViewerGate,
} from "@/lib/sponsorLinkFlow";
import {
  Body,
  Headline,
  IntroQuote,
  LinkSkeleton,
  Notice,
  PausedBanner,
  PrimaryButton,
  QuietButton,
  RolesList,
  SponsorHeader,
} from "./LinkParts";
import { usePublicLink } from "./usePublicLink";
import { useToastStore } from "@/stores/useToastStore";

type Step = "sponsor" | "role" | "note" | "sent";

export interface SponsorLinkSheetProps {
  visible: boolean;
  link: PendingSponsorLink;
  /** Active side, for the query key (the server answers per side). */
  side: string | null;
  gate: ViewerGate;
  /** Done with this link — closed, or finished. */
  onClose: () => void;
  onSwitchSide: () => void;
  onAddSide: () => void;
  onOpenReferrals: () => void;
}

/** Opens already counted (a side switch re-mounts the sheet for the same open). */
const countedOpens = new Set<string>();

const announce = (msg: string) => {
  if (msg) AccessibilityInfo.announceForAccessibility(msg);
};

export function SponsorLinkSheet({
  visible,
  link: pending,
  side,
  gate,
  onClose,
  onSwitchSide,
  onAddSide,
  onOpenReferrals,
}: SponsorLinkSheetProps) {
  const { height: windowHeight } = useWindowDimensions();
  const maxHeight = sheetMaxHeight(windowHeight, 0.92);
  // Fetched as soon as the host mounts, so the sheet usually opens with
  // the answer already in hand (the host holds it back a beat anyway).
  const q = usePublicLink(pending.handle, side);
  const showToast = useToastStore((s) => s.showToast);
  // The sheet can be closed while an ask is in flight (a swipe down, the
  // backdrop, X): the request still finishes and updates the cache, and the
  // answer is told as a toast instead of on a sheet that's gone.
  const mounted = useRef(true);
  useEffect(
    () => () => {
      mounted.current = false;
    },
    [],
  );
  const screen = screenState({
    loading: q.isLoading,
    error: q.error,
    data: q.data,
    roleSlug: pending.roleSlug,
  });

  // Where the person has navigated to; null until they first move, so the
  // sheet opens on whatever the answer says (the named role, or the list).
  const [nav, setNav] = useState<{ step: Step; jobId: string | null } | null>(null);
  const [note, setNote] = useState("");
  const [askError, setAskError] = useState<string | null>(null);
  const [matched, setMatched] = useState(false);

  const landing =
    screen.kind === "role" && gate === "applicant"
      ? { step: "role" as Step, jobId: screen.role.job_id }
      : { step: "sponsor" as Step, jobId: null };
  const current = nav ?? landing;
  const jobId = current.jobId;
  const data = q.data?.link ?? null;
  const role: PublicLinkRole | null =
    data && jobId ? data.roles.find((r) => r.job_id === jobId) ?? null : null;
  // A role that vanished under us (closed, or taken off the link) falls
  // back to the list; "sent" stays put — it's about what already happened.
  const step: Step =
    (current.step === "role" || current.step === "note") && !role
      ? "sponsor"
      : current.step;
  const setStep = (next: Step, nextJobId: string | null = jobId) =>
    setNav({ step: next, jobId: nextJobId });

  // Count the open once, with the state it landed in.
  useEffect(() => {
    if (screen.kind === "loading") return;
    const openId = `${pending.handle}/${pending.savedAt}`;
    if (countedOpens.has(openId)) return;
    countedOpens.add(openId);
    trackLinkOpened({
      state: openedState(screen),
      ref: pending.ref,
      hasRole: !!pending.roleSlug,
      redirected: q.data?.redirected,
    });
  }, [screen, pending.handle, pending.savedAt, pending.ref, pending.roleSlug, q.data?.redirected]);

  const first = data ? firstNameOf(data) : "";

  const openRole = (r: PublicLinkRole) => {
    setAskError(null);
    setStep("role", r.job_id);
  };

  const back = () => {
    setAskError(null);
    if (step === "note") setStep("role");
    else if (step === "role") setStep("sponsor", null);
  };

  // Always closes, even mid-send. Refusing here used to strand an
  // invisible modal: the swipe-down had already slid the sheet away, so
  // only the blurred backdrop stayed up.
  const close = () => onClose();

  const send = async () => {
    if (!role || q.sending) return;
    setAskError(null);
    const name = first;
    const res = await q.ask(role.job_id, note, pending.ref);
    if (res.ok) {
      // Sent: a relaunch mustn't open this link again (memory keeps it
      // until the sheet closes).
      forgetStoredPendingLink(pending).catch(() => {});
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      if (!mounted.current) {
        showToast(
          res.matched ? `You and ${name} are connected.` : `Sent to ${name}.`,
          "success",
        );
        return;
      }
      setMatched(res.matched);
      setStep("sent");
      announce(`Sent to ${first}.`);
      return;
    }
    if (!res.failure.message) return; // a second tap while one was in flight
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
    if (!mounted.current) {
      showToast(res.failure.message, "error");
      return;
    }
    setAskError(res.failure.message);
    announce(res.failure.message);
    // Nothing more to do on the note step unless it's worth retrying.
    if (res.failure.effect.type !== "retry") setStep("role");
  };

  const share = async (l: PublicSponsorLink) => {
    const url = withSource(l.url, "share");
    try {
      await Share.share({
        message: l.sponsor.company
          ? `Ask me for a referral at ${l.sponsor.company}: ${url}`
          : `Ask me for a referral: ${url}`,
      });
    } catch {
      // Dismissed or unavailable — nothing to undo.
    }
  };

  // ── Bodies ─────────────────────────────────────────────────────────────

  let body: React.ReactNode = null;
  let footer: React.ReactNode = null;
  const showBack = step === "role" || step === "note";

  if (screen.kind === "loading") {
    body = <LinkSkeleton />;
  } else if (screen.kind === "error") {
    body = (
      <View style={styles.centerBlock}>
        <AlertCircle size={28} color={Colors.muted} />
        <Headline lead="Couldn't load" trail="this link." center />
        <Body center>
          {screen.failure === "session" && screen.message
            ? screen.message
            : screen.failure === "offline"
            ? "You look offline. Check your connection and try again."
            : "Something went wrong on our side. Try again in a moment."}
        </Body>
      </View>
    );
    footer = (
      <>
        <PrimaryButton label="Try again" busy={q.isFetching} onPress={() => q.refetch()} />
        <QuietButton label="Close" onPress={close} />
      </>
    );
  } else if (screen.kind === "not_found") {
    body = (
      <View style={styles.centerBlock}>
        <Headline lead="This link" trail="isn't active." center />
        <Body center>
          {"It may have been turned off or changed. You can still find people who'll refer you in your feed."}
        </Body>
      </View>
    );
    footer = <PrimaryButton label="Back to BackChannel" onPress={close} />;
  } else if (screen.kind === "self") {
    const l = screen.link;
    body = (
      <>
        <Headline lead="This is" trail="your link." />
        <Body>
          {"It's what people see when they open it. Share it anywhere: a text, your email signature, LinkedIn."}
        </Body>
        <View style={styles.preview}>
          <SponsorHeader link={l} />
          <IntroQuote link={l} />
          <PausedBanner link={l} />
          <RolesList
            link={l}
            title="You can refer for"
            states={() => "can_ask"}
            emptyText="No roles on your link yet. Add one in My Roles, or turn one on in your link settings."
          />
        </View>
      </>
    );
    footer = (
      <>
        <PrimaryButton label="Share your link" onPress={() => share(l)} />
        <QuietButton label="Close" onPress={close} />
      </>
    );
  } else if (gate !== "applicant") {
    // Signed in on the sponsor side (or sponsor-only): show who it is, say
    // why they can't ask from here, and offer the one way forward.
    const l = screen.link;
    const f = firstNameOf(l);
    body = (
      <>
        <SponsorHeader link={l} />
        <IntroQuote link={l} />
        <RolesList
          link={l}
          title={`${f} can refer for`}
          states={(r) => roleAskState(l, r)}
        />
        <Notice>
          {gate === "switch_side"
            ? `You're on your sponsor side. Switch to your job search to ask ${f} for a referral.`
            : gate === "add_side"
              ? `Links like this are for job seekers. Add a job search to your account to ask ${f}. It's free, and it stays separate from your sponsor side.`
              : "Links like this are for job seekers. You're signed in as a sponsor."}
        </Notice>
      </>
    );
    footer =
      gate === "switch_side" ? (
        <>
          <PrimaryButton label="Switch to job search" onPress={onSwitchSide} />
          <QuietButton label="Not now" onPress={close} />
        </>
      ) : gate === "add_side" ? (
        <>
          <PrimaryButton label="Add a job search" onPress={onAddSide} />
          <QuietButton label="Not now" onPress={close} />
        </>
      ) : (
        <PrimaryButton label="Close" onPress={close} />
      );
  } else if (step === "sent" && data) {
    body = (
      <Animated.View entering={FadeIn.duration(220)} style={styles.centerBlock}>
        <CheckCircle2 size={36} color={Colors.go} strokeWidth={2} />
        {matched ? (
          <>
            <Headline lead={`You and ${first}`} trail="are connected." center />
            <Body center>Say hello in Referrals. Your conversation is waiting.</Body>
          </>
        ) : (
          <>
            <Headline lead="Sent to" trail={`${first}.`} center />
            <Body center>
              {`${first} will see your card${note.trim() ? " and your note" : ""}. If they connect, you'll match and can talk it through in Referrals.`}
            </Body>
          </>
        )}
      </Animated.View>
    );
    footer = (
      <>
        <PrimaryButton
          label={matched ? "Open Referrals" : "See it in Referrals"}
          onPress={onOpenReferrals}
        />
        <QuietButton label="Done" onPress={close} />
      </>
    );
  } else if (step === "note" && data && role) {
    body = (
      <>
        <Headline lead="Add a note" trail={`for ${first}.`} />
        <Text style={styles.optional}>Optional</Text>
        <TextInput
          style={styles.input}
          value={note}
          onChangeText={(t) => {
            setNote(t);
            if (askError) setAskError(null);
          }}
          placeholder={`What would you bring to ${role.title}?`}
          placeholderTextColor={Colors.muted}
          multiline
          maxLength={NOTE_MAX}
          autoFocus
          editable={!q.sending}
          accessibilityLabel={`Note for ${first}, optional`}
          accessibilityHint={`Up to ${NOTE_MAX} characters`}
        />
        <CharCounter count={note.length} max={NOTE_MAX} />
        <Text style={styles.helper}>Your card and resume go with it.</Text>
        {askError ? <Notice tone="error">{askError}</Notice> : null}
      </>
    );
    footer = (
      <>
        <PrimaryButton label="Send request" busy={q.sending} onPress={send} />
        <Text style={styles.caption}>{"Doesn't use one of your daily likes"}</Text>
      </>
    );
  } else if (step === "role" && data && role) {
    const ask = roleAskState(data, role);
    body = (
      <View>
        <JobBriefCard
          facts={roleFacts(data, role)}
          statusLabel={roleStatusLabel(ask)}
          stageHeight={Math.round(windowHeight * 0.56)}
        />
      </View>
    );
    footer = (
      <>
        {askError ? <Notice tone="error">{askError}</Notice> : null}
        {ask === "can_ask" ? (
          <PrimaryButton
            label={`Ask ${first} to refer you`}
            onPress={() => {
              setAskError(null);
              setStep("note");
            }}
            style={askError ? styles.afterNotice : null}
          />
        ) : ask === "requested" ? (
          <>
            <Text style={styles.status}>{`You asked ${first} · Waiting to hear back`}</Text>
            <PrimaryButton label="See it in Referrals" onPress={onOpenReferrals} />
          </>
        ) : ask === "matched" ? (
          <>
            <Text style={styles.status}>{`You and ${first} are connected`}</Text>
            <PrimaryButton label="Open Referrals" onPress={onOpenReferrals} />
          </>
        ) : ask === "blocked" ? (
          <Notice>
            {blockedCopy(
              data.viewer.reason === "own_employer" ? "own_employer" : "no_applicant_side",
              data,
            )}
          </Notice>
        ) : (
          <Notice>Not taking requests right now · Check back soon</Notice>
        )}
      </>
    );
  } else if (screen.kind === "sponsor" || screen.kind === "role") {
    const l = screen.link;
    const f = firstNameOf(l);
    const blocked = screen.kind === "sponsor" ? screen.blocked : null;
    const closedRole = screen.kind === "sponsor" && screen.closedRole;
    body = (
      <>
        <SponsorHeader link={l} />
        <IntroQuote link={l} />
        {closedRole ? (
          <Notice>
            {l.roles.length > 0
              ? `That role is closed. ${f} still refers for ${l.roles.length === 1 ? "one other role" : "these roles"}:`
              : `That role is closed, and ${f} has no other open roles right now.`}
          </Notice>
        ) : null}
        {blocked ? <Notice>{blockedCopy(blocked, l)}</Notice> : <PausedBanner link={l} />}
        {askError ? <Notice tone="error">{askError}</Notice> : null}
        {!(closedRole && l.roles.length === 0) ? (
          <RolesList
            link={l}
            title={`${f} can refer you for`}
            states={(r) => roleAskState(l, r)}
            onOpen={openRole}
          />
        ) : null}
      </>
    );
  }

  return (
    <Modal
      visible={visible}
      transparent
      animationType="none"
      statusBarTranslucent
      onRequestClose={step === "role" || step === "note" ? back : close}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        style={styles.overlay}
      >
        <TouchableOpacity
          style={StyleSheet.absoluteFill}
          activeOpacity={1}
          onPress={close}
          accessible={false}
        >
          <BlurView intensity={50} style={StyleSheet.absoluteFill} tint="dark" />
        </TouchableOpacity>

        <DismissibleSheet
          scrollDismiss
          onDismiss={close}
          style={[styles.sheet, step === "role" ? { maxHeight, height: maxHeight } : { maxHeight }]}
        >
          <View style={styles.topBar}>
            {showBack ? (
              <Pressable
                onPress={back}
                hitSlop={hitSlopTo44(32, 32)}
                style={styles.iconBtn}
                accessibilityRole="button"
                accessibilityLabel="Back"
                disabled={q.sending}
              >
                <ChevronLeft size={22} color={Colors.ink} />
              </Pressable>
            ) : (
              <View style={styles.iconBtn} />
            )}
            <Text style={styles.topTitle} maxFontSizeMultiplier={FontScale.control} numberOfLines={1}>
              {step === "role" && data ? `Via ${first}'s link` : ""}
            </Text>
            <Pressable
              onPress={close}
              hitSlop={hitSlopTo44(32, 32)}
              style={styles.iconBtn}
              accessibilityRole="button"
              accessibilityLabel="Close"
            >
              <X size={20} color={Colors.ink} />
            </Pressable>
          </View>

          <SheetScrollView
            key={`${step}:${jobId ?? ""}`}
            style={styles.scroll}
            contentContainerStyle={step === "role" ? styles.scrollRole : styles.scrollContent}
            keyboardShouldPersistTaps="handled"
          >
            {body}
          </SheetScrollView>

          {footer ? <View style={styles.footer}>{footer}</View> : null}
        </DismissibleSheet>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: "flex-end" },
  sheet: {
    backgroundColor: Colors.paper,
    borderTopLeftRadius: Radii.xl,
    borderTopRightRadius: Radii.xl,
    paddingTop: 10,
    paddingBottom: Platform.OS === "ios" ? 34 : 20,
  },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 12,
    minHeight: 44,
  },
  iconBtn: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  topTitle: {
    flex: 1,
    textAlign: "center",
    fontFamily: Fonts.sansMedium,
    fontSize: 13,
    color: Colors.muted,
  },
  scroll: { flexGrow: 0, flexShrink: 1 },
  scrollContent: { paddingHorizontal: 24, paddingTop: 8, paddingBottom: 12 },
  // The job card brings its own 16pt gutters.
  scrollRole: { paddingBottom: 4 },
  footer: { paddingHorizontal: 24, paddingTop: 12, gap: 4 },
  afterNotice: { marginTop: 12 },
  centerBlock: { alignItems: "center", gap: 6, paddingVertical: 12 },
  preview: {
    marginTop: 22,
    padding: 18,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.offWhite,
  },
  optional: {
    fontFamily: Fonts.sansMedium,
    fontSize: 13,
    color: Colors.muted,
    marginTop: 6,
  },
  input: {
    marginTop: 16,
    minHeight: 132,
    maxHeight: 220,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.offWhite,
    paddingHorizontal: 16,
    paddingTop: 14,
    paddingBottom: 14,
    fontFamily: Fonts.sans,
    fontSize: 16,
    lineHeight: 22,
    color: Colors.ink,
    textAlignVertical: "top",
  },
  helper: {
    fontFamily: Fonts.sans,
    fontSize: 14,
    lineHeight: 20,
    color: Colors.body,
    marginTop: 4,
  },
  caption: {
    fontFamily: Fonts.sans,
    fontSize: 13,
    lineHeight: 18,
    color: Colors.muted,
    textAlign: "center",
    marginTop: 8,
  },
  status: {
    fontFamily: Fonts.sansMedium,
    fontSize: 14,
    lineHeight: 20,
    color: Colors.body,
    textAlign: "center",
    marginBottom: 10,
  },
});
