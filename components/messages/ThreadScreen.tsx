import type { PublicProfileUserData } from "@/types/profiles";
import {
  trackPublicProfileOpenedFromMessage,
  trackUnmatchConfirmed,
  trackUserReported,
} from "@/lib/analytics/mixpanel";
import {
  reportUser,
  unmatchConversation,
  type ReportReason,
} from "@/lib/api";
import { useToastStore } from "@/stores/useToastStore";
import {
  ArrowLeft,
  CheckCircle,
  ChevronRight,
  MessageCircle,
  MoreHorizontal,
  Send,
  User,
  UserCheck,
} from "@/components/ui/icons";
import React, { useEffect, useRef, useState } from "react";
import {
  Image,
  Keyboard,
  Modal,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  type ViewStyle,
} from "react-native";
import Animated, {
  FadeInUp,
  type AnimatedStyle,
} from "react-native-reanimated";
import { useUserProfileStore } from "@/stores/useUserProfileStore";
import { openExternalUrl } from "@/lib/openExternalUrl";
import { hitSlopTo44 } from "@/lib/responsive";
import { useQueryClient } from "@tanstack/react-query";
import type { Conversation } from "../MessagesView";
import { JobDetailModal } from "../matches/JobDetailModal";
import {
  fetchSponsoredJobEnrichment,
  matchesScreenKeys,
  type JobOpportunity,
} from "../matches/matchesQueries";
import { ThreadStatusCard } from "../referrals/ThreadStatusCard";
import { Avatar } from "../ui/Avatar";
import { CharCounter } from "../ui/CharCounter";
import { ProfileDetailSheet } from "../ui/ProfileDetailSheet";
import { ReferralSigningScreen } from "./ReferralSigningScreen";
import { ThreadContextStrip } from "./ThreadContextStrip";
import { getConversationStarters } from "./conversationStarters";
import { takeThreadIntent } from "./threadIntent";
import { draftKey, useThreadDrafts } from "./threadDrafts";
import { splitLinks, type ThreadMessage } from "./threadMessages";
import { ThreadMenuSheet } from "./ThreadMenuSheet";
import { threadScreenStyles as styles } from "./threadScreenStyles";
import { Colors, Fonts, Radii } from "@/constants/theme";

/** Normalize a backend ISO string to UTC (append 'Z' when no offset present). */
function normalizeToUtc(s: string): string {
  const t = s.trim();
  return /Z$/i.test(t) || /[+-]\d{2}:?\d{2}$/.test(t) ? s : `${s}Z`;
}

interface ThreadScreenProps {
  conversations: Conversation[];
  setConversations: (
    next: Conversation[] | ((prev: Conversation[]) => Conversation[]),
  ) => void;
  selectedConversation: string;
  userType: "applicant" | "sponsor";
  referredSet: Set<string>;
  onReferred: (applicantUserId: string, jobId: string) => void;
  onReferralWithdrawn: (applicantUserId: string, jobId: string) => void;
  messages: ThreadMessage[];
  currentUserId: string | null;
  conversationsLoading: boolean;
  handleConversationSelect: (conversationId: string | null) => void;
  /** Animated height spacer from MessagesView's useAnimatedStyle. */
  keyboardSpacerStyle: AnimatedStyle<ViewStyle>;
  scrollViewRef: React.RefObject<ScrollView | null>;
  scrollToBottom: (animated?: boolean) => void;
  messagesLoading: boolean;
  messagesError: string | null;
  /** Reload the history after messagesError. */
  onRetryMessages: () => void;
  initialMessageCountRef: React.MutableRefObject<number>;
  sendingMessage: boolean;
  /** Takes the composer text as a parameter (rather than reading parent
   * closure state) and reports success/failure so this component can
   * restore the draft on a failed send — see the call site below. */
  handleSendMessage: (text: string) => Promise<boolean>;
  onShowPublicProfile?: (userData: PublicProfileUserData) => void;
  /** Referrals tab: pin the referral's status strip under the role strip. */
  showReferralStatus?: boolean;
  /** Open the check-in sheet focused on one referral. */
  onOpenCheckIn?: (referralId?: string) => void;
}

/**
 * The open-thread view: header, message list, composer, and the
 * referral-flow/thread-menu modal instances.
 *
 * Stage 3b of the ThreadScreen work: tappedMessageId,
 * showProfileModal, showReferralFlow, showUnmatchMenu, isUnmatching, and
 * isReporting are all local state now (a state-ownership audit found no
 * other readers in MessagesView), so they start fresh every time this
 * component mounts — i.e. every time a conversation is opened, either by
 * going back to the list first (already unmounted this view) or directly
 * via the `key={selectedConversation}` on the call site in MessagesView
 * (deep-link thread-to-thread navigation). This is what keeps the referral
 * flow from reappearing after backing out mid-flow, and resets the
 * tapped-timestamp reveal. The composer's text is kept per conversation in
 * threadDrafts.ts, so it can neither leak into another thread nor get lost.
 *
 * messages/messagesLoading/messagesError/sendingMessage and their
 * WebSocket/fetch effects stay in MessagesView — that state is already
 * correctly reset by its own effect (keyed on selectedConversation)
 * regardless of where it lives, so moving it wouldn't fix anything and
 * would add real risk (reconnect/reconciliation logic) for no behavior
 * change.
 */
