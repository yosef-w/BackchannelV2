// SponsorLinkCard — "Your referral link" on a sponsor's Account tab.
//
// States (Sponsor Links contract):
//   hidden — the feature is off (404), still loading, or this account
//            can't have one: renders nothing at all.
//   locked — the work email isn't verified: one button into the same
//            verify sheet Home uses.
//   create — eligible, no link yet: the suggested handle, one tap to turn
//            it on (changeable later in Settings).
//   ready  — the link, Share / Copy / QR, how full it is, Settings, a
//            small weekly count, and "N web requests waiting" when > 0.
//            Paused and off links say so and offer the one-tap way back.

import { router } from "expo-router";
import * as Haptics from "expo-haptics";
import React, { useEffect, useRef, useState } from "react";
import { Modal, StyleSheet, Text, View } from "react-native";
import Animated, { FadeIn } from "react-native-reanimated";
import { useQueryClient } from "@tanstack/react-query";
import { WorkEmailVerificationModal } from "@/components/home/WorkEmailVerificationModal";
import { ChevronRight, Copy, Inbox, QrCode, Share as ShareIcon } from "@/components/ui/icons";
import { PressableScale } from "@/components/ui/PressableScale";
import { Colors, Fonts, Glass } from "@/constants/theme";
import { trackLinkCardViewed, trackLinkCreated } from "@/lib/analytics/mixpanel";
import { LINK_HOST, createSponsorLink, linkError, type SponsorLink } from "@/lib/sponsorLinks";
import { FontScale } from "@/lib/responsive";
import { useRouteFocused } from "@/lib/useRouteFocused";
import { useToastStore } from "@/stores/useToastStore";
import { useUserProfileStore } from "@/stores/useUserProfileStore";
import { InkButton, LinkStatusChip, OutlineButton, RoundIconButton, linkText } from "./parts";
import { QrSheet } from "./QrSheet";
import { copyLink, displayUrl, shareLink, urlPrefix } from "./shareLink";
import {
  cardStateFrom,
  type LinkCardState,
  linkErrorMessage,
  linkMode,
  sponsorLinkKeys,
  useLinkEditor,
  useMySponsorLink,
} from "./useSponsorLink";

/** Set once "Link Card Viewed" is sent for the current Account-tab visit;
 * module-level so a remount within the same visit doesn't send it again. */
let viewedThisFocus = false;

/** Test hook: forget the current visit. */
export function resetLinkCardViewForTests() {
  viewedThisFocus = false;
}

function cardViewState(
  state: LinkCardState,
): "locked" | "create" | "active" | "paused" | "off" | null {
  if (state.kind === "hidden") return null;
  if (state.kind !== "ready") return state.kind;
  const mode = linkMode(state.link);
  return mode === "full" ? "active" : mode;
}

export function SponsorLinkCard() {
  const query = useMySponsorLink(true);
  const state = cardStateFrom(query);
  const company = useUserProfileStore((s) => s.data?.professional?.company?.trim() || null);
  const workEmailVerified = useUserProfileStore((s) => s.workEmailVerified);
  const userId = useUserProfileStore((s) => s.userId);
  const qc = useQueryClient();

  // Verifying the work email (here or on Home) unlocks the card: ask again.
  const wasVerified = useRef(workEmailVerified);
  useEffect(() => {
    if (workEmailVerified && !wasVerified.current) {
      qc.invalidateQueries({ queryKey: sponsorLinkKeys.me(userId) });
    }
    wasVerified.current = workEmailVerified;
  }, [workEmailVerified, qc, userId]);

  // One "viewed" per visit to the Account tab: not again when the status
  // is toggled, nor when the card remounts while the tab stays on screen.
  const focused = useRouteFocused();
  const viewedState = cardViewState(state);
  useEffect(() => {
    if (!focused) {
      viewedThisFocus = false;
      return;
    }
    if (!viewedState || viewedThisFocus) return;
    viewedThisFocus = true;
    trackLinkCardViewed({ state: viewedState });
  }, [focused, viewedState]);

  if (state.kind === "hidden") return null;
  return (
    <Animated.View entering={FadeIn.duration(220)} style={styles.card}>
      <Text style={linkText.eyebrow} accessibilityRole="header">
        Your referral link
      </Text>
      {state.kind === "locked" ? (
        <LockedBody company={company} />
      ) : state.kind === "create" ? (
        <CreateBody suggested={state.suggested} />
      ) : (
        <ReadyBody link={state.link} company={company} />
      )}
    </Animated.View>
  );
}

