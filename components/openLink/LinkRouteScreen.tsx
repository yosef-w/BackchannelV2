// LinkRouteScreen — what /r/<handle>[/<role>] does when it opens the app
// (universal link https://backchannel.it.com/r/..., or backchannelv2://r/...).
//
// Like /invite/<code>, the route itself is a doorway, not a destination:
// it remembers the link (lib/pendingSponsorLink) and steps aside, and the
// authenticated shell opens the sponsor sheet over whatever tab is there
// (components/openLink/SponsorLinkHost). One flow for every entry:
//
//   signed in, app open      → step back; the sheet opens over the tab
//   cold start               → hand over to the normal launch routing
//                              (splash decides: home, or finish sign-up)
//   mid-onboarding           → step back into it; the sheet opens on Home
//   signed out, app open     → step back with a toast: kept for later
//   signed out, cold start   → this landing: what the link is, and the
//                              two ways in (new account as a job seeker,
//                              or sign in), then straight back to it
//
// A mangled link never strands anyone: it says so and goes home.

import { useLocalSearchParams, useRouter } from "expo-router";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Eyebrow } from "@/components/home/sponsor/Eyebrow";
import { Link2 } from "@/components/ui/icons";
import { Colors, Fonts } from "@/constants/theme";
import { parseLinkParams, usePendingLinkStore, type PendingSponsorLink } from "@/lib/pendingSponsorLink";
import { contentColumn } from "@/lib/responsive";
import { linkRouteDecision } from "@/lib/sponsorLinkFlow";
import { useAuthStore } from "@/stores/useAuthStore";
import { useToastStore } from "@/stores/useToastStore";
import { Body, Headline, PrimaryButton, QuietButton } from "./LinkParts";

export function LinkRouteScreen({ role: roleOverride }: { role?: string } = {}) {
  const router = useRouter();
  const params = useLocalSearchParams<{ handle?: string; role?: string; s?: string }>();
  const roleParam = roleOverride ?? params.role;
  const authLoading = useAuthStore((s) => s.isLoading);
  const authenticated = useAuthStore((s) => s.isAuthenticated);
  const save = usePendingLinkStore((s) => s.save);
  // Another link opened while this landing is up replaces the pending one
  // (latest wins); the pill shows whichever will actually open.
  const latest = usePendingLinkStore((s) => s.link);
  const showToast = useToastStore((s) => s.showToast);

  const link = useMemo(
    () => parseLinkParams({ handle: params.handle, role: roleParam, s: params.s }),
    [params.handle, roleParam, params.s],
  );
  const [landing, setLanding] = useState<PendingSponsorLink | null>(null);
  const savedRef = useRef<string | null>(null);
  const decidedRef = useRef(false);

  const leave = useCallback(() => {
    if (router.canGoBack()) router.back();
    else router.replace("/");
  }, [router]);

  // Remember it at once — before auth has even loaded — so a cold start
  // that's killed mid-launch still has it next time.
  useEffect(() => {
    if (!link) return;
    const id = `${link.handle}/${link.roleSlug ?? ""}`;
    if (savedRef.current === id) return;
    savedRef.current = id;
    save(link).catch(() => {});
  }, [link, save]);

  // Decide once. Later auth changes (the questionnaire registering the
  // account while this landing sits underneath it) must not move anything.
  useEffect(() => {
    if (decidedRef.current) return;
    const decision = linkRouteDecision({
      valid: !!link,
      authLoading,
      authenticated,
      canGoBack: router.canGoBack(),
    });
    if (decision === "wait") return;
    decidedRef.current = true;
    switch (decision) {
      case "invalid":
        showToast("That link doesn't look right. Check it and try again.", "error");
        leave();
        return;
      case "leave":
        leave();
        return;
      case "leave_saved_toast":
        showToast("Link saved. Sign in and we'll open it for you.", "info");
        leave();
        return;
      case "landing":
        setLanding(link);
        return;
    }
  }, [link, authLoading, authenticated, router, leave, showToast]);

  if (!landing) return <View style={styles.blank} />;
  const shownHandle = (latest ?? landing).handle;

  return (
    <SafeAreaView style={styles.root} edges={["top", "bottom"]}>
      <ScrollView
        contentContainerStyle={[styles.content, contentColumn]}
        bounces={false}
      >
        <Text style={styles.wordmark} accessibilityRole="header">
          BackChannel<Text style={styles.dot}>.</Text>
        </Text>
        <View style={styles.main}>
          <Eyebrow>Referral link</Eyebrow>
          <View style={styles.gap} />
          <Headline lead="Your way in," trail="saved." />
          <Body>
            {
              "Someone shared their link so you can ask them for a referral. Sign in or create a free account, and we'll open it right after."
            }
          </Body>
          <View
            style={styles.pill}
            accessible
            accessibilityLabel={`Link: backchannel.it.com slash r slash ${shownHandle}`}
          >
            <Link2 size={15} color={Colors.muted} />
            <Text style={styles.pillText} numberOfLines={1}>
              {`backchannel.it.com/r/${shownHandle}`}
            </Text>
          </View>
        </View>
        <View style={styles.actions}>
          <PrimaryButton
            label="Create a free account"
            accessibilityHint="Sign up as a job seeker"
            onPress={() =>
              router.push({ pathname: "/onboarding", params: { mode: "applicant" } })
            }
          />
          <QuietButton label="I have an account" onPress={() => router.push("/sign-in")} />
          <QuietButton label="Not now" onPress={() => router.replace("/")} />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  blank: { flex: 1, backgroundColor: Colors.paper },
  root: { flex: 1, backgroundColor: Colors.paper },
  content: { flexGrow: 1, paddingHorizontal: 24, paddingTop: 12, paddingBottom: 16 },
  wordmark: { fontFamily: Fonts.serif, fontSize: 22, color: Colors.ink },
  dot: { color: Colors.muted },
  main: { flex: 1, justifyContent: "center", paddingVertical: 32 },
  gap: { height: 12 },
  pill: {
    marginTop: 22,
    alignSelf: "flex-start",
    maxWidth: "100%",
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.offWhite,
    paddingHorizontal: 14,
    minHeight: 36,
  },
  pillText: { flexShrink: 1, fontFamily: Fonts.sansMedium, fontSize: 14, color: Colors.body },
  actions: { gap: 4 },
});
