import { Redirect, Stack } from "expo-router";
import React from "react";
import { LinkSettingsScreen } from "@/components/sponsorLink/LinkSettingsScreen";
import { useAuthStore } from "@/stores/useAuthStore";

/**
 * The sponsor's referral-link settings (Sponsor Links) — pushed over the
 * (tabs) shell from the Account tab's "Your referral link" card. Declares
 * its own header-less screen options so the root Stack needs no entry.
 */
export default function SponsorLinkSettingsRoute() {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  if (!isAuthenticated) return <Redirect href="/splash" />;
  return (
    <>
      <Stack.Screen options={{ headerShown: false }} />
      <LinkSettingsScreen />
    </>
  );
}