function Headline() {
  return (
    <Text style={[linkText.headline, styles.headline]}>
      One link, <Text style={linkText.em}>your own door.</Text>
    </Text>
  );
}

function LockedBody({ company }: { company: string | null }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Headline />
      <Text style={[linkText.body, styles.gap6]}>
        Share it anywhere. People see the roles you&apos;ll refer for and ask you directly.
      </Text>
      <Text style={[linkText.note, styles.gap10]}>
        {`Verify your work email to turn it on. It's how people know you really work${
          company ? ` at ${company}` : " where you say"
        }.`}
      </Text>
      <InkButton label="Verify work email" onPress={() => setOpen(true)} style={styles.gap16} />
      <Modal
        visible={open}
        transparent
        animationType="none"
        onRequestClose={() => setOpen(false)}
      >
        <WorkEmailVerificationModal
          visible={open}
          onClose={() => setOpen(false)}
          onTesterBypass={() => setOpen(false)}
        />
      </Modal>
    </>
  );
}

function CreateBody({ suggested }: { suggested: string | null }) {
  const [busy, setBusy] = useState(false);
  const { adopt, queryKey } = useLinkEditor();
  const qc = useQueryClient();
  const showToast = useToastStore((s) => s.showToast);

  const create = async () => {
    if (busy) return;
    setBusy(true);
    try {
      let link: SponsorLink;
      try {
        link = await createSponsorLink(suggested ?? undefined);
      } catch (e) {
        // Someone claimed the suggestion a moment ago: let the server pick.
        if (linkError(e)?.code === "handle_taken" && suggested) {
          link = await createSponsorLink();
        } else throw e;
      }
      adopt(link);
      trackLinkCreated({ usedSuggestion: !!suggested && link.handle === suggested });
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      showToast("Your link is live. Share it anywhere.", "success");
    } catch (e) {
      const err = linkError(e);
      if (err?.status === 409) {
        // Already made (another device, a double tap): just show it.
        qc.invalidateQueries({ queryKey });
      } else {
        showToast(linkErrorMessage(e, "Couldn't turn on your link. Try again."), "error");
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Headline />
      <Text style={[linkText.body, styles.gap6]}>
        Share it anywhere. People see the roles you&apos;ll refer for and ask you directly.
        Requests land in your deck like any other.
      </Text>
      {suggested ? (
        <View style={[styles.urlBox, styles.gap14]} accessible accessibilityLabel={`Your link will be ${displayUrl(LINK_HOST)}/r/${suggested}`}>
          <Text style={styles.urlText} numberOfLines={1}>
            <Text style={styles.urlHost}>{`${displayUrl(LINK_HOST)}/r/`}</Text>
            {suggested}
          </Text>
        </View>
      ) : null}
      <InkButton
        label="Turn on my link"
        onPress={create}
        busy={busy}
        style={styles.gap14}
        accessibilityHint="Creates your link. You can change the handle later in Settings."
      />
      <Text style={[linkText.note, styles.gap8, styles.center]}>
        You can change the handle anytime.
      </Text>
    </>
  );
}

function ReadyBody({ link, company }: { link: SponsorLink; company: string | null }) {
  const [qrOpen, setQrOpen] = useState(false);
  const [resuming, setResuming] = useState(false);
  const { patch } = useLinkEditor();
  const mode = linkMode(link);
  const off = mode === "off";
  const stats = link.stats_7d;
  const waiting = link.web_requests_waiting || 0;
  // Accepted-but-not-joined requests live on the same screen; keep it
  // reachable when nothing is left to decide.
  const acceptedWaiting = link.web_requests_accepted || 0;

  const resume = async () => {
    setResuming(true);
    const ok = await patch({ status: "active" }, { field: "status" });
    setResuming(false);
    if (ok) Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
  };

  return (
    <>
      <View style={styles.statusRow}>
        <PressableScale
          pressedScale={0.985}
          style={styles.urlPress}
          onPress={() => copyLink(link.url, "card")}
          accessibilityRole="button"
          accessibilityLabel={`Your link, ${displayUrl(link.url)}`}
          accessibilityHint="Copies your link"
        >
          <Text style={[styles.urlText, off && styles.urlOff]} numberOfLines={1}>
            <Text style={styles.urlHost}>{urlPrefix(link.url, link.handle)}</Text>
            {link.handle}
          </Text>
        </PressableScale>
        <LinkStatusChip mode={mode} />
      </View>

      {mode === "paused" || off ? (
        <View style={[styles.notice, styles.gap12]}>
          <Text style={linkText.body}>
            {off
              ? "Your link is off. Anyone who opens it sees a page that isn't there."
              : "Paused. Your page stays up, but no one can ask for now."}
          </Text>
          <OutlineButton
            label={off ? "Turn it back on" : "Start accepting"}
            onPress={resume}
            busy={resuming}
            style={styles.gap10}
          />
        </View>
      ) : null}

      {!off ? (
        <View style={[styles.actions, styles.gap14]}>
          <InkButton
            label="Share"
            icon={<ShareIcon color={Colors.paper} size={18} strokeWidth={2} />}
            onPress={() => shareLink(link.url, company, "card")}
            style={styles.flex}
            accessibilityLabel="Share your link"
          />
          <RoundIconButton
            icon={<Copy color={Colors.ink} size={19} strokeWidth={2} />}
            onPress={() => copyLink(link.url, "card")}
            accessibilityLabel="Copy link"
          />
          <RoundIconButton
            icon={<QrCode color={Colors.ink} size={19} strokeWidth={2} />}
            onPress={() => setQrOpen(true)}
            accessibilityLabel="Show QR code"
          />
        </View>
      ) : null}

      <View style={[styles.metaRow, styles.gap14]}>
        <Text
          style={[styles.metaText, mode === "full" && styles.metaFull]}
          maxFontSizeMultiplier={FontScale.label}
        >
          {mode === "full"
            ? `Full · ${link.open_count} of ${link.max_open} open`
            : `${link.open_count} of ${link.max_open} open requests`}
        </Text>
        <PressableScale
          pressedScale={0.96}
          style={styles.settingsBtn}
          onPress={() => router.push("/sponsor-link")}
          accessibilityRole="button"
          accessibilityLabel="Link settings"
        >
          <Text style={styles.settingsText} maxFontSizeMultiplier={FontScale.label}>
            Settings
          </Text>
          <ChevronRight color={Colors.ink} size={16} strokeWidth={2.2} />
        </PressableScale>
      </View>
      {mode === "full" ? (
        <Text style={[linkText.note, styles.gap4]}>
          New visitors see you&apos;re at capacity. Connect or pass to open a spot, or raise the
          limit in Settings.
        </Text>
      ) : null}

      <View style={[styles.stats, styles.gap14]} accessible accessibilityLabel={`This week: ${stats.views} views, ${stats.requests} requests, ${stats.connected} connected`}>
        <Text style={[linkText.eyebrow, styles.statsLabel]}>This week</Text>
        <View style={styles.statsRow}>
          <Stat n={stats.views} label="Views" />
          <Stat n={stats.requests} label="Requests" />
          <Stat n={stats.connected} label="Connected" />
        </View>
      </View>

      {waiting > 0 || acceptedWaiting > 0 ? (
        <PressableScale
          pressedScale={0.985}
          style={[styles.waiting, styles.gap10]}
          onPress={() => router.push("/sponsor-link/requests")}
          accessibilityRole="button"
          accessibilityLabel={
            waiting > 0
              ? `${waiting} web ${waiting === 1 ? "request" : "requests"} waiting`
              : `${acceptedWaiting} accepted, waiting for them to join`
          }
          accessibilityHint="From people who asked without the app"
        >
          <View style={styles.waitingIcon}>
            <Inbox color={Colors.ink} size={18} strokeWidth={1.9} />
          </View>
          <View style={styles.flex}>
            <Text style={styles.waitingTitle}>
              {waiting > 0
                ? `${waiting} web ${waiting === 1 ? "request" : "requests"} waiting`
                : `${acceptedWaiting} accepted, waiting to join`}
            </Text>
            <Text style={linkText.note}>
              {waiting > 0
                ? "From people who asked without the app"
                : "People you said yes to who haven't joined yet"}
            </Text>
          </View>
          <ChevronRight color={Colors.faint} size={16} />
        </PressableScale>
      ) : null}

      <QrSheet
        visible={qrOpen}
        onClose={() => setQrOpen(false)}
        url={link.url}
        publicName={link.public_name}
        company={company}
        from="card"
      />
    </>
  );
}

function Stat({ n, label }: { n: number; label: string }) {
  return (
    <View style={styles.stat}>
      <Text style={styles.statN} maxFontSizeMultiplier={FontScale.label}>
        {formatCount(n)}
      </Text>
      <Text style={styles.statLabel} maxFontSizeMultiplier={FontScale.label}>
        {label}
      </Text>
    </View>
  );
}

/** 1234 → "1.2k" so the three numbers always fit an SE's row. */
export function formatCount(n: number): string {
  if (!Number.isFinite(n) || n < 0) return "0";
  if (n < 1000) return String(Math.round(n));
  if (n < 10_000) return `${(n / 1000).toFixed(1).replace(/\.0$/, "")}k`;
  return `${Math.round(n / 1000)}k`;
}

const styles = StyleSheet.create({
  card: {
    marginTop: 26,
    padding: 18,
    borderRadius: 20,
    backgroundColor: Glass.group,
  },
  headline: { marginTop: 8 },
  gap4: { marginTop: 4 },
  gap6: { marginTop: 6 },
  gap8: { marginTop: 8 },
  gap10: { marginTop: 10 },
  gap12: { marginTop: 12 },
  gap14: { marginTop: 14 },
  gap16: { marginTop: 16 },
  center: { textAlign: "center" },
  flex: { flex: 1 },
  urlBox: {
    minHeight: 48,
    borderRadius: 14,
    paddingHorizontal: 14,
    justifyContent: "center",
    backgroundColor: Colors.paper,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  statusRow: {
    marginTop: 10,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
  },
  urlPress: {
    flex: 1,
    minHeight: 48,
    borderRadius: 14,
    paddingHorizontal: 14,
    justifyContent: "center",
    backgroundColor: Colors.paper,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  urlText: { fontFamily: Fonts.sansSemiBold, fontSize: 16, color: Colors.ink },
  urlHost: { fontFamily: Fonts.sans, color: Colors.muted },
  urlOff: { textDecorationLine: "line-through", color: Colors.muted },
  notice: {
    padding: 14,
    borderRadius: 14,
    backgroundColor: Colors.paper,
  },
  actions: { flexDirection: "row", alignItems: "center", gap: 10 },
  metaRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    flexWrap: "wrap",
    gap: 8,
  },
  metaText: { flexShrink: 1, fontFamily: Fonts.sansMedium, fontSize: 14, color: Colors.body },
  metaFull: { color: Colors.warning },
  settingsBtn: {
    minHeight: 44,
    paddingHorizontal: 12,
    borderRadius: 22,
    flexDirection: "row",
    alignItems: "center",
    gap: 2,
    marginRight: -8,
  },
  settingsText: { fontFamily: Fonts.sansSemiBold, fontSize: 14, color: Colors.ink },
  stats: {
    paddingTop: 14,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: Colors.borderStrong,
  },
  statsLabel: { marginBottom: 6 },
  statsRow: { flexDirection: "row", gap: 8 },
  stat: { flex: 1, minWidth: 0 },
  statN: { fontFamily: Fonts.serif, fontSize: 24, lineHeight: 29, color: Colors.ink },
  statLabel: { fontFamily: Fonts.sans, fontSize: 13, color: Colors.muted },
  waiting: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    minHeight: 60,
    padding: 12,
    borderRadius: 16,
    backgroundColor: Colors.paper,
  },
  waitingIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: Glass.group,
    alignItems: "center",
    justifyContent: "center",
  },
  waitingTitle: { fontFamily: Fonts.sansSemiBold, fontSize: 15, color: Colors.ink },
});
