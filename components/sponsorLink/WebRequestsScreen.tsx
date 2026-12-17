// WebRequestsScreen — people who asked through the sponsor's link on the
// web, without the app (route: /sponsor-link/requests). Each one: name,
// role, note, LinkedIn and résumé, then Accept or Decline (both confirmed —
// each sends the person an email). Accepting emails them to get the app and
// sign in with the same address; the conversation is waiting when they do.

import { useQuery, useQueryClient } from "@tanstack/react-query";
import * as Haptics from "expo-haptics";
import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { ExternalLink, FileText } from "@/components/ui/icons";
import { PressableScale } from "@/components/ui/PressableScale";
import { Colors, Fonts, Glass } from "@/constants/theme";
import {
  trackWebRequestAccepted,
  trackWebRequestDeclined,
} from "@/lib/analytics/mixpanel";
import { openExternalUrl } from "@/lib/openExternalUrl";
import { contentColumn, FontScale } from "@/lib/responsive";
import {
  acceptWebRequest,
  declineWebRequest,
  getWebRequests,
  isNotFound,
  linkError,
  type MySponsorLinkResponse,
  type WebRequest,
} from "@/lib/sponsorLinks";
import { useToastStore } from "@/stores/useToastStore";
import { useUserProfileStore } from "@/stores/useUserProfileStore";
import { relativeAgo } from "@/components/home/sponsor/facts";
import { InkButton, LinkScreenShell, OutlineButton, linkText } from "./parts";
import { linkErrorMessage, retryLinkQuery, sponsorLinkKeys } from "./useSponsorLink";

/** Signed résumé URLs are short-lived; older than this, fetch fresh ones first. */
const RESUME_URL_FRESH_MS = 4 * 60_000;

/** Is a fetch from this time too old to trust its signed résumé URLs? */
function isStale(fetchedAt: number): boolean {
  return Date.now() - fetchedAt > RESUME_URL_FRESH_MS;
}

type WebRequestsData = { requests: WebRequest[]; total_count: number };

export function firstNameOf(name: string): string {
  return (name || "").trim().split(/\s+/)[0] || "them";
}

