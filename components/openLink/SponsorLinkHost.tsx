// SponsorLinkHost — opens the sponsor sheet for a pending link, mounted
// once in the authenticated shell (app/(tabs)/_layout.tsx).
//
// The /r/... routes only remember the link (lib/pendingSponsorLink); this
// decides WHEN it can be shown, so it never fights another moment:
//   - the shell is the screen on top (not under add-side, verify-email, …)
//   - the launch door film is done, and the sign-up door passage too
//   - no side switch is in flight
//   - the first-run Home intro (its own Modal) isn't pending
// …then waits AFTER_SHEET_MS, because iOS can't present a modal while
// another is still dismissing.

import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import AsyncStorage from "@react-native-async-storage/async-storage";
import React, { useCallback, useEffect, useState } from "react";
import { DUAL_SIDES_ENABLED, DUAL_SIDES_PREVIEW, REFERRALS_TAB_ENABLED } from "@/constants/config";
import { AFTER_SHEET_MS, useBrandMoments } from "@/lib/brandMoments";
import { HOME_INTRO_PENDING_KEY } from "@/lib/homeIntroPending";
import { useLaunchIntro } from "@/lib/launchIntro";
import { usePendingLinkStore } from "@/lib/pendingSponsorLink";
import { viewerGate } from "@/lib/sponsorLinkFlow";
import { switchSide, useSideSwitchStore } from "@/lib/switchSide";
import { useRouteFocused } from "@/lib/useRouteFocused";
import { useAuthStore } from "@/stores/useAuthStore";
import { SponsorLinkSheet } from "./SponsorLinkSheet";

/** How often to look again while the first-run Home intro is up. */
const INTRO_POLL_MS = 900;

/** Whether the one-time Home intro is still waiting to play or playing. */
function useHomeIntroPending(active: boolean): boolean {
  const [pending, setPending] = useState(true);
  useEffect(() => {
    if (!active) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const check = async () => {
      let p = false;
      try {
        p = (await AsyncStorage.getItem(HOME_INTRO_PENDING_KEY)) === "1";
      } catch {
        p = false;
      }
      if (cancelled) return;
      setPending(p);
      if (p) timer = setTimeout(check, INTRO_POLL_MS);
    };
    check();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [active]);
  return pending;
}

export function SponsorLinkHost() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const link = usePendingLinkStore((s) => s.link);
  const hydrate = usePendingLinkStore((s) => s.hydrate);
  const clear = usePendingLinkStore((s) => s.clear);

  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const role = useAuthStore((s) => s.role);
  const roles = useAuthStore((s) => s.roles);
  const serverSupportsSides = useSideSwitchStore((s) => s.serverSupportsSides);
  const switching = useSideSwitchStore((s) => s.switchingTo);
  const launchDone = useLaunchIntro((s) => s.done);
  const passage = useBrandMoments((s) => s.passage);
  const shellFocused = useRouteFocused();

  useEffect(() => {
    hydrate();
  }, [hydrate]);

  const introPending = useHomeIntroPending(!!link && isAuthenticated);

  const ready =
    !!link &&
    isAuthenticated &&
    shellFocused &&
    launchDone &&
    !passage &&
    !switching &&
    !introPending;

  // Present a beat after everything else has settled. `held` hides it
  // between a tap that leaves (switch side, add a side) and the moment the
  // shell stops being ready.
  const [armed, setArmed] = useState(false);
  const [held, setHeld] = useState(false);
  useEffect(() => {
    if (!ready) return;
    const t = setTimeout(() => setArmed(true), AFTER_SHEET_MS);
    return () => {
      clearTimeout(t);
      setArmed(false);
      setHeld(false);
    };
  }, [ready]);
  const visible = ready && armed && !held;

  const canAddSide = DUAL_SIDES_ENABLED && (serverSupportsSides || DUAL_SIDES_PREVIEW);
  const gate = viewerGate({ role, roles, canAddSide });

  const close = useCallback(() => {
    setHeld(true);
    clear();
  }, [clear]);

  const openReferrals = useCallback(() => {
    close();
    // After the sheet's Modal is gone, so the tab change isn't hidden.
    setTimeout(() => {
      router.navigate(REFERRALS_TAB_ENABLED ? "/(tabs)/messages" : "/(tabs)/matches");
    }, AFTER_SHEET_MS);
  }, [close, router]);

  const onSwitchSide = useCallback(() => {
    // The link stays pending: the sheet hides for the switch cover and
    // comes back on the job-search side, ready to ask.
    setHeld(true);
    router.navigate("/(tabs)/home");
    switchSide("Applicant", queryClient, "link")
      // Refused (offline, unsaved edits — a toast says why): show it again.
      .then((switched) => {
        if (!switched) setTimeout(() => setHeld(false), AFTER_SHEET_MS);
      })
      .catch(() => setHeld(false));
  }, [queryClient, router]);

  const onAddSide = useCallback(() => {
    // Kept pending too: add-side switches to the new side when it's done,
    // and the sheet reopens there. Backing out of add-side brings this
    // same offer back, where "Not now" lets it go.
    setHeld(true);
    setTimeout(() => router.push("/add-side"), AFTER_SHEET_MS);
  }, [router]);

  if (!link || !isAuthenticated) return null;
  return (
    <SponsorLinkSheet
      // A new link (or the same one opened again) starts fresh — and so
      // does a side switch, so the job-search side opens on the role the
      // link named instead of where the sponsor-side view left off.
      key={`${link.handle}/${link.roleSlug ?? ""}/${link.savedAt}/${role ?? ""}`}
      visible={visible}
      link={link}
      side={role}
      gate={gate}
      onClose={close}
      onSwitchSide={onSwitchSide}
      onAddSide={onAddSide}
      onOpenReferrals={openReferrals}
    />
  );
}
