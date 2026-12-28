// ReferralSigningScreen — "The Signing": the referral flow as a full-screen
// ceremony, not a form in a drawer. Four acts: the candidate (editorial,
// photo-forward), the vouch (one statement per screen, stamped with a tap),
// the signature (the app's single dark screen — hold-to-sign, Apple-Pay
// energy), and the receipt (gratitude + the copyable ATS packet). First
// timers get three intro frames (AsyncStorage-flagged, replayable via ⓘ).
//
// The engine is unchanged from the old sheet: same submitReferral payload,
// same four confidence checks, same analytics and onSubmitted contract.

import { REFERRALS_TAB_ENABLED } from "@/constants/config";
import {
  Briefcase,
  Check,
  ChevronLeft,
  ClipboardCheck,
  Handshake,
  Info,
  MessageCircle,
  ShieldCheck,
  Star,
  X,
} from "@/components/ui/icons";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Haptics from "expo-haptics";
import { useRouter } from "expo-router";
import React, { useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  ActivityIndicator,
  Alert,
  Image,
  Modal,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import Animated, {
  cancelAnimation,
  Easing,
  FadeIn,
  FadeInDown,
  runOnJS,
  SlideInRight,
  useAnimatedProps,
  useAnimatedReaction,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import Svg, { Circle } from "react-native-svg";
import {
  getPublicProfile,
  getReferralDetail,
  listReferrals,
  submitReferral,
  type PublicProfileResponse,
} from "@/lib/api";
import { trackReferralSubmitted } from "@/lib/analytics/mixpanel";
import { ApiError, isRateLimited } from "@/lib/apiError";
import { openExternalUrl } from "@/lib/openExternalUrl";
import { useToastStore } from "@/stores/useToastStore";
import { useUserProfileStore } from "@/stores/useUserProfileStore";
import {
  PacketCard,
  PillButton,
  QuietAction,
  SectionCard,
  SkeletonCard,
  type PacketField,
} from "../matches/JobSheetKit";
import { CompanyLogo } from "../ui/CompanyLogo";
import { DoorMark } from "@/components/brand/DoorMark";
import { SignedDoor } from "@/components/brand/DoorThreshold";
import type { Conversation } from "../MessagesView";
import {
  candidateLocation,
  referralCandidate,
} from "./referralCandidate";
import { experienceYearsText } from "../matches/personFacts";
import { hitSlopTo44 } from "@/lib/responsive";
import { Colors, Fonts, Type } from "@/constants/theme";

const AnimatedCircle = Animated.createAnimatedComponent(Circle);

/** Shown once (AsyncStorage-flagged), replayable via the header's ⓘ. */
const INTRO_SEEN_KEY = "@bc/referralIntroSeen";

const INTRO_FRAMES = [
  {
    icon: Handshake,
    title: "You're the bridge",
    body: (first: string) =>
      `A referral here isn't a button click. It's your name opening a door for ${first}. Thank you for doing that.`,
  },
  {
    icon: Star,
    title: "Two minutes, honestly",
    body: (first: string) =>
      `You'll review ${first}'s full profile, stand behind a few statements, and sign. That's the whole thing.`,
  },
  {
    icon: ClipboardCheck,
    title: "We prep the paperwork",
    body: (first: string) =>
      REFERRALS_TAB_ENABLED
        ? `You'll get a ready-to-copy packet of ${first}'s details for your company's referral portal, saved in your conversation with ${first} whenever you need it.`
        : `You'll get a ready-to-copy packet of ${first}'s details for your company's referral portal, saved in Matches → Referrals whenever you need it.`,
  },
] as const;

/** The four attestations, staged one per screen. Keys map 1:1 onto the
 * confidence_checks payload — semantics identical to the old checklist. */
const STATEMENTS = [
  {
    key: "has_messaged" as const,
    icon: MessageCircle,
    text: (first: string) =>
      `I've messaged and spoken with ${first} directly.`,
  },
  {
    key: "feels_confident" as const,
    icon: Star,
    text: (first: string) => `I'm confident ${first} would succeed in this role.`,
  },
  {
    key: "knows_background" as const,
    icon: Briefcase,
    text: (first: string) => `I know ${first}'s background and experience.`,
  },
  {
    key: "comfortable_attaching" as const,
    icon: ShieldCheck,
    text: () => `I'm comfortable putting my name on this referral.`,
  },
];

/** How long the sign button must be held, and the ring geometry. */
const HOLD_MS = 1200;
const RING_R = 46;
const RING_C = 2 * Math.PI * RING_R;
/** Aborted holds before the plain fallback button appears — delight must
 * never gate function. */
const FALLBACK_AFTER_ABORTS = 3;

type Act = "intro" | "candidate" | "vouch" | "sign" | "door" | "receipt";

interface ReferralSigningScreenProps {
  visible: boolean;
  conversation: Conversation;
  onClose: () => void;
  /** Fired right after a successful submission — parent adds the pair to
   * `referredSet` so the header "Referred" badge updates without a
   * re-fetch. */
  onSubmitted: (applicantUserId: string, jobId: string) => void;
}

// ── Hold-to-sign ──────────────────────────────────────────────────────────

function HoldToSign({
  onComplete,
  onAbort,
}: {
  onComplete: () => void;
  /** Fired when a hold is released before completing. */
  onAbort: () => void;
}) {
  const progress = useSharedValue(0);
  const completedRef = useRef(false);

  const finish = () => {
    if (completedRef.current) return;
    completedRef.current = true;
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(
      () => {},
    );
    onComplete();
  };
  const tick = () => {
    Haptics.selectionAsync().catch(() => {});
  };

  // Haptic ramp — a tick each quarter of the way in.
  useAnimatedReaction(
    () => progress.value,
    (curr, prev) => {
      if (prev === null) return;
      for (const t of [0.25, 0.5, 0.75]) {
        if (prev < t && curr >= t) runOnJS(tick)();
      }
    },
  );

  const ringProps = useAnimatedProps(() => ({
    strokeDashoffset: RING_C * (1 - progress.value),
  }));
  const pressScale = useAnimatedStyle(() => ({
    transform: [{ scale: 1 - progress.value * 0.06 }],
  }));

  return (
    <View style={holdStyles.wrap}>
      <TouchableOpacity
        activeOpacity={1}
        onPressIn={() => {
          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(
            () => {},
          );
          progress.value = withTiming(
            1,
            { duration: HOLD_MS, easing: Easing.linear },
            (finished) => {
              if (finished) runOnJS(finish)();
            },
          );
        }}
        onPressOut={() => {
          if (completedRef.current) return;
          if (progress.value < 1) {
            cancelAnimation(progress);
            progress.value = withTiming(0, { duration: 160 });
            onAbort();
          }
        }}
        accessibilityRole="button"
        accessibilityLabel="Hold to sign and submit the referral"
        // A VoiceOver/Switch Control "activate" (double-tap / switch select)
        // normally synthesizes a near-instant press-in + press-out, which
        // would abort the 1.2s hold every single time. Naming a custom
        // action "activate" overrides that default gesture — VoiceOver and
        // Switch Control invoke this handler directly instead of simulating
        // a touch, so it goes straight to the exact same completion path
        // (`finish`) a successful hold uses, with no duplicated logic.
        accessibilityActions={[
          { name: "activate", label: "Sign and submit the referral" },
        ]}
        onAccessibilityAction={(event) => {
          if (event.nativeEvent.actionName === "activate") finish();
        }}
      >
        <Animated.View style={[holdStyles.button, pressScale]}>
          <Svg
            width={RING_R * 2 + 12}
            height={RING_R * 2 + 12}
            style={StyleSheet.absoluteFill}
          >
            <Circle
              cx={RING_R + 6}
              cy={RING_R + 6}
              r={RING_R}
              stroke="rgba(255,255,255,0.18)"
              strokeWidth={4}
              fill="none"
            />
            <AnimatedCircle
              cx={RING_R + 6}
              cy={RING_R + 6}
              r={RING_R}
              stroke={Colors.paper}
              strokeWidth={4}
              strokeLinecap="round"
              fill="none"
              strokeDasharray={`${RING_C} ${RING_C}`}
              animatedProps={ringProps}
              // Start the sweep from 12 o'clock.
              transform={`rotate(-90 ${RING_R + 6} ${RING_R + 6})`}
            />
          </Svg>
          <View style={holdStyles.inner}>
            <Check size={30} color={Colors.ink} strokeWidth={3} />
          </View>
        </Animated.View>
      </TouchableOpacity>
      <Text style={holdStyles.label}>Hold to sign</Text>
    </View>
  );
}

const holdStyles = StyleSheet.create({
  wrap: { alignItems: "center" },
  button: {
    width: RING_R * 2 + 12,
    height: RING_R * 2 + 12,
    alignItems: "center",
    justifyContent: "center",
  },
  inner: {
    width: RING_R * 2 - 18,
    height: RING_R * 2 - 18,
    borderRadius: RING_R - 9,
    backgroundColor: Colors.paper,
    alignItems: "center",
    justifyContent: "center",
  },
  label: {
    marginTop: 14,
    fontSize: 13,
    fontFamily: Fonts.sansBold,
    color: "rgba(255,255,255,0.75)",
    letterSpacing: 0.3,
  },
});

// ── The screen ────────────────────────────────────────────────────────────

export function ReferralSigningScreen({
  visible,
  conversation,
  onClose,
  onSubmitted,
}: ReferralSigningScreenProps) {
  const router = useRouter();
  const showToast = useToastStore((s) => s.showToast);
  const sponsorFirstName = useUserProfileStore(
    (s) => s.data.personal.firstName,
  );

  const [act, setAct] = useState<Act>("candidate");
  const [introSeen, setIntroSeen] = useState<boolean | null>(null);
  const [introFrame, setIntroFrame] = useState(0);
  const introPagerRef = useRef<ScrollView>(null);
  // The pager's ACTUAL measured width — not the window's (same fix as
  // Onboarding.tsx's pager). iPad rotation, Split View and Stage Manager
  // can all resize this mid-session; a launch-time Dimensions.get snapshot
  // would silently desync the frame width, the index math below, and the
  // scrollTo targets from the pager's real size.
  const [pagerWidth, setPagerWidth] = useState(0);
  const [statementIndex, setStatementIndex] = useState(0);
  const [stamped, setStamped] = useState(false);
  const [checks, setChecks] = useState<Record<string, boolean>>({});
  const [signAborts, setSignAborts] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  // Synchronous re-entrancy guard for handleSubmit — see its own comment.
  // `submitting` state stays the source of truth for render (disabling
  // buttons, showing the spinner, gating navigation); this ref exists only
  // to close the same-tick double-invocation window state can't.
  const submittingRef = useRef(false);
  // A try got no reply, so it may have gone through. Outlives closing the
  // screen, unlike the rest of this state.
  const lostReplyRef = useRef(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [profile, setProfile] = useState<PublicProfileResponse | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  // §Q — the referral doesn't exist until submit succeeds, so this can
  // only be fetched AFTER submission (a background follow-up GET, not
  // part of the submit response). Best-effort: the receipt already shows
  // without it, and PacketCard hides the row while it's empty.
  const [applicantEmail, setApplicantEmail] = useState<string | null>(null);
  // §7 accessibility fix — a screen reader's "activate" gesture is now
  // wired directly to the same completion handler as a successful hold
  // (see HoldToSign's accessibilityActions above), so this is now a
  // belt-and-suspenders fallback: if VoiceOver/TalkBack is on, skip
  // straight to the plain "Sign & Submit" button instead of waiting for
  // FALLBACK_AFTER_ABORTS failed holds first.
  const [screenReaderEnabled, setScreenReaderEnabled] = useState(false);

  useEffect(() => {
    AsyncStorage.getItem(INTRO_SEEN_KEY)
      .then((v) => setIntroSeen(v === "1"))
      .catch(() => setIntroSeen(true));
  }, []);

  useEffect(() => {
    let alive = true;
    AccessibilityInfo.isScreenReaderEnabled()
      .then((enabled) => {
        if (alive) setScreenReaderEnabled(enabled);
      })
      .catch(() => {});
    const sub = AccessibilityInfo.addEventListener(
      "screenReaderChanged",
      (enabled) => setScreenReaderEnabled(enabled),
    );
    return () => {
      alive = false;
      sub.remove();
    };
  }, []);

  // Re-sync the intro pager's scroll offset whenever its measured width
  // changes (first layout, then any later rotation/Split View/Stage
  // Manager resize) so it never sits mid-frame after the container's width
  // shifts under it — same reasoning as Onboarding.tsx's pager.
  useEffect(() => {
    if (pagerWidth > 0 && act === "intro") {
      introPagerRef.current?.scrollTo({
        x: introFrame * pagerWidth,
        y: 0,
        animated: false,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pagerWidth]);

  // Fresh state each open; first-timers start on the intro frames.
  useEffect(() => {
    if (visible) {
      // A try that finished after the screen was closed left it on the end.
      setAct((prev) =>
        prev === "door" || prev === "receipt" ? "candidate" : prev,
      );
      if (introSeen === false) {
        setAct("intro");
        setIntroFrame(0);
        introPagerRef.current?.scrollTo({ x: 0, animated: false });
      }
      return;
    }
    setAct("candidate");
    setStatementIndex(0);
    setStamped(false);
    setChecks({});
    setSignAborts(0);
    setSubmitting(false);
    submittingRef.current = false;
    setSubmitError(null);
    setProfile(null);
    setApplicantEmail(null);
  }, [visible, introSeen]);

  // Full public profile for the candidate act + the packet.
  useEffect(() => {
    if (!visible) return;
    const applicantId = conversation.otherParticipant?.id;
    if (!applicantId) return;
    setProfileLoading(true);
    getPublicProfile(String(applicantId))
      .then(setProfile)
      .catch((err) =>
        console.warn("[ReferralSigning] Failed to fetch profile:", err),
      )
      .finally(() => setProfileLoading(false));
  }, [visible, conversation.otherParticipant?.id]);

  const markIntroSeen = () => {
    setIntroSeen(true);
    AsyncStorage.setItem(INTRO_SEEN_KEY, "1").catch(() => {});
    setAct("candidate");
  };

  // ── Candidate fields (profile fetch wins, conversation seeds) ──
  const photo = profile?.PHOTO_URL || conversation.profileImageUrl;
  const name = profile
    ? `${profile.FIRST_NAME || ""} ${profile.LAST_NAME || ""}`.trim()
    : conversation.otherParticipant?.name || conversation.name;
  const firstName = name ? name.split(" ")[0] : "this applicant";
  const { currentRole, experiences, education } = referralCandidate(
    profile?.applicant_profile,
  );
  const location = candidateLocation(profile);
  const industry = profile?.applicant_profile?.INDUSTRY || "";
  // The same figure as on their card, not the résumé's own number.
  const yearsText = experienceYearsText(profile);
  const jobTitle = conversation.jobContext?.jobTitle || "";
  const company = conversation.jobContext?.company || "";
  const bio = profile?.BIO;
  const rawSkills =
    profile?.applicant_profile?.SKILLS || conversation.skills || [];
  const skills: string[] = Array.isArray(rawSkills) ? rawSkills : [];
  const portfolioUrl = profile?.PORTFOLIO_URL;

  const packetFields: PacketField[] = [
    { label: "Name", value: name || "" },
    // §Q — fetched after submit succeeds (see handleSubmit); empty until
    // then, and PacketCard drops empty rows so nothing shows meanwhile.
    { label: "Email", value: applicantEmail || "" },
    { label: "Role", value: currentRole },
    { label: "Location", value: location },
    { label: "Industry", value: industry },
    { label: "Experience", value: yearsText },
    { label: "Portfolio", value: portfolioUrl || "" },
    {
      label: "Referred for",
      value: [jobTitle, company].filter(Boolean).join(" at "),
    },
  ];

  // Thin progress: how far through the ceremony (intro excluded).
  const progressFraction =
    act === "candidate"
      ? 0.15
      : act === "vouch"
        ? 0.25 + statementIndex * 0.15
        : act === "sign"
          ? 0.92
          : act === "receipt"
            ? 1
            : 0;

  const handleSubmit = async () => {
    // Re-entrancy guard: the fallback "Sign & Submit" button had no
    // disabled/loading state tied to this, so a double-tap (or the
    // SignatureCanvas's onComplete firing alongside a fallback tap) could
    // fire submitReferral twice concurrently — the second landing as a
    // confusing "referral already exists" error for an action the user
    // only took once. A ref, not just the `submitting` state check below:
    // the render that actually disables/unmounts the buttons only commits
    // on the NEXT tick, so two same-tick calls (a genuine double-tap, or
    // two different triggers firing together) would both still read
    // submitting===false from this render's closure. The ref is set
    // synchronously, before either call can race past this line.
    if (submittingRef.current) return;
    submittingRef.current = true;
    const applicantUserId = conversation.otherParticipant?.id;
    const jobId = conversation.jobContext?.jobId;
    if (!applicantUserId || !jobId) {
      submittingRef.current = false;
      setSubmitError("Missing applicant or job information. Please try again.");
      return;
    }
    const showSubmitted = () => {
      onSubmitted(applicantUserId, jobId);
      // The door opens before the receipt (SignedDoor hands off to it).
      setAct("door");
    };
    const trackSubmitted = () =>
      trackReferralSubmitted({
        conversationId: conversation.id,
        jobId,
        applicantUserId,
      });
    setSubmitting(true);
    setSubmitError(null);
    try {
      const result = await submitReferral({
        applicant_user_id: applicantUserId,
        job_id: jobId,
        confidence_checks: {
          has_messaged: !!checks.has_messaged,
          feels_confident: !!checks.feels_confident,
          knows_background: !!checks.knows_background,
          comfortable_attaching: !!checks.comfortable_attaching,
        },
      });
      lostReplyRef.current = false;
      trackSubmitted();
      showSubmitted();
      // §Q — the submit response doesn't carry APPLICANT_EMAIL; fetch the
      // referral we just created to populate the packet's Email row. Best-
      // effort and non-blocking: the receipt is already showing.
      if (result.referral_id) {
        getReferralDetail(result.referral_id)
          .then((detail) => setApplicantEmail(detail.APPLICANT_EMAIL || null))
          .catch(() => {});
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (/already exists/i.test(msg)) {
        // It's in: an earlier try whose reply never came back, or another
        // phone. Either way this referral is theirs, so finish the flow.
        if (lostReplyRef.current) trackSubmitted();
        lostReplyRef.current = false;
        showSubmitted();
        listReferrals({ limit: 200 })
          .then(({ referrals }) =>
            setApplicantEmail(
              referrals.find(
                (r) =>
                  r.STATUS === "REFERRED" &&
                  r.APPLICANT_USER_ID === applicantUserId &&
                  r.JOB_ID === jobId,
              )?.APPLICANT_EMAIL || null,
            ),
          )
          .catch(() => {});
        return;
      }
      const network = err instanceof Error && err.name === "NetworkError";
      if (network || (err instanceof ApiError && err.status >= 500)) {
        lostReplyRef.current = true;
      }
      if (
        (err instanceof ApiError && err.status === 403) ||
        msg.toLowerCase().includes("match")
      ) {
        setSubmitError("You must be matched with this applicant to refer them.");
      } else if (network || isRateLimited(err)) {
        setSubmitError(msg);
      } else {
        setSubmitError("Failed to submit referral. Please try again.");
      }
      // Whatever went wrong, don't make them re-earn the gesture.
      setSignAborts(FALLBACK_AFTER_ABORTS);
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  // Stamp the current statement: haptic, check animation, auto-advance.
  const stampStatement = () => {
    if (stamped) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    setStamped(true);
    setChecks((prev) => ({ ...prev, [STATEMENTS[statementIndex].key]: true }));
    setTimeout(() => {
      setStamped(false);
      if (statementIndex < STATEMENTS.length - 1) {
        setStatementIndex(statementIndex + 1);
      } else {
        setAct("sign");
      }
    }, 520);
  };

  const dark = act === "sign" || act === "door";
  const statement = STATEMENTS[statementIndex];
  const StatementIcon = statement.icon;

  // Android hardware back maps straight to onClose regardless of which act
  // is showing or what the header's own back button would do — previously
  // this let a back-button press dismiss the whole screen while
  // handleSubmit's request was still in flight. The submit isn't cancelled
  // by leaving, so it can still succeed in the background; reopening this
  // screen later (not knowing it already went through) then hits a
  // confusing "referral already exists" error on the second attempt. A
  // flat no-op closed that, but with no request timeout anywhere in
  // lib/api.ts, a connection that never resolves left `submitting` true
  // forever — there was then no way out of this full-screen modal short of
  // force-quitting. Confirming instead keeps the same protection (leaving
  // takes a deliberate second tap) without ever fully trapping the user.
  const handleRequestClose = () => {
    if (!submitting) {
      onClose();
      return;
    }
    Alert.alert(
      "Still submitting…",
      "This referral is still being sent. Leaving now won't cancel it, but if it doesn't finish you may need to try again later.",
      [
        { text: "Stay", style: "cancel" },
        { text: "Leave anyway", style: "destructive", onPress: onClose },
      ],
    );
  };

  return (
    <Modal
      visible={visible}
      animationType="slide"
      onRequestClose={handleRequestClose}
      supportedOrientations={["portrait", "landscape"]}
    >
      <View style={[styles.root, dark && styles.rootDark]}>
        <SafeAreaView style={styles.safe}>
          {/* ── Header: escape/back + thin progress + ⓘ ── */}
          {act !== "receipt" && act !== "door" && (
            <View style={styles.header}>
              <TouchableOpacity
                onPress={() => {
                  // Same reasoning as the Modal's onRequestClose above:
                  // stepping back to "vouch" mid-submit would leave the
                  // in-flight request's eventual setAct("receipt") landing
                  // on a screen the user thinks they'd backed out of.
                  if (submitting) return;
                  if (act === "vouch") {
                    if (statementIndex > 0)
                      setStatementIndex(statementIndex - 1);
                    else setAct("candidate");
                  } else if (act === "sign") {
                    setAct("vouch");
                  } else {
                    onClose();
                  }
                }}
                disabled={submitting}
                // Icon-only, ~20-22pt — pad up to the 44pt minimum.
                hitSlop={hitSlopTo44(22, 22)}
                accessibilityRole="button"
                accessibilityState={{ disabled: submitting }}
                accessibilityLabel={
                  act === "vouch" || act === "sign" ? "Back" : "Close"
                }
              >
                {act === "vouch" || act === "sign" ? (
                  <ChevronLeft size={22} color={dark ? Colors.paper : Colors.ink} />
                ) : (
                  <X size={20} color={dark ? Colors.paper : Colors.ink} />
                )}
              </TouchableOpacity>
              <View
                style={[styles.progressTrack, dark && styles.progressTrackDark]}
              >
                <View
                  style={[
                    styles.progressFill,
                    dark && styles.progressFillDark,
                    { width: `${progressFraction * 100}%` },
                  ]}
                />
              </View>
              {act !== "intro" && !dark ? (
                <TouchableOpacity
                  onPress={() => {
                    setIntroFrame(0);
                    introPagerRef.current?.scrollTo({ x: 0, animated: false });
                    setAct("intro");
                  }}
                  // Icon-only, 18pt — pad up to the 44pt minimum.
                  hitSlop={hitSlopTo44(18, 18)}
                  accessibilityRole="button"
                  accessibilityLabel="About referrals"
                >
                  <Info size={18} color={Colors.muted} strokeWidth={2.2} />
                </TouchableOpacity>
              ) : (
                <View style={{ width: 18 }} />
              )}
            </View>
          )}

          {/* ── INTRO: first-time frames ── */}
          {act === "intro" && (
            <Animated.View entering={FadeIn} style={styles.body}>
              <ScrollView
                ref={introPagerRef}
                horizontal
                pagingEnabled
                showsHorizontalScrollIndicator={false}
                onLayout={(e) => setPagerWidth(e.nativeEvent.layout.width)}
                onMomentumScrollEnd={(e) => {
                  if (!pagerWidth) return;
                  setIntroFrame(
                    Math.round(e.nativeEvent.contentOffset.x / pagerWidth),
                  );
                }}
                style={{ flex: 1 }}
              >
                {pagerWidth > 0 &&
                  INTRO_FRAMES.map((f) => {
                    const FrameIcon = f.icon;
                    return (
                      <View
                        key={f.title}
                        style={[styles.introFrame, { width: pagerWidth }]}
                      >
                        <View style={styles.introIconTile}>
                          <FrameIcon size={34} color={Colors.ink} strokeWidth={2} />
                        </View>
                        <Text style={styles.introTitle}>{f.title}</Text>
                        <Text style={styles.introBody}>
                          {f.body(firstName)}
                        </Text>
                      </View>
                    );
                  })}
              </ScrollView>
              <View style={styles.introDots}>
                {INTRO_FRAMES.map((_, i) => (
                  <View
                    key={i}
                    style={[
                      styles.introDot,
                      i === introFrame && styles.introDotOn,
                    ]}
                  />
                ))}
              </View>
              <View style={styles.footer}>
                <PillButton
                  label={
                    introFrame < INTRO_FRAMES.length - 1 ? "Next" : "Let's go"
                  }
                  onPress={() => {
                    if (introFrame < INTRO_FRAMES.length - 1) {
                      const next = introFrame + 1;
                      setIntroFrame(next);
                      introPagerRef.current?.scrollTo({
                        x: next * pagerWidth,
                        animated: true,
                      });
                    } else {
                      markIntroSeen();
                    }
                  }}
                />
                {introFrame < INTRO_FRAMES.length - 1 && (
                  <QuietAction label="Skip intro" onPress={markIntroSeen} />
                )}
              </View>
            </Animated.View>
          )}

          {/* ── ACT 1: The candidate ── */}
          {act === "candidate" && (
            <Animated.View entering={FadeIn} style={styles.body}>
              <ScrollView
                showsVerticalScrollIndicator={false}
                contentContainerStyle={styles.candidateScroll}
              >
                {photo ? (
                  <Image source={{ uri: photo }} style={styles.candidatePhoto} />
                ) : (
                  <View
                    style={[styles.candidatePhoto, styles.candidatePhotoFallback]}
                  >
                    <Text style={styles.candidatePhotoInitial}>
                      {(name || "?")[0].toUpperCase()}
                    </Text>
                  </View>
                )}
                <Text style={styles.candidateLead}>You know</Text>
                <Text style={styles.candidateName}>{name || "this applicant"}.</Text>
                <Text style={styles.candidateMeta}>
                  {[
                    currentRole,
                    location,
                    yearsText,
                    industry,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </Text>

                {!!jobTitle && (
                  <View style={styles.roleRow}>
                    <CompanyLogo
                      logoUrl={conversation.jobContext?.logoUrl}
                      name={company || jobTitle}
                      size={36}
                      borderRadius={11}
                      initialFontSize={15}
                    />
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text style={styles.roleLabel}>REFERRING FOR</Text>
                      <Text style={styles.roleTitle} numberOfLines={1}>
                        {jobTitle}
                        {company ? ` · ${company}` : ""}
                      </Text>
                    </View>
                  </View>
                )}

                {profileLoading && !profile && (
                  <>
                    <SkeletonCard title="Summary" />
                    <SkeletonCard title="Experience" />
                  </>
                )}
                {!!bio && (
                  <SectionCard title="Summary">
                    <Text style={styles.sectionBody}>{bio}</Text>
                  </SectionCard>
                )}
                {(experiences.length > 0 || !!yearsText) && (
                  <SectionCard title="Experience">
                    {!!yearsText && (
                      <Text style={styles.entryMeta}>
                        {yearsText} in industry
                      </Text>
                    )}
                    {experiences.map((exp, idx) => (
                      <View
                        key={idx}
                        style={[styles.entryRow, idx > 0 && styles.entryDivider]}
                      >
                        <Text style={styles.entryTitle}>{exp.title}</Text>
                        {!!exp.meta && (
                          <Text style={styles.entryMeta}>{exp.meta}</Text>
                        )}
                      </View>
                    ))}
                  </SectionCard>
                )}
                {education.length > 0 && (
                  <SectionCard title="Education">
                    {education.map((edu, idx) => (
                      <View
                        key={idx}
                        style={[styles.entryRow, idx > 0 && styles.entryDivider]}
                      >
                        <Text style={styles.entryTitle}>{edu.title}</Text>
                        {!!edu.meta && (
                          <Text style={styles.entryMeta}>{edu.meta}</Text>
                        )}
                      </View>
                    ))}
                  </SectionCard>
                )}
                {skills.length > 0 && (
                  <SectionCard title="Key Skills">
                    <View style={styles.skillsRow}>
                      {skills.map((skill, idx) => (
                        <View key={idx} style={styles.skillBadge}>
                          <Text style={styles.skillBadgeText}>{skill}</Text>
                        </View>
                      ))}
                    </View>
                  </SectionCard>
                )}
                {!!portfolioUrl && (
                  <SectionCard title="Portfolio">
                    <TouchableOpacity
                      onPress={() => openExternalUrl(portfolioUrl)}
                      accessibilityRole="link"
                      activeOpacity={0.7}
                    >
                      <Text style={styles.portfolioLink} numberOfLines={1}>
                        {portfolioUrl}
                      </Text>
                    </TouchableOpacity>
                  </SectionCard>
                )}
              </ScrollView>
              <View style={styles.footer}>
                <PillButton
                  label="This is who I'm referring"
                  onPress={() => {
                    setStatementIndex(0);
                    setAct("vouch");
                  }}
                />
              </View>
            </Animated.View>
          )}

          {/* ── ACT 2: The vouch — one statement per screen ── */}
          {act === "vouch" && (
            <Animated.View
              key={`statement-${statementIndex}`}
              entering={SlideInRight.duration(240)}
              style={styles.body}
            >
              {/* Wrapped in a ScrollView (rather than a fixed centered
                  flex:1 View) so large Dynamic Type or a short window
                  (landscape on a smaller iPad, Stage Manager) can scroll
                  instead of clipping. flexGrow:1 + justifyContent:"center"
                  on the content keeps today's vertical-centering look at
                  normal sizes, where the content never exceeds the
                  viewport. */}
              <ScrollView
                style={{ flex: 1 }}
                contentContainerStyle={styles.statementScrollContent}
                showsVerticalScrollIndicator={false}
              >
                <View style={styles.statementIconTile}>
                  <StatementIcon size={24} color={Colors.ink} strokeWidth={2.2} />
                </View>
                <Text style={styles.statementQuote}>
                  &ldquo;{statement.text(firstName)}&rdquo;
                </Text>
                {stamped && (
                  <Animated.View
                    entering={FadeIn.duration(260)}
                    style={styles.stamp}
                  >
                    <Check size={34} color={Colors.paper} strokeWidth={3.5} />
                  </Animated.View>
                )}
              </ScrollView>
              <View style={styles.footer}>
                <PillButton
                  label="I stand behind this"
                  icon={<Check size={17} color={Colors.paper} strokeWidth={2.8} />}
                  onPress={stampStatement}
                />
                <QuietAction
                  label="Not yet"
                  onPress={() => {
                    if (statementIndex > 0)
                      setStatementIndex(statementIndex - 1);
                    else setAct("candidate");
                  }}
                />
              </View>
            </Animated.View>
          )}

          {/* ── ACT 3: The signature — the app's one dark screen ── */}
          {act === "sign" && (
            <Animated.View entering={FadeIn.duration(350)} style={styles.body}>
              {/* Same ScrollView-wrap reasoning as the vouch act above — a
                  fixed centered flex:1 stack can clip at large Dynamic Type
                  or in a short landscape/Stage Manager window. */}
              <ScrollView
                style={{ flex: 1 }}
                contentContainerStyle={styles.signScrollContent}
                showsVerticalScrollIndicator={false}
              >
                <Text style={styles.signLead}>
                  You&apos;re putting your name on this.
                </Text>
                <View style={styles.signCard}>
                  {photo ? (
                    <Image source={{ uri: photo }} style={styles.signAvatar} />
                  ) : (
                    <View style={[styles.signAvatar, styles.signAvatarFallback]}>
                      <Text style={styles.signAvatarInitial}>
                        {(name || "?")[0].toUpperCase()}
                      </Text>
                    </View>
                  )}
                  <Text style={styles.signName}>{name}</Text>
                  {!!(jobTitle || company) && (
                    <Text style={styles.signRole}>
                      {[jobTitle, company].filter(Boolean).join(" at ")}
                    </Text>
                  )}
                </View>

                {submitError && (
                  <Text style={styles.signError} accessibilityRole="alert">
                    {submitError}
                  </Text>
                )}

                {submitting ? (
                  <View style={styles.signSubmitting}>
                    <ActivityIndicator color={Colors.paper} size="large" />
                    <Text style={styles.signSubmittingText}>Signing…</Text>
                  </View>
                ) : (
                  <>
                    <HoldToSign
                      onComplete={handleSubmit}
                      onAbort={() => setSignAborts((n) => n + 1)}
                    />
                    {(screenReaderEnabled ||
                      signAborts >= FALLBACK_AFTER_ABORTS) && (
                      <Animated.View
                        entering={FadeInDown}
                        style={{ marginTop: 22, alignSelf: "stretch" }}
                      >
                        <PillButton
                          label="Sign and send"
                          variant="outline"
                          onPress={handleSubmit}
                        />
                      </Animated.View>
                    )}
                  </>
                )}
              </ScrollView>
            </Animated.View>
          )}

          {/* ── ACT 4: The receipt ── */}
          {act === "receipt" && (
            <Animated.View entering={FadeIn.duration(300)} style={styles.body}>
              <ScrollView
                showsVerticalScrollIndicator={false}
                contentContainerStyle={styles.receiptScroll}
              >
                <Animated.View
                  entering={FadeIn.delay(120).duration(320)}
                  style={styles.receiptCheck}
                >
                  <DoorMark size={28} color={Colors.paper} mode="open" />
                </Animated.View>
                <Text style={styles.receiptTitle}>
                  Thank you{sponsorFirstName ? `, ${sponsorFirstName}` : ""}.
                </Text>
                <Text style={styles.receiptSub}>
                  Referrals like this are how people get real chances. You
                  just gave {firstName} one.
                </Text>
                <Text style={styles.receiptNext}>
                  Next step: enter the packet below into your company&apos;s
                  referral portal.
                </Text>
                <PacketCard
                  fields={packetFields}
                  onCopied={() => showToast("Copied.", "success")}
                />
                <Text style={styles.savedHint}>
                  {REFERRALS_TAB_ENABLED
                    ? "Saved. Find this packet anytime under Details at the top of this conversation."
                    : "Saved. Find this packet anytime in Matches → Referrals."}
                </Text>
              </ScrollView>
              <View style={styles.footer}>
                <PillButton label="Done" onPress={onClose} />
                {/* On the Referrals tab the packet lives in this very
                    thread (its status strip's Details), so Done is the
                    whole way back. */}
                {!REFERRALS_TAB_ENABLED && (
                  <QuietAction
                    label="View in Referrals"
                    onPress={() => {
                      onClose();
                      router.navigate("/(tabs)/matches");
                    }}
                  />
                )}
              </View>
            </Animated.View>
          )}
        </SafeAreaView>
        {act === "door" && <SignedDoor onDone={() => setAct("receipt")} />}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  // Paper, not the retired Gallery canvas; the sign act stays the app's
  // one deliberate dark screen.
  root: { flex: 1, backgroundColor: Colors.paper },
  rootDark: { backgroundColor: Colors.ink },
  safe: { flex: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    paddingHorizontal: 20,
    paddingTop: 10,
    paddingBottom: 6,
  },
  progressTrack: {
    flex: 1,
    height: 4,
    borderRadius: 2,
    backgroundColor: Colors.border,
    overflow: "hidden",
  },
  progressTrackDark: { backgroundColor: "rgba(255,255,255,0.18)" },
  progressFill: {
    height: 4,
    borderRadius: 2,
    backgroundColor: Colors.ink,
  },
  progressFillDark: { backgroundColor: Colors.paper },
  body: { flex: 1 },
  footer: {
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 8,
  },
  // ── Intro ──
  // width is applied inline per-frame from the pager's measured
  // `pagerWidth` (see the render), not a static/window value.
  introFrame: {
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 36,
  },
  introIconTile: {
    width: 76,
    height: 76,
    borderRadius: 24,
    backgroundColor: Colors.surface,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 22,
  },
  introTitle: {
    ...Type.title,
    fontSize: 28,
    lineHeight: 32,
    color: Colors.ink,
    textAlign: "center",
    marginBottom: 12,
  },
  introBody: {
    fontFamily: Fonts.sansLight,
    fontSize: 15,
    color: Colors.body,
    textAlign: "center",
    lineHeight: 23,
  },
  introDots: {
    flexDirection: "row",
    justifyContent: "center",
    gap: 7,
    marginBottom: 8,
  },
  introDot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: Colors.borderStrong,
  },
  introDotOn: { backgroundColor: Colors.ink, width: 18 },
  // ── Candidate ──
  candidateScroll: { paddingHorizontal: 20, paddingTop: 16, paddingBottom: 20 },
  candidatePhoto: {
    width: 124,
    height: 124,
    borderRadius: 40,
    marginBottom: 20,
  },
  candidatePhotoFallback: {
    backgroundColor: Colors.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  candidatePhotoInitial: {
    fontFamily: Fonts.serif,
    fontSize: 44,
    color: Colors.muted,
  },
  // "You know [Name]." reads as one headline unit, same lead+accent
  // construction as the splash's "Welcome to *BackChannel*" — plain serif
  // lead, then the payoff. Kept the existing size architecture (32/34)
  // rather than Type's presets, which don't have a matching two-size pair.
  candidateLead: {
    fontFamily: Fonts.serif,
    fontSize: 32,
    color: Colors.muted,
    letterSpacing: -0.8,
    lineHeight: 38,
  },
  candidateName: {
    fontFamily: Fonts.serif,
    fontSize: 34,
    color: Colors.ink,
    letterSpacing: -0.9,
    lineHeight: 40,
    marginBottom: 8,
  },
  candidateMeta: {
    fontSize: 14,
    fontFamily: Fonts.sansSemiBold,
    color: Colors.body,
    marginBottom: 18,
  },
  roleRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: Colors.paper,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: 14,
    marginBottom: 12,
  },
  roleLabel: {
    fontSize: 12,
    fontFamily: Fonts.sansBold,
    color: Colors.muted,
    letterSpacing: 1.2,
    marginBottom: 3,
  },
  // 15px — below the serif's ~18px floor, system font kept.
  roleTitle: { fontSize: 15, fontFamily: Fonts.sansBold, color: Colors.ink },
  sectionBody: { fontFamily: Fonts.sans, fontSize: 14, color: Colors.body, lineHeight: 21 },
  entryRow: { paddingVertical: 8 },
  entryDivider: {
    borderTopWidth: 1,
    borderTopColor: Colors.border,
  },
  entryTitle: {
    fontSize: 14,
    fontFamily: Fonts.sansBold,
    color: Colors.ink,
    marginBottom: 2,
  },
  entryMeta: { fontFamily: Fonts.sans, fontSize: 13, color: Colors.muted },
  skillsRow: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  // Half the one-line height (5 + 16 + 5): a pill on one line, a rounded
  // rectangle when a long skill wraps.
  skillBadge: {
    paddingHorizontal: 11,
    paddingVertical: 5,
    backgroundColor: Colors.surface,
    borderRadius: 13,
    maxWidth: "100%",
  },
  skillBadgeText: { fontSize: 12, lineHeight: 16, fontFamily: Fonts.sansBold, color: Colors.ink },
  portfolioLink: {
    fontSize: 14,
    fontFamily: Fonts.sansBold,
    color: Colors.ink,
    textDecorationLine: "underline",
  },
  // ── Vouch ──
  // Content container for the ScrollView wrapping this act (was a fixed
  // flex:1 View — see the render). flexGrow:1 keeps it centered exactly
  // like before at normal sizes, while allowing scroll when content grows
  // past the viewport (large Dynamic Type, short landscape window).
  statementScrollContent: {
    flexGrow: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 32,
  },
  statementIconTile: {
    width: 56,
    height: 56,
    borderRadius: 18,
    backgroundColor: Colors.surface,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 26,
  },
  statementQuote: {
    ...Type.title,
    fontSize: 28,
    lineHeight: 37,
    color: Colors.ink,
    textAlign: "center",
  },
  stamp: {
    position: "absolute",
    bottom: 60,
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: Colors.ink,
    alignItems: "center",
    justifyContent: "center",
  },
  // ── Sign ──
  // Same ScrollView-content-container treatment as statementScrollContent
  // above.
  signScrollContent: {
    flexGrow: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 28,
  },
  // Dark section (rootDark) — same treatment as HomeIntro's overlay
  // headline: font only, color intentionally untouched (a deliberate dark
  // moment, not a light-theme text color to tokenize).
  signLead: {
    fontFamily: Fonts.serif,
    fontSize: 26,
    color: Colors.paper,
    letterSpacing: -0.6,
    textAlign: "center",
    lineHeight: 33,
    marginBottom: 26,
  },
  signCard: {
    alignSelf: "stretch",
    backgroundColor: Colors.paper,
    borderRadius: 22,
    alignItems: "center",
    paddingVertical: 24,
    paddingHorizontal: 20,
    marginBottom: 34,
  },
  // Square ID tile — the house language, even on the dark act.
  signAvatar: { width: 64, height: 64, borderRadius: 16, marginBottom: 10 },
  signAvatarFallback: {
    backgroundColor: Colors.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  signAvatarInitial: {
    fontFamily: Fonts.serif,
    fontSize: 24,
    color: Colors.muted,
  },
  // A person's name — same headline-tier rule as elsewhere
  // (ProfileIdentityCard, cardStyles.sponsorMeetName).
  signName: {
    fontFamily: Type.heading.fontFamily,
    fontSize: 18,
    color: Colors.ink,
  },
  signRole: {
    fontSize: 13,
    fontFamily: Fonts.sansSemiBold,
    color: Colors.body,
    marginTop: 3,
    textAlign: "center",
  },
  signError: {
    fontSize: 13,
    fontFamily: Fonts.sansSemiBold,
    color: Colors.amberOnInk, // danger red is too dark to read on ink
    textAlign: "center",
    marginBottom: 16,
    lineHeight: 18,
  },
  signSubmitting: { alignItems: "center", gap: 12 },
  signSubmittingText: {
    fontSize: 13,
    fontFamily: Fonts.sansBold,
    color: "rgba(255,255,255,0.75)",
  },
  // ── Receipt ──
  receiptScroll: {
    paddingHorizontal: 20,
    paddingTop: 26,
    paddingBottom: 20,
    alignItems: "stretch",
  },
  receiptCheck: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: Colors.ink,
    alignItems: "center",
    justifyContent: "center",
    alignSelf: "center",
    marginBottom: 16,
  },
  receiptTitle: {
    ...Type.title,
    fontSize: 26,
    lineHeight: 30,
    color: Colors.ink,
    textAlign: "center",
    marginBottom: 8,
  },
  receiptSub: {
    fontFamily: Fonts.sansLight,
    fontSize: 14,
    color: Colors.body,
    textAlign: "center",
    lineHeight: 21,
    paddingHorizontal: 12,
  },
  receiptNext: {
    fontSize: 13,
    color: Colors.ink,
    fontFamily: Fonts.sansBold,
    textAlign: "center",
    lineHeight: 19,
    paddingHorizontal: 16,
    marginTop: 10,
    marginBottom: 16,
  },
  savedHint: {
    fontSize: 13,
    color: Colors.body,
    fontFamily: Fonts.sansSemiBold,
    textAlign: "center",
    marginTop: 4,
  },
});