export function ThreadScreen({
  conversations,
  setConversations,
  selectedConversation,
  userType,
  referredSet,
  onReferred,
  onReferralWithdrawn,
  messages,
  currentUserId,
  conversationsLoading,
  handleConversationSelect,
  keyboardSpacerStyle,
  scrollViewRef,
  scrollToBottom,
  messagesLoading,
  messagesError,
  onRetryMessages,
  initialMessageCountRef,
  sendingMessage,
  handleSendMessage,
  onShowPublicProfile,
  showReferralStatus = false,
  onOpenCheckIn,
}: ThreadScreenProps) {
  const showToast = useToastStore((state) => state.showToast);
  const queryClient = useQueryClient();

  const [showProfileModal, setShowProfileModal] = useState(false);

  // Full job detail for the thread's role-context strip — same modal (and
  // same background enrichment) as the Matches screen's job views. Kept
  // separate from showProfileModal: the strip is about the JOB, the avatar
  // is about the PERSON, and they used to confusingly open the same sheet.
  const [jobDetail, setJobDetail] = useState<JobOpportunity | null>(null);
  // True while the background full-posting fetch is in flight — the modal
  // shows a details skeleton instead of letting the content pop in.
  const [enrichingJobDetail, setEnrichingJobDetail] = useState(false);

  /** Open the job modal instantly with the strip's basics, then merge in
   * the full posting (description, salary, skills, benefits) when the
   * background fetch lands. */
  const openJobContext = () => {
    // The composer's keyboard may be up — drop it before presenting the
    // sheet so nothing competes with the modal for the bottom half.
    Keyboard.dismiss();
    if (!conversation) return;
    const ctx = conversation.jobContext;
    if (!ctx?.jobTitle && !ctx?.company) return;

    // The job's sponsor: the counterpart when an applicant is viewing, the
    // viewer themself when a sponsor is (it's their own posting).
    const self = useUserProfileStore.getState().data.personal;
    const sponsorInfo =
      userType === "applicant"
        ? {
            name: conversation.otherParticipant?.name || "Sponsor",
            role: conversation.otherParticipant?.role || "",
            image: conversation.otherParticipant?.profileImageUrl || "",
            canRefer: false,
          }
        : {
            name: self.fullName || "You",
            role: "",
            image: self.profileImage || "",
            canRefer: false,
          };

    const base: JobOpportunity = {
      id: ctx.jobId || `thread-${conversation.id}`,
      jobId: ctx.jobId,
      title: ctx.jobTitle || "This role",
      company: ctx.company || "",
      location: "",
      salary: "",
      type: "",
      image: sponsorInfo.image,
      companyLogoUrl: ctx.logoUrl || undefined,
      description: "",
      skills: [],
      benefits: [],
      status: "MATCHED",
      sponsorInfo,
    };
    setJobDetail(base);
    setEnrichingJobDetail(true);

    fetchSponsoredJobEnrichment({
      jobId: ctx.jobId,
      title: ctx.jobTitle,
      company: ctx.company,
    })
      .then((enriched) => {
        if (!enriched) return;
        setJobDetail((prev) =>
          prev && prev.id === base.id ? { ...prev, ...enriched } : prev,
        );
      })
      .catch(() => {
        // Best-effort — the modal already shows the basics.
      })
      .finally(() => setEnrichingJobDetail(false));
  };
  const [showReferralFlow, setShowReferralFlow] = useState(false);
  const textKey = draftKey(currentUserId, selectedConversation);
  const messageText = useThreadDrafts((state) => state.drafts[textKey] ?? "");
  const setMessageText = (text: string) =>
    useThreadDrafts.getState().setDraft(textKey, text);
  // A one-shot intent from the Referrals tab's Up next card: the opener it
  // suggested, or the referral flow it promised (threadIntent.ts). The
  // screen is keyed per conversation, so mount is the right moment.
  useEffect(() => {
    const intent = takeThreadIntent(selectedConversation);
    if (!intent) return;
    if (intent.draft && messageText === "") {
      setMessageText(intent.draft);
    }
    if (intent.openReferral && userType === "sponsor") {
      setShowReferralFlow(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [tappedMessageId, setTappedMessageId] = useState<string | null>(null);
  const [showUnmatchMenu, setShowUnmatchMenu] = useState(false);
  const [isUnmatching, setIsUnmatching] = useState(false);
  const [isReporting, setIsReporting] = useState(false);

  const openReferral = () => setShowReferralFlow(true);

  // From the profile sheet: iOS can't present one native Modal while another
  // is leaving, so let the sheet go first (same wait as ThreadStatusCard's
  // withdraw confirm).
  const referralTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (referralTimer.current) clearTimeout(referralTimer.current);
    },
    [],
  );
  const referFromProfile = () => {
    setShowProfileModal(false);
    if (referralTimer.current) clearTimeout(referralTimer.current);
    referralTimer.current = setTimeout(() => setShowReferralFlow(true), 350);
  };

  const onSend = async () => {
    const trimmed = messageText.trim();
    if (!trimmed || sendingMessage) return;
    setMessageText("");
    const ok = await handleSendMessage(trimmed);
    if (!ok) {
      // Restoring the failed text unconditionally would clobber a NEW
      // draft the user already started typing while this send was still
      // in flight. Only restore it when the input is still exactly what
      // we left it in (empty) — otherwise leave their newer draft alone
      // and just tell them the earlier one didn't make it. Read from the
      // store: they may have left this thread, and even come back to it.
      if (!useThreadDrafts.getState().drafts[textKey]) {
        setMessageText(trimmed);
      } else {
        showToast(
          "Your earlier message didn't send. It wasn't restored since you'd already started a new one.",
          "error",
        );
      }
    }
  };

  /** Ending a match changes the referral, interest and request rows too. */
  const refreshEverywhere = () => {
    queryClient.invalidateQueries({ queryKey: matchesScreenKeys.root });
    queryClient.invalidateQueries({ queryKey: ["conversations"] });
  };

  const handleUnmatch = async () => {
    try {
      setIsUnmatching(true);
      trackUnmatchConfirmed({ conversationId: selectedConversation });
      await unmatchConversation(selectedConversation);
      // Mark the conversation CLOSED rather than dropping it. This moves it
      // into the "Past Connections" section (instead of making it vanish),
      // and keeps `selectedConversation` pointing at a row that still
      // exists — so the thread can't flash a "Conversation not found"
      // screen in the render between this update and navigating away.
      setConversations((prev) =>
        prev.map((c) =>
          c.id === selectedConversation
            ? { ...c, status: "CLOSED" as const }
            : c,
        ),
      );
      setShowUnmatchMenu(false);
      handleConversationSelect(null);
      refreshEverywhere();
    } catch (err) {
      console.warn("[ThreadScreen] Failed to unmatch:", err);
      setShowUnmatchMenu(false);
      // Never surface the raw backend message here — it's arbitrary length
      // and the toast clips at 3 lines (AppToast.tsx), so a longer one cuts
      // off mid-sentence with no indication anything was hidden.
      showToast("Failed to unmatch. Please try again.", "error");
    } finally {
      setIsUnmatching(false);
    }
  };

  // Report a user, then close the conversation the same way Unmatch does.
  // The unmatch is sent as well so the conversation still closes when the
  // report couldn't be recorded — see reportUser()'s doc comment. After the
  // match has ended there is nothing left to close, only the report.
  const handleSubmitReport = async (reason: ReportReason, detail: string) => {
    const reported = conversations.find((c) => c.id === selectedConversation);
    const reportedUserId = reported?.otherParticipant?.id;
    const alreadyClosed = reported?.status === "CLOSED";
    setIsReporting(true);
    try {
      // reportUser() swallows its own failure and resolves to false rather
      // than throwing (see its doc comment in lib/api.ts) — so this can't
      // be trusted to have succeeded just because it didn't throw. Only
      // fire the analytics event, and only claim "Reported" in the exit
      // toast, when it actually reports true.
      let reportSucceeded = false;
      if (reportedUserId) {
        reportSucceeded = await reportUser({
          reportedUserId: String(reportedUserId),
          reason,
          detail: detail.trim() || undefined,
          conversationId: selectedConversation,
        });
        if (reportSucceeded) {
          trackUserReported({ reason, fromConversation: true });
        } else {
          console.warn(
            "[ThreadScreen] reportUser resolved false",
          );
        }
      }
      if (alreadyClosed && !reportSucceeded) {
        setShowUnmatchMenu(false);
        showToast(
          "We couldn't record your report. Please try again later.",
          "error",
        );
        return;
      }
      if (!alreadyClosed) {
        await unmatchConversation(selectedConversation).catch((err) => {
          // A recorded report has already closed everything between the two.
          if (!reportSucceeded) throw err;
        });
      }
      setConversations((prev) =>
        prev.map((c) =>
          c.id === selectedConversation ||
          (reportSucceeded && c.otherParticipant.id === reportedUserId)
            ? { ...c, status: "CLOSED" as const }
            : c,
        ),
      );
      setShowUnmatchMenu(false);
      handleConversationSelect(null);
      refreshEverywhere();
      showToast(
        !reportSucceeded
          ? "This conversation has been closed, but we couldn't record your report. Please try again later."
          : alreadyClosed
            ? "Reported and blocked. You won't be shown to each other again."
            : "Reported and blocked. This conversation has been closed.",
        reportSucceeded ? "success" : "error",
      );
    } catch (err) {
      console.warn("[ThreadScreen] Failed to close reported conversation:", err);
      setShowUnmatchMenu(false);
      // Never surface the raw backend message — see the matching note in
      // handleUnmatch's catch above.
      showToast("Something went wrong. Please try again.", "error");
    } finally {
      setIsReporting(false);
    }
  };

  const formatDayHeader = (timestamp: string) => {
    const date = new Date(normalizeToUtc(timestamp));
    const now = new Date();
    const todayDate = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate(),
    );
    const yesterdayDate = new Date(todayDate);
    yesterdayDate.setDate(yesterdayDate.getDate() - 1);
    const msgDate = new Date(
      date.getFullYear(),
      date.getMonth(),
      date.getDate(),
    );
    const timeStr = date.toLocaleTimeString("en-US", {
      hour: "numeric",
      minute: "2-digit",
    });
    if (msgDate.getTime() === todayDate.getTime()) {
      return `Today · ${timeStr}`;
    } else if (msgDate.getTime() === yesterdayDate.getTime()) {
      return `Yesterday · ${timeStr}`;
    } else {
      const sameYear = date.getFullYear() === now.getFullYear();
      const dateStr = date.toLocaleDateString("en-US", {
        weekday: "short",
        month: "short",
        day: "numeric",
        ...(sameYear ? {} : { year: "numeric" }),
      });
      return `${dateStr} · ${timeStr}`;
    }
  };


const conversation = conversations.find(
  (c) => c.id === selectedConversation,
);

// The profile sheet offers "Refer them" only when it can go through: the
// server refuses a second referral, and one for someone no longer matched,
// after the sponsor has already signed.
const canRefer =
  userType === "sponsor" &&
  !!conversation &&
  conversation.status !== "CLOSED" &&
  !referredSet.has(
    `${conversation.otherParticipant?.id}:${conversation.jobContext?.jobId}`,
  );

// In-thread referral prompt eligibility (sponsor only) — after a real
// back-and-forth (3+ messages each way), nudge the sponsor toward the
// Refer flow instead of relying on them remembering the header button
// exists. Plain computation, not useMemo/hook — this whole block is
// inside a conditional branch of the component, so a hook here would
// violate the Rules of Hooks. Message lists are small enough that
// recomputing this every render is cheap.
let sponsorReferralPromptEligible = false;
if (userType === "sponsor" && conversation?.otherParticipant?.id) {
  const applicantId = conversation.otherParticipant.id;
  const jobId = conversation.jobContext?.jobId;
  const alreadyReferred =
    !!(applicantId && jobId) &&
    referredSet.has(`${applicantId}:${jobId}`);
  if (!alreadyReferred) {
    let mine = 0;
    let theirs = 0;
    for (const m of messages) {
      const isMine = currentUserId
        ? m.senderId === currentUserId ||
          m.senderId === "me" ||
          (m.id.startsWith("temp-") && !m.serverId)
        : m.id.startsWith("temp-") || m.senderId === "me";
      if (isMine) mine++;
      else theirs++;
    }
    sponsorReferralPromptEligible = mine >= 3 && theirs >= 3;
  }
}

if (!conversation) {
  // Conversations are still fetching — show a loading state so we don't flash
  // a false "not found" message while the async fetch completes after a
  // re-mount (e.g. navigating back from the public profile view).
  if (conversationsLoading) {
    return (
      <View
        style={{ flex: 1, alignItems: "center", justifyContent: "center" }}
      >
        <View
          style={{
            width: 64,
            height: 64,
            borderRadius: 32,
            backgroundColor: Colors.surface,
            alignItems: "center",
            justifyContent: "center",
            marginBottom: 12,
          }}
        >
          <MessageCircle color={Colors.faint} size={28} strokeWidth={2} />
        </View>
        <Text style={{ fontSize: 14, fontFamily: Fonts.sansSemiBold, color: Colors.faint }}>
          Loading conversation…
        </Text>
      </View>
    );
  }

  return (
    <View
      style={{
        flex: 1,
        alignItems: "center",
        justifyContent: "center",
        padding: 20,
      }}
    >
      <Text style={{ fontFamily: Fonts.sans, fontSize: 16, color: Colors.body }}>
        Conversation not found
      </Text>
      <TouchableOpacity
        onPress={() => handleConversationSelect(null)}
        accessibilityRole="button"
        style={{
          marginTop: 16,
          height: 54,
          paddingHorizontal: 24,
          borderRadius: Radii.pill,
          backgroundColor: Colors.ink,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <Text
          style={{
            color: Colors.paper,
            fontFamily: Fonts.sansSemiBold,
            fontSize: 15.5,
          }}
        >
          {showReferralStatus ? "Back to Referrals" : "Back to messages"}
        </Text>
      </TouchableOpacity>
    </View>
  );
}

const { role, company, lookingFor } = conversation.otherParticipant;
const headerLine =
  role && company
    ? `${role} @ ${company}`
    : role || company || (lookingFor ? `Looking for ${lookingFor} roles` : "");

return (
  <View style={{ flex: 1 }}>
    <Animated.View style={[styles.chatContainer, keyboardSpacerStyle]}>
      <View style={styles.chatHeader}>
        <TouchableOpacity
          onPress={() => handleConversationSelect(null)}
          style={styles.backButton}
          // backButton is 40x40 — bump to Apple's 44pt minimum.
          hitSlop={hitSlopTo44(40, 40)}
          accessibilityRole="button"
          accessibilityLabel={
            showReferralStatus ? "Back to Referrals" : "Back to messages"
          }
        >
          <ArrowLeft color={Colors.ink} size={20} />
        </TouchableOpacity>
        <TouchableOpacity
          style={styles.headerIdentity}
          onPress={() => setShowProfileModal(true)}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel={`View ${conversation.otherParticipant.name}'s profile`}
        >
          {conversation.otherParticipant.profileImageUrl ? (
            <Image
              source={{
                uri: conversation.otherParticipant.profileImageUrl,
              }}
              style={styles.headerImage}
            />
          ) : (
            <Avatar
              name={conversation.otherParticipant.name}
              size={40}
              borderRadius={12}
            />
          )}
          <View style={styles.headerInfo}>
            <Text style={styles.headerName} numberOfLines={1}>
              {conversation.otherParticipant.name}
            </Text>
            {!!headerLine && (
              <Text style={styles.headerRole} numberOfLines={1}>
                {headerLine}
              </Text>
            )}
          </View>
        </TouchableOpacity>
        <View style={styles.headerActions}>
          {/* No Refer on closed threads: you can't refer someone you're no
              longer matched with. The menu stays, because someone who sent
              abuse and then unmatched can still be reported. */}
          {conversation.status !== "CLOSED" && userType === "sponsor" &&
            (() => {
              const applicantId = conversation.otherParticipant?.id;
              const jobId = conversation.jobContext?.jobId;
              const alreadyReferred =
                !!(applicantId && jobId) &&
                referredSet.has(`${applicantId}:${jobId}`);
              return alreadyReferred ? (
                <View style={styles.headerReferBtn}>
                  <CheckCircle
                    color={Colors.ink}
                    size={17}
                    strokeWidth={2.5}
                  />
                  <Text
                    style={[
                      styles.headerReferText,
                      styles.headerReferTextDone,
                    ]}
                  >
                    Referred
                  </Text>
                </View>
              ) : (
                <TouchableOpacity
                  style={styles.headerReferBtn}
                  onPress={openReferral}
                  activeOpacity={0.7}
                  accessibilityRole="button"
                  accessibilityLabel={`Refer ${conversation.otherParticipant.name}`}
                  // ~36pt tall, variable (text-driven) width — pad the
                  // vertical axis to 44 and leave width alone rather
                  // than guessing a fixed target.
                  hitSlop={hitSlopTo44(999, 38)}
                >
                  <UserCheck color={Colors.ink} size={17} />
                  <Text style={styles.headerReferText}>Refer</Text>
                </TouchableOpacity>
              );
            })()}
          <TouchableOpacity
            style={styles.headerMoreBtn}
            onPress={() => setShowUnmatchMenu(true)}
            activeOpacity={0.7}
            // headerMoreBtn is 38x38.
            hitSlop={hitSlopTo44(38, 38)}
            accessibilityRole="button"
            accessibilityLabel="Conversation options"
          >
            <MoreHorizontal color={Colors.ink} size={20} />
          </TouchableOpacity>
        </View>
      </View>
      {/* Pins which role this thread is about — the header above only
          says who you're talking to. Shown on closed threads too, since
          context matters most when reviewing an old conversation. Tapping
          opens the JOB detail (the avatar opens the person). */}
      <ThreadContextStrip
        jobTitle={conversation.jobContext?.jobTitle}
        company={conversation.jobContext?.company}
        logoUrl={conversation.jobContext?.logoUrl}
        onPress={openJobContext}
      />
      {/* Where this referral stands — the thread is the referral on the
          Referrals tab. Not on unmatched threads: the closed notice at the
          bottom already says everything there is to say. */}
      {showReferralStatus &&
        conversation.status !== "CLOSED" &&
        !!conversation.jobContext?.jobId &&
        !!conversation.otherParticipant?.id && (
          <ThreadStatusCard
            role={userType}
            jobId={conversation.jobContext.jobId}
            otherUserId={String(conversation.otherParticipant.id)}
            otherName={conversation.otherParticipant.name}
            referredLocally={
              userType === "sponsor" &&
              referredSet.has(
                `${conversation.otherParticipant.id}:${conversation.jobContext.jobId}`,
              )
            }
            onUpdateStatus={(referralId) => {
              Keyboard.dismiss();
              onOpenCheckIn?.(referralId);
            }}
            onWithdrawn={() =>
              onReferralWithdrawn(
                conversation.otherParticipant.id,
                conversation.jobContext.jobId,
              )
            }
          />
        )}
      <ScrollView
        ref={scrollViewRef}
        style={styles.messagesScroll}
        contentContainerStyle={styles.messagesContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        onContentSizeChange={() => scrollToBottom(false)}
      >
        {messagesLoading ? (
          <View style={{ padding: 40, alignItems: "center" }}>
            <Text style={{ color: Colors.muted, fontFamily: Fonts.sans, fontSize: 15 }}>
              Loading messages...
            </Text>
          </View>
        ) : messagesError ? (
          <View style={{ padding: 40, alignItems: "center" }}>
            <Text
              style={{ color: Colors.danger, fontFamily: Fonts.sans, fontSize: 15, marginBottom: 8 }}
            >
              Failed to load messages
            </Text>
            <Text
              style={{ color: Colors.muted, fontFamily: Fonts.sans, fontSize: 13, textAlign: "center" }}
            >
              {messagesError}
            </Text>
            <TouchableOpacity
              onPress={onRetryMessages}
              hitSlop={hitSlopTo44(80, 24)}
              accessibilityRole="button"
              style={{ marginTop: 16 }}
            >
              <Text
                style={{
                  color: Colors.ink,
                  fontFamily: Fonts.sansBold,
                  fontSize: 14,
                  textDecorationLine: "underline",
                }}
              >
                Try again
              </Text>
            </TouchableOpacity>
          </View>
        ) : messages.length === 0 ? (
          <View style={{ padding: 28, alignItems: "center" }}>
            <Text style={{ color: Colors.muted, fontFamily: Fonts.sans, fontSize: 15 }}>
              No messages yet
            </Text>
            <Text
              style={{
                color: Colors.faint,
                fontFamily: Fonts.sans,
                fontSize: 13,
                marginTop: 8,
                marginBottom: 20,
              }}
            >
              Start the conversation!
            </Text>
            {/* Conversation starters — most matches die in silence
                because someone has to write the awkward first message.
                Tapping fills the composer rather than sending straight
                away, so the user still reviews/personalizes it. */}
            <View style={styles.startersHeader}>
              <Text style={styles.startersHeaderText}>BREAK THE ICE</Text>
            </View>
            <View style={styles.startersList}>
              {getConversationStarters(conversation, userType).map(
                (starter, i) => (
                  <TouchableOpacity
                    key={i}
                    style={styles.starterChip}
                    onPress={() => setMessageText(starter)}
                    activeOpacity={0.7}
                    accessibilityRole="button"
                    accessibilityHint="Puts this in the message box"
                  >
                    <Text style={styles.starterChipText}>{starter}</Text>
                  </TouchableOpacity>
                ),
              )}
            </View>
          </View>
        ) : (
          (() => {
            // A message is mine if:
            //  1. sender matches the resolved currentUserId
            //  2. it is still an unreconciled optimistic temp (senderId may be "me" or real ID)
            //  3. senderId is literally "me" (fallback before currentUserId loaded)
            const isMine = (m: ThreadMessage) =>
              currentUserId
                ? m.senderId === currentUserId ||
                  m.senderId === "me" ||
                  (m.id.startsWith("temp-") && !m.serverId)
                : m.id.startsWith("temp-") || m.senderId === "me";
            // Two messages cluster when the same sender sends them within
            // a couple of minutes on the same day — clustered bubbles sit
            // tight together with softened facing corners (the iMessage/
            // WhatsApp convention) instead of every bubble floating with
            // identical spacing.
            const CLUSTER_WINDOW_MS = 2 * 60 * 1000;
            const clustersWith = (
              a: ThreadMessage | null,
              b: ThreadMessage | null,
            ) =>
              !!a &&
              !!b &&
              isMine(a) === isMine(b) &&
              new Date(a.createdAt).toDateString() ===
                new Date(b.createdAt).toDateString() &&
              Math.abs(
                new Date(a.createdAt).getTime() -
                  new Date(b.createdAt).getTime(),
              ) < CLUSTER_WINDOW_MS;

            return messages.map((message, index) => {
              const isMyMessage = isMine(message);
              const prevMessage = index > 0 ? messages[index - 1] : null;
              const nextMessage =
                index < messages.length - 1 ? messages[index + 1] : null;
              const isFirstOfDay =
                !prevMessage ||
                new Date(message.createdAt).toDateString() !==
                  new Date(prevMessage.createdAt).toDateString();
              const clusteredWithPrev =
                !isFirstOfDay && clustersWith(prevMessage, message);
              const clusteredWithNext = clustersWith(message, nextMessage);
              const isTapped = tappedMessageId === message.id;
              const parts = splitLinks(message.content);
              const links = parts.filter((p) => !!p.url);
              // Always computed for the VoiceOver label: sender is otherwise
              // only alignment/color, and the time only shows after a tap.
              const timeString = new Date(message.createdAt).toLocaleTimeString(
                "en-US",
                { hour: "numeric", minute: "2-digit" },
              );

              return (
                <React.Fragment key={message.id}>
                  {isFirstOfDay && (
                    <View style={styles.dayHeader}>
                      <Text style={styles.dayHeaderText}>
                        {formatDayHeader(message.createdAt)}
                      </Text>
                    </View>
                  )}
                  <Animated.View
                    // Only messages that arrived after the thread was
                    // opened (a new incoming message, or one just sent)
                    // fade in — already-loaded history renders instantly.
                    entering={
                      index >= initialMessageCountRef.current
                        ? FadeInUp.duration(220)
                        : undefined
                    }
                    style={[
                      styles.messageWrapper,
                      isMyMessage ? styles.msgRight : styles.msgLeft,
                      {
                        marginTop: isFirstOfDay
                          ? 0
                          : clusteredWithPrev
                            ? 3
                            : 20,
                      },
                    ]}
                  >
                    <TouchableOpacity
                      activeOpacity={0.85}
                      onPress={() =>
                        setTappedMessageId(isTapped ? null : message.id)
                      }
                      accessible
                      accessibilityLabel={`${
                        isMyMessage
                          ? "You"
                          : conversation.otherParticipant.name.split(" ")[0]
                      }: ${message.content}, ${timeString}`}
                      // The bubble is one element to VoiceOver, so its links
                      // are offered as actions.
                      accessibilityActions={links.map((p, i) => ({
                        name: `link-${i}`,
                        label: `Open ${p.text}`,
                      }))}
                      onAccessibilityAction={(event) => {
                        const i = Number(
                          event.nativeEvent.actionName.replace("link-", ""),
                        );
                        openExternalUrl(links[i]?.url);
                      }}
                      style={[
                        styles.bubble,
                        isMyMessage ? styles.bubbleMe : styles.bubbleThem,
                        clusteredWithPrev &&
                          (isMyMessage
                            ? styles.bubbleClusterTopMe
                            : styles.bubbleClusterTopThem),
                        clusteredWithNext &&
                          (isMyMessage
                            ? styles.bubbleClusterBottomMe
                            : styles.bubbleClusterBottomThem),
                      ]}
                    >
                      <Text
                        style={isMyMessage ? styles.txtMe : styles.txtThem}
                        // iPad/pointer users expect to select and copy
                        // message text. The outer TouchableOpacity still
                        // owns the tap-to-toggle-timestamp gesture; only
                        // this inner Text becomes selectable.
                        selectable
                      >
                        {parts.map((part, i) =>
                          part.url ? (
                            <Text
                              key={i}
                              style={{ textDecorationLine: "underline" }}
                              onPress={() => openExternalUrl(part.url)}
                            >
                              {part.text}
                            </Text>
                          ) : (
                            part.text
                          ),
                        )}
                      </Text>
                    </TouchableOpacity>
                    {isTapped && (
                      // The bubble's label already includes the time.
                      <Text
                        style={styles.msgTime}
                        accessibilityElementsHidden
                        importantForAccessibility="no"
                      >
                        {timeString}
                      </Text>
                    )}
                  </Animated.View>
                </React.Fragment>
              );
            });
          })()
        )}
      </ScrollView>
      {conversation.status === "CLOSED" ? (
        // Closed-thread notice — replaces the input area entirely so
        // the user can't even attempt to type. Matches the backend's
        // behavior (it rejects sends with "conversation is closed");
        // surfacing it pre-emptively avoids the "I typed it but it
        // never sent" confusion.
        <View style={styles.closedNotice}>
          <Text style={styles.closedNoticeText}>
            This conversation has been closed. You are no longer matched.
          </Text>
        </View>
      ) : (
        <View>
          {/* In-thread referral nudge (sponsor only) — see
              sponsorReferralPromptEligible above. Disappears on its own
              once the sponsor actually refers (alreadyReferred flips),
              no dismiss needed. */}
          {sponsorReferralPromptEligible && (
            <TouchableOpacity
              style={styles.referralNudge}
              onPress={openReferral}
              activeOpacity={0.8}
              accessibilityRole="button"
            >
              <View style={styles.referralNudgeIconCircle}>
                <UserCheck color={Colors.paper} size={16} strokeWidth={2.5} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.referralNudgeTitle}>
                  Feeling good about{" "}
                  {conversation.otherParticipant.name.split(" ")[0]}?
                </Text>
                <Text style={styles.referralNudgeSubtitle}>
                  Tap to refer them for the role
                </Text>
              </View>
              <ChevronRight size={18} color={Colors.muted} />
            </TouchableOpacity>
          )}
          {/* Only surface the counter as you approach the 2000-char cap so
              it doesn't clutter normal chatting. */}
          {messageText.length >= 1800 && (
            <CharCounter
              count={messageText.length}
              max={2000}
              style={{ marginRight: 16, marginBottom: 4, marginTop: 0 }}
            />
          )}
          <View style={styles.inputArea}>
          <View style={styles.composer}>
          <TextInput
            value={messageText}
            onChangeText={setMessageText}
            placeholder="Write a message…"
            placeholderTextColor={Colors.muted}
            style={styles.textInput}
            multiline
            maxLength={2000}
            autoCapitalize="sentences"
            onFocus={() => setTimeout(() => scrollToBottom(true), 150)}
            // Hardware-keyboard "Return to send" (common on iPad): 'submit'
            // is the RN 0.74+ replacement for blurOnSubmit that, unlike the
            // 'newline' default for multiline inputs, fires onSubmitEditing
            // on Return instead of inserting "\n" — without blurring the
            // field, so the keyboard stays up for the next message. Note:
            // RN's TextInput doesn't expose modifier keys (no `shiftKey`)
            // via onKeyPress on iOS, so a genuine Shift+Return-inserts-
            // newline can't be distinguished from a plain Return with the
            // public API — a bare Return now always sends, matching the
            // convention several chat apps use on mobile.
            submitBehavior="submit"
            returnKeyType="send"
            accessibilityLabel="Message"
            onSubmitEditing={onSend}
          />
          <TouchableOpacity
            style={[
              styles.sendBtn,
              (!messageText.trim() || sendingMessage) && { opacity: 0.5 },
            ]}
            onPress={onSend}
            disabled={!messageText.trim() || sendingMessage}
            // sendBtn is 40x40.
            hitSlop={hitSlopTo44(40, 40)}
            accessibilityRole="button"
            accessibilityLabel="Send message"
            accessibilityState={{ disabled: !messageText.trim() || sendingMessage }}
          >
            <Send color={Colors.paper} size={18} strokeWidth={2.5} />
          </TouchableOpacity>
          </View>
          </View>
        </View>
      )}
    </Animated.View>

    {/* PROFILE SHEET — opened when the user taps the participant's
        name or avatar at the top of the thread. Powered by the shared
        ProfileDetailSheet so it matches the layout we use on
        MatchesView and JobsView. A sponsor who can still refer them gets
        two CTAs (Refer them + View full profile); everyone else, and a
        closed or already-referred thread, just View full profile. */}
    {conversation && (
      <ProfileDetailSheet
        visible={showProfileModal}
        onDismiss={() => setShowProfileModal(false)}
        userId={String(conversation.otherParticipant?.id || "")}
        variant={userType === "sponsor" ? "applicant" : "sponsor"}
        initial={{
          name: conversation.otherParticipant?.name || "",
          image: conversation.otherParticipant?.profileImageUrl ?? undefined,
          role: conversation.otherParticipant?.role,
          company: conversation.otherParticipant?.company,
        }}
        roleContext={
          conversation.jobContext?.jobTitle
            ? {
                label:
                  userType === "sponsor" ? "INTERESTED IN" : "CONNECTED ON",
                title: conversation.jobContext.jobTitle,
                company: conversation.jobContext.company,
                logoUrl: conversation.jobContext.logoUrl,
              }
            : undefined
        }
        primaryCta={
          canRefer
            ? {
                label: "Refer them",
                icon: (
                  <UserCheck color={Colors.paper} size={18} strokeWidth={2.5} />
                ),
                onPress: referFromProfile,
              }
            : {
                label: "View full profile",
                icon: <User color={Colors.paper} size={18} strokeWidth={2.5} />,
                onPress: () => {
                  setShowProfileModal(false);
                  const otherUserId = conversation.otherParticipant?.id;
                  if (otherUserId) {
                    trackPublicProfileOpenedFromMessage({
                      viewedUserId: String(otherUserId),
                    });
                  }
                  if (onShowPublicProfile) {
                    onShowPublicProfile({ ...conversation });
                  }
                },
              }
        }
        secondaryCta={
          canRefer
            ? {
                label: "View full profile",
                icon: <User color={Colors.ink} size={18} strokeWidth={2.5} />,
                onPress: () => {
                  setShowProfileModal(false);
                  const otherUserId = conversation.otherParticipant?.id;
                  if (otherUserId) {
                    trackPublicProfileOpenedFromMessage({
                      viewedUserId: String(otherUserId),
                    });
                  }
                  if (onShowPublicProfile) {
                    onShowPublicProfile({ ...conversation });
                  }
                },
              }
            : undefined
        }
        // This thread already has its own Report entry (the header's •••
        // menu → ThreadMenuSheet), which is conversation-aware — it closes
        // THIS thread and moves it to Past Connections. A second report
        // action here would just call reportUser() with no conversationId,
        // leaving that thread-specific bookkeeping undone.
        showReportAction={false}
      />
    )}

    {/* Job detail for the thread's role-context strip — the same modal
        (and background enrichment) the Matches screen uses. The CTA just
        returns to the conversation: the user is already exactly where the
        default "Message" action would take them. */}
    <Modal
      visible={!!jobDetail}
      transparent
      animationType="none"
      supportedOrientations={["portrait", "landscape"]}
    >
      <JobDetailModal
        job={jobDetail}
        enriching={enrichingJobDetail}
        onClose={() => setJobDetail(null)}
        cta={{
          label: "Back to conversation",
          icon: <MessageCircle color={Colors.paper} size={18} strokeWidth={2.5} />,
          onPress: () => setJobDetail(null),
        }}
      />
    </Modal>

    {/* Referral flow — extracted to
        components/messages/ReferralFlowModal.tsx (self-contained: the
        step, checkboxes, submit/error state, and lazily-fetched
        candidate profile have zero readers outside this modal, per the
        state-ownership audit). */}
    <ReferralSigningScreen
      visible={showReferralFlow}
      conversation={conversation}
      onClose={() => setShowReferralFlow(false)}
      onSubmitted={(applicantUserId, jobId) => {
        onReferred(applicantUserId, jobId);
        // The referral now exists server-side — refresh every referral
        // surface (the status strip, the list's stage bars, the check-in
        // sheet's source) instead of waiting for the next tab visit.
        queryClient.invalidateQueries({ queryKey: matchesScreenKeys.root });
      }}
    />

    {/* THREAD MENU SHEET — extracted to
        components/messages/ThreadMenuSheet.tsx (self-contained: its
        step/reason/detail state has zero readers outside the sheet,
        per the state-ownership audit). */}
    <Modal
      visible={showUnmatchMenu}
      transparent
      animationType="none"
      supportedOrientations={["portrait", "landscape"]}
    >
      <ThreadMenuSheet
        visible={showUnmatchMenu}
        participantName={conversation.otherParticipant.name}
        reportOnly={conversation.status === "CLOSED"}
        isUnmatching={isUnmatching}
        isReporting={isReporting}
        onUnmatch={handleUnmatch}
        onReport={handleSubmitReport}
        onClose={() => setShowUnmatchMenu(false)}
      />
    </Modal>
  </View>
);
}
