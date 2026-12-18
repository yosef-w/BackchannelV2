// WebRequestsScreen — people who asked through the sponsor's link on the
// web, without the app (route: /sponsor-link/requests). Each one: name,
// role, note, LinkedIn and résumé, then Accept or Decline (both confirmed —
// each sends the person an email). Accepting emails them to get the app and
// sign in with the same address; the conversation is waiting when they do.

import { useQuery, useQueryClient } from "@tanstack/react-query";
import * as Haptics from "expo-haptics";
import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Linking,
  RefreshControl,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { ExternalLink, FileText, Mail } from "@/components/ui/icons";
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
  webRequestStatus,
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

type WebRequestsData = {
  requests: WebRequest[];
  total_count: number;
  pending_count?: number;
  accepted_count?: number;
};

/** Pending requests: the card's "N waiting" (the server's count, else the rows). */
export function acceptedCount(data: WebRequestsData): number {
  if (typeof data.accepted_count === "number") return data.accepted_count;
  return data.requests.filter((r) => webRequestStatus(r) === "accepted").length;
}

export function pendingCount(data: WebRequestsData): number {
  if (typeof data.pending_count === "number") return data.pending_count;
  return data.requests.filter((r) => webRequestStatus(r) === "pending").length;
}

/** Rows of the list: pending cards, then the accepted section. */
type Row =
  | { kind: "pending"; r: WebRequest }
  | { kind: "accepted_head"; nonePending: boolean }
  | { kind: "accepted"; r: WebRequest };

export function listRows(requests: readonly WebRequest[]): Row[] {
  const pending = requests.filter((r) => webRequestStatus(r) === "pending");
  const accepted = requests.filter((r) => webRequestStatus(r) === "accepted");
  const rows: Row[] = pending.map((r) => ({ kind: "pending", r }));
  if (accepted.length) {
    rows.push({ kind: "accepted_head", nonePending: pending.length === 0 });
    for (const r of accepted) rows.push({ kind: "accepted", r });
  }
  return rows;
}

/** "Accepted today" / "Accepted 2d ago" / "Accepted on Dec 3". */
export function acceptedWhen(ago: string | null | undefined): string {
  if (!ago) return "Accepted";
  if (ago === "Today") return "Accepted today";
  return /ago$/.test(ago) ? `Accepted ${ago}` : `Accepted on ${ago}`;
}

