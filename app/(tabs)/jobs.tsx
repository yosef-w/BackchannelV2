import { ApplicantJobsBrowseView } from "@/components/ApplicantJobsBrowseView";
import { JobsView } from "@/components/JobsView";
import { useShell } from "@/components/shell/ShellContext";
import { APPLICANT_MARKETPLACE_ENABLED } from "@/constants/config";
import { Redirect } from "expo-router";
import { useIsFocused } from "expo-router/react-navigation";
import React from "react";

export default function JobsTab() {
  const shell = useShell();
  const isFocused = useIsFocused();

  // Unmount on blur — matches MainApp's conditional-render semantics.
  if (!isFocused) return null;

  // Sponsors manage their listings. Applicants get a read-only browse +
  // search (the marketplace) — a way past the daily deck's scarcity without
  // touching its connect economy. It ships with Premium, so while it's off
  // the tab bar hides Jobs for applicants and any other way in (a link,
  // /dashboard?tab=jobs, switching sides) lands on the Feed instead.
  if (shell.userType === "sponsor") return <JobsView />;
  if (!APPLICANT_MARKETPLACE_ENABLED) return <Redirect href="/(tabs)/home" />;
  return <ApplicantJobsBrowseView />;
}