export function WebRequestsScreen() {
  const userId = useUserProfileStore((s) => s.userId);
  const qc = useQueryClient();
  const showToast = useToastStore((s) => s.showToast);
  const key = sponsorLinkKeys.webRequests(userId);
  const query = useQuery({
    queryKey: key,
    queryFn: getWebRequests,
    retry: retryLinkQuery,
    staleTime: 15_000,
  });
  const [busy, setBusy] = useState<Record<string, "accept" | "decline">>({});

  // Keep the Account card's "N waiting" in step with what this list says.
  const total = query.data?.total_count;
  useEffect(() => {
    if (total === undefined) return;
    qc.setQueryData<MySponsorLinkResponse>(sponsorLinkKeys.me(userId), (prev) =>
      prev?.link && prev.link.web_requests_waiting !== total
        ? { ...prev, link: { ...prev.link, web_requests_waiting: total } }
        : prev,
    );
  }, [total, qc, userId]);
  const [refreshing, setRefreshing] = useState(false);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await query.refetch().catch(() => {});
    setRefreshing(false);
  }, [query]);

  /** Take one request off the list and the card's "N waiting" count. */
  const remove = (id: string) => {
    qc.setQueryData<WebRequestsData>(key, (prev) =>
      prev
        ? {
            requests: prev.requests.filter((r) => r.request_id !== id),
            total_count: Math.max(0, prev.total_count - 1),
          }
        : prev,
    );
    qc.setQueryData<MySponsorLinkResponse>(sponsorLinkKeys.me(userId), (prev) =>
      prev?.link
        ? {
            ...prev,
            link: {
              ...prev.link,
              web_requests_waiting: Math.max(0, (prev.link.web_requests_waiting || 0) - 1),
            },
          }
        : prev,
    );
  };

  const decide = async (r: WebRequest, verdict: "accept" | "decline") => {
    if (busy[r.request_id]) return;
    setBusy((b) => ({ ...b, [r.request_id]: verdict }));
    const snapshot = qc.getQueryData<WebRequestsData>(key);
    const me = qc.getQueryData<MySponsorLinkResponse>(sponsorLinkKeys.me(userId));
    try {
      if (verdict === "accept") await acceptWebRequest(r.request_id);
      else await declineWebRequest(r.request_id);
      remove(r.request_id);
      if (verdict === "accept") {
        trackWebRequestAccepted();
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
        showToast(`We emailed ${firstNameOf(r.name)}. Your conversation starts when they join.`, "success");
      } else {
        trackWebRequestDeclined();
        showToast(`Declined. We let ${firstNameOf(r.name)} know, kindly.`, "info");
      }
    } catch (e) {
      const err = linkError(e);
      if (err?.code === "role_closed") {
        // The request is still pending; only the role is closed. Keep the
        // row (and the count) so the sponsor can decline it instead.
        if (snapshot) qc.setQueryData(key, snapshot);
        if (me) qc.setQueryData(sponsorLinkKeys.me(userId), me);
        showToast(err.message || "That role is closed. Decline instead, or reopen the role.", "info");
      } else if (err && (err.status === 404 || err.status === 409)) {
        // Already handled (withdrawn, expired, or decided on another
        // device): drop it rather than leave a dead row.
        remove(r.request_id);
        showToast(`${firstNameOf(r.name)}'s request is no longer open.`, "info");
      } else {
        if (snapshot) qc.setQueryData(key, snapshot);
        if (me) qc.setQueryData(sponsorLinkKeys.me(userId), me);
        showToast(linkErrorMessage(e, "Couldn't send that. Try again."), "error");
      }
    } finally {
      setBusy((b) => {
        const next = { ...b };
        delete next[r.request_id];
        return next;
      });
    }
  };

  const confirm = (r: WebRequest, verdict: "accept" | "decline") => {
    const first = firstNameOf(r.name);
    if (verdict === "accept") {
      Alert.alert(
        `Accept ${first}'s request?`,
        `We'll email ${first} to get BackChannel and sign in with the same email. Your conversation about ${r.job_title} will be waiting.`,
        [
          { text: "Cancel", style: "cancel" },
          { text: "Accept", onPress: () => decide(r, "accept") },
        ],
      );
    } else {
      Alert.alert(
        `Decline ${first}'s request?`,
        `We'll send ${first} a short, kind note that you can't refer them for ${r.job_title} right now.`,
        [
          { text: "Cancel", style: "cancel" },
          { text: "Decline", style: "destructive", onPress: () => decide(r, "decline") },
        ],
      );
    }
  };

  const openResume = async (r: WebRequest) => {
    let url = r.resume_url;
    if (isStale(query.dataUpdatedAt)) {
      const fresh = await query.refetch().catch(() => null);
      url = fresh?.data?.requests.find((x) => x.request_id === r.request_id)?.resume_url ?? url;
    }
    if (!url) {
      showToast("That résumé isn't available anymore.", "info");
      return;
    }
    openExternalUrl(url);
  };

  const requests = query.data?.requests ?? [];

  let body: React.ReactNode;
  if (query.isPending) {
    body = (
      <View style={styles.center}>
        <ActivityIndicator color={Colors.ink} accessibilityLabel="Loading requests" />
      </View>
    );
  } else if (query.error && !query.data) {
    const gone = isNotFound(query.error);
    body = (
      <View style={styles.center}>
        <Text style={[linkText.headline, styles.centerText]}>
          {gone ? "Not available " : "Couldn't load "}
          <Text style={linkText.em}>{gone ? "right now." : "your requests."}</Text>
        </Text>
        {!gone ? (
          <>
            <Text style={[linkText.body, styles.centerText, styles.gap8]}>
              {linkErrorMessage(query.error)}
            </Text>
            <OutlineButton label="Try again" onPress={() => query.refetch()} busy={query.isFetching} style={styles.gap16} />
          </>
        ) : null}
      </View>
    );
  } else {
    body = (
      <FlatList
        data={requests}
        keyExtractor={(r) => r.request_id}
        contentContainerStyle={[styles.list, requests.length === 0 && styles.listEmpty]}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={Colors.ink} />
        }
        ListHeaderComponent={
          requests.length ? (
            <View style={[contentColumn, styles.head]}>
              <Text style={styles.title} accessibilityRole="header">
                Asked on <Text style={linkText.em}>the web.</Text>
              </Text>
              <Text style={[linkText.body, styles.gap6]}>
                These people don&apos;t have the app yet. Accept, and we&apos;ll email them to join;
                your conversation will be waiting.
              </Text>
            </View>
          ) : null
        }
        ListEmptyComponent={
          <View style={[contentColumn, styles.empty]}>
            <Text style={[styles.title, styles.centerText]} accessibilityRole="header">
              No web requests <Text style={linkText.em}>right now.</Text>
            </Text>
            <Text style={[linkText.body, styles.centerText, styles.gap8]}>
              When someone without the app asks through your link, they show up here.
            </Text>
          </View>
        }
        renderItem={({ item }) => (
          <View style={contentColumn}>
            <RequestCard
              r={item}
              busy={busy[item.request_id] ?? null}
              onAccept={() => confirm(item, "accept")}
              onDecline={() => confirm(item, "decline")}
              onResume={() => openResume(item)}
            />
          </View>
        )}
      />
    );
  }

  return <LinkScreenShell title="Web requests">{body}</LinkScreenShell>;
}