/** Write to an accepted requester; if Mail can't open, say the address. */
function mailTo(email: string) {
  Linking.openURL(`mailto:${encodeURIComponent(email).replace(/%40/g, "@")}`).catch(() => {
    useToastStore.getState().showToast(`Couldn't open Mail. Their email is ${email}.`, "info");
  });
}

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
  // Synchronous in-flight guard: `busy` is state, so two Alert callbacks
  // created before the first re-render would both see it empty.
  const inFlight = useRef(new Set<string>());

  // Keep the Account card's "N waiting" in step with what this list says.
  // Pending only: accepted requests are listed too, but nothing waits on
  // the sponsor for those (total_count would inflate the badge).
  const waiting = query.data ? pendingCount(query.data) : undefined;
  const acceptedN = query.data ? acceptedCount(query.data) : undefined;
  useEffect(() => {
    if (waiting === undefined || acceptedN === undefined) return;
    qc.setQueryData<MySponsorLinkResponse>(sponsorLinkKeys.me(userId), (prev) =>
      prev?.link &&
      (prev.link.web_requests_waiting !== waiting ||
        (prev.link.web_requests_accepted ?? 0) !== acceptedN)
        ? {
            ...prev,
            link: {
              ...prev.link,
              web_requests_waiting: waiting,
              web_requests_accepted: acceptedN,
            },
          }
        : prev,
    );
  }, [waiting, acceptedN, qc, userId]);
  const [refreshing, setRefreshing] = useState(false);

  const onRefresh = useCallback(async () => {
    setRefreshing(true);
    await query.refetch().catch(() => {});
    setRefreshing(false);
  }, [query]);

  /**
   * A pending request is decided: accepted ones move to the "Accepted"
   * section (they stay until the person joins), anything else leaves the
   * list. Either way it stops counting toward the card's "N waiting".
   */
  const leavePending = (id: string, to: "accepted" | "gone") => {
    qc.setQueryData<WebRequestsData>(key, (prev) => {
      if (!prev) return prev;
      const row = prev.requests.find((r) => r.request_id === id);
      if (!row) return prev;
      const wasPending = webRequestStatus(row) === "pending";
      const requests =
        to === "accepted"
          ? prev.requests.map((r) =>
              r.request_id === id
                ? { ...r, status: "accepted" as const, accepted_at: new Date().toISOString() }
                : r,
            )
          : prev.requests.filter((r) => r.request_id !== id);
      return {
        ...prev,
        requests,
        total_count: to === "gone" ? Math.max(0, prev.total_count - 1) : prev.total_count,
        ...(typeof prev.pending_count === "number" && wasPending
          ? { pending_count: Math.max(0, prev.pending_count - 1) }
          : {}),
        ...(typeof prev.accepted_count === "number" && to === "accepted"
          ? { accepted_count: prev.accepted_count + 1 }
          : {}),
      };
    });
    qc.setQueryData<MySponsorLinkResponse>(sponsorLinkKeys.me(userId), (prev) =>
      prev?.link
        ? {
            ...prev,
            link: {
              ...prev.link,
              web_requests_waiting: Math.max(0, (prev.link.web_requests_waiting || 0) - 1),
              ...(to === "accepted"
                ? { web_requests_accepted: (prev.link.web_requests_accepted ?? 0) + 1 }
                : {}),
            },
          }
        : prev,
    );
  };

  const decide = async (r: WebRequest, verdict: "accept" | "decline") => {
    if (inFlight.current.has(r.request_id)) return;
    inFlight.current.add(r.request_id);
    setBusy((b) => ({ ...b, [r.request_id]: verdict }));
    // Nothing changes on screen until the server answers, so a failure has
    // nothing to roll back. (Restoring a snapshot here used to bring back a
    // row another, successful decision had just removed.)
    try {
      const res =
        verdict === "accept"
          ? await acceptWebRequest(r.request_id)
          : await declineWebRequest(r.request_id);
      if (verdict === "accept" && res?.status === "claimed") {
        // Already on BackChannel: accepting connected them on the spot.
        // The row is done (not "waiting to join"); the conversation is new.
        leavePending(r.request_id, "gone");
        qc.invalidateQueries({ queryKey: ["conversations"] });
        // matchesScreenKeys.root (not imported: it pulls in AsyncStorage).
        qc.invalidateQueries({ queryKey: ["matchesScreen"] });
        trackWebRequestAccepted();
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
        showToast(
          `You're connected with ${firstNameOf(r.name)}. Say hello in Referrals.`,
          "success",
        );
        return;
      }
      leavePending(r.request_id, verdict === "accept" ? "accepted" : "gone");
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
        showToast(err.message || "That role is closed. Decline instead, or reopen the role.", "info");
      } else if (err && (err.status === 404 || err.status === 409)) {
        // Already handled (withdrawn, expired, or decided on another
        // device): drop it rather than leave a dead row.
        leavePending(r.request_id, "gone");
        showToast(`${firstNameOf(r.name)}'s request is no longer open.`, "info");
      } else {
        showToast(linkErrorMessage(e, "Couldn't send that. Try again."), "error");
      }
    } finally {
      inFlight.current.delete(r.request_id);
      setBusy((b) => {
        const next = { ...b };
        delete next[r.request_id];
        return next;
      });
    }
  };

  const confirm = (r: WebRequest, verdict: "accept" | "decline") => {
    if (inFlight.current.has(r.request_id)) return;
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
  const rows = listRows(requests);
  const hasPending = rows.some((row) => row.kind === "pending");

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
        data={rows}
        keyExtractor={(row) => (row.kind === "accepted_head" ? "accepted-head" : row.r.request_id)}
        contentContainerStyle={[styles.list, rows.length === 0 && styles.listEmpty]}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={Colors.ink} />
        }
        ListHeaderComponent={
          hasPending ? (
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
        renderItem={({ item: row }) => {
          if (row.kind === "accepted_head") {
            return (
              <View style={[contentColumn, styles.acceptedHead]}>
                {row.nonePending ? (
                  <Text style={[linkText.body, styles.gapBottom]}>
                    No new requests to decide right now.
                  </Text>
                ) : null}
                <Text style={linkText.eyebrow} accessibilityRole="header">
                  Accepted — waiting for them to join
                </Text>
                <Text style={[linkText.note, styles.gap6]}>
                  We emailed them. Your conversation starts when they sign in with that email.
                </Text>
              </View>
            );
          }
          return (
            <View style={contentColumn}>
              <RequestCard
                r={row.r}
                accepted={row.kind === "accepted"}
                busy={busy[row.r.request_id] ?? null}
                onAccept={() => confirm(row.r, "accept")}
                onDecline={() => confirm(row.r, "decline")}
                onResume={() => openResume(row.r)}
              />
            </View>
          );
        }}
      />
    );
  }

  return <LinkScreenShell title="Web requests">{body}</LinkScreenShell>;
}

function RequestCard({
  r,
  accepted = false,
  busy,
  onAccept,
  onDecline,
  onResume,
}: {
  r: WebRequest;
  /** In the "Accepted" section: no decision left to make here. */
  accepted?: boolean;
  busy: "accept" | "decline" | null;
  onAccept: () => void;
  onDecline: () => void;
  onResume: () => void;
}) {
  const ago = relativeAgo(accepted ? r.accepted_at || r.created_at : r.created_at);
  const when = accepted ? acceptedWhen(ago) : ago;
  const first = firstNameOf(r.name);
  const email = accepted ? (r.email || "").trim() : "";
  return (
    <View style={styles.card} testID={`web-request-${r.request_id}`}>
      <View
        accessible
        accessibilityLabel={[r.name, `For ${r.job_title}`, when, r.note ? `Note: ${r.note}` : null]
          .filter(Boolean)
          .join(". ")}
      >
        <Text style={styles.name}>{r.name}</Text>
        <Text style={[linkText.note, styles.gap2]}>
          {[`For ${r.job_title}`, when].filter(Boolean).join(" · ")}
        </Text>
        {r.note ? <Text style={styles.note}>{`“${r.note.trim()}”`}</Text> : null}
      </View>

      {email || r.linkedin_url || r.resume_url ? (
        <View style={styles.links}>
          {email ? (
            <LinkChip
              icon={<Mail color={Colors.ink} size={15} strokeWidth={2} />}
              label={email}
              a11y={`Email ${first} at ${email}`}
              onPress={() => mailTo(email)}
            />
          ) : null}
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

      {accepted ? null : (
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
      )}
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
      <Text style={styles.chipText} maxFontSizeMultiplier={FontScale.label} numberOfLines={1}>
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
  gapBottom: { marginBottom: 14 },
  acceptedHead: { marginTop: 18, marginBottom: 14 },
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
    maxWidth: "100%",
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
  chipText: { flexShrink: 1, fontFamily: Fonts.sansSemiBold, fontSize: 14, color: Colors.ink },
  actions: { flexDirection: "row", gap: 10, marginTop: 16 },
});
