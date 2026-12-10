import { MatchesView } from "@/components/MatchesView";
import { useShell } from "@/components/shell/ShellContext";
import { REFERRALS_TAB_ENABLED } from "@/constants/config";
import { Redirect } from "expo-router";
import { useIsFocused } from "expo-router/react-navigation";
import React from "react";

export default function MatchesTab() {
  const shell = useShell();
  // Unmount on blur — matches MainApp's conditional-render semantics.
  const isFocused = useIsFocused();
  if (!isFocused) return null;

  // Matches lives inside the Referrals tab now. Anything that still links
  // here (an old notification, a deep link, a stray navigate) lands there.
  if (REFERRALS_TAB_ENABLED) return <Redirect href="/(tabs)/messages" />;

  return (
    <MatchesView
      userType={shell.userType}
      onNavigateToMessages={shell.navigateToMessages}
      onOpenCheckIn={() => shell.openCheckIn()}
    />
  );
}
