import { Redirect, Stack } from "expo-router";
import React from "react";
import { WebRequestsScreen } from "@/components/sponsorLink/WebRequestsScreen";
import { useAuthStore } from "@/stores/useAuthStore";

/**
 * Web (no-app) requests that came in through the sponsor's link — pushed
 * from the Account card's "N web requests waiting" row.
 */
export default function SponsorLinkRequestsRoute() {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  if (!isAuthenticated) return <Redirect href="/splash" />;
  return (
    <>
      <Stack.Screen options={{ headerShown: false }} />
      <WebRequestsScreen />
    </>
  );
}