function RequestCard({
  r,
  busy,
  onAccept,
  onDecline,
  onResume,
}: {
  r: WebRequest;
  busy: "accept" | "decline" | null;
  onAccept: () => void;
  onDecline: () => void;
  onResume: () => void;
}) {
  const ago = relativeAgo(r.created_at);
  const first = firstNameOf(r.name);
  return (
    <View style={styles.card} testID={`web-request-${r.request_id}`}>
      <View
        accessible
        accessibilityLabel={[r.name, `For ${r.job_title}`, ago, r.note ? `Note: ${r.note}` : null]
          .filter(Boolean)
          .join(". ")}
      >
        <Text style={styles.name}>{r.name}</Text>
        <Text style={[linkText.note, styles.gap2]}>
          {[`For ${r.job_title}`, ago].filter(Boolean).join(" · ")}
        </Text>
        {r.note ? <Text style={styles.note}>{`“${r.note.trim()}”`}</Text> : null}
      </View>

      {r.linkedin_url || r.resume_url ? (
        <View style={styles.links}>
          {r.linkedin_url ? (
            <LinkChip
              icon={<ExternalLink color={Colors.ink} size={15} strokeWidth={2} />}
              label="LinkedIn"
              a11y={`Open ${first}'s LinkedIn`}
              onPress={() => openExternalUrl(r.linkedin_url)}
            />
          ) : null}
          {r.resume_url ? (
            <LinkChip
              icon={<FileText color={Colors.ink} size={15} strokeWidth={2} />}
              label="Résumé"
              a11y={`Open ${first}'s résumé`}
              onPress={onResume}
            />
          ) : null}
        </View>
      ) : null}

      <View style={styles.actions}>
        <OutlineButton
          label="Decline"
          onPress={onDecline}
          busy={busy === "decline"}
          disabled={!!busy}
          style={styles.flex}
          accessibilityLabel={`Decline ${first}'s request`}
        />
        <InkButton
          label="Accept"
          onPress={onAccept}
          busy={busy === "accept"}
          disabled={!!busy}
          style={styles.flex}
          accessibilityLabel={`Accept ${first}'s request`}
        />
      </View>
    </View>
  );
}

function LinkChip({
  icon,
  label,
  a11y,
  onPress,
}: {
  icon: React.ReactNode;
  label: string;
  a11y: string;
  onPress: () => void;
}) {
  return (
    <PressableScale
      pressedScale={0.96}
      style={styles.chip}
      onPress={onPress}
      accessibilityRole="link"
      accessibilityLabel={a11y}
    >
      {icon}
      <Text style={styles.chipText} maxFontSizeMultiplier={FontScale.label}>
        {label}
      </Text>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 32 },
  centerText: { textAlign: "center" },
  flex: { flex: 1 },
  gap2: { marginTop: 2 },
  gap6: { marginTop: 6 },
  gap8: { marginTop: 8 },
  gap16: { marginTop: 16 },
  list: { paddingHorizontal: 20, paddingTop: 20, paddingBottom: 48 },
  listEmpty: { flexGrow: 1, justifyContent: "center" },
  head: { marginBottom: 18 },
  empty: { alignItems: "center", paddingHorizontal: 12 },
  title: {
    fontFamily: Fonts.serif,
    fontSize: 28,
    lineHeight: 32,
    letterSpacing: -0.4,
    color: Colors.ink,
  },
  card: {
    padding: 18,
    borderRadius: 20,
    backgroundColor: Glass.group,
    marginBottom: 14,
  },
  name: { fontFamily: Fonts.serif, fontSize: 22, lineHeight: 26, color: Colors.ink },
  note: {
    marginTop: 12,
    fontFamily: Fonts.sans,
    fontSize: 15,
    lineHeight: 21,
    color: Colors.body,
  },
  links: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 14 },
  chip: {
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: 22,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: Colors.paper,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  chipText: { fontFamily: Fonts.sansSemiBold, fontSize: 14, color: Colors.ink },
  actions: { flexDirection: "row", gap: 10, marginTop: 16 },
});
