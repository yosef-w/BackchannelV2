/**
 * /r/<handle>/<anything>/<deeper> — the web flow's own pages (a role's
 * request form, the verify and sent pages) also match the site's /r/*
 * universal-link rule, so they can open the app too. Rather than an
 * unmatched-route screen, they open the sponsor's link — the role, when
 * the first segment is one. See components/sponsorLinks/LinkRouteScreen.
 */
import { useLocalSearchParams } from "expo-router";
import React from "react";
import { LinkRouteScreen } from "@/components/sponsorLinks/LinkRouteScreen";

export default function LinkDeepRoute() {
  const { rest } = useLocalSearchParams<{ rest?: string | string[] }>();
  const segments = Array.isArray(rest) ? rest : rest ? [rest] : [];
  return <LinkRouteScreen role={segments[0]} />;
}
