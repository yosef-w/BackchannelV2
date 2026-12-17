// Share / copy for the sponsor's referral link. Every link that leaves the
// app carries ?s=share|copy|qr so the server can say where visits came from.

import * as Haptics from "expo-haptics";
import { Platform, Share } from "react-native";
import { trackLinkShared } from "@/lib/analytics/mixpanel";
import { withSource } from "@/lib/sponsorLinks";
import { useToastStore } from "@/stores/useToastStore";

// expo-clipboard is in the binary, but guard the require the same way
// JobSheetKit does so an older build without the native module can't crash.
let Clipboard: typeof import("expo-clipboard") | null = null;
try {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  Clipboard = require("expo-clipboard");
} catch {
  Clipboard = null;
}

type Surface = "card" | "settings" | "qr_sheet";

/** "backchannel.it.com/r/yosef" — the link without its scheme, for display. */
export function displayUrl(url: string): string {
  return url.replace(/^https?:\/\//i, "").replace(/\/$/, "");
}

/** The one line that goes with a shared link. */
export function shareLine(company: string | null | undefined): string {
  const at = (company || "").trim();
  return at
    ? `Ask me for a referral at ${at} on BackChannel`
    : "Ask me for a referral on BackChannel";
}

/**
 * Open the share sheet. iOS gets the link as `url` (so Messages and Mail
 * build a rich preview) and the line as `message`; Android has no `url`
 * field, so the link rides at the end of the message.
 */
export async function shareLink(
  url: string,
  company: string | null | undefined,
  surface: Surface,
): Promise<void> {
  const link = withSource(url, "share");
  const line = shareLine(company);
  try {
    const res = await Share.share(
      Platform.OS === "ios" ? { message: line, url: link } : { message: `${line}: ${link}` },
    );
    if (res.action === Share.sharedAction) trackLinkShared({ method: "share", surface });
  } catch {
    // The sheet failed to open — nothing useful to tell them beyond Copy.
    useToastStore.getState().showToast("Couldn't open sharing. Try Copy instead.", "error");
  }
}

/** Copy the link, with a tap of haptics and a toast. */
export async function copyLink(url: string, surface: Surface): Promise<void> {
  const link = withSource(url, "copy");
  if (!Clipboard) {
    // No native clipboard in this binary: the share sheet has Copy.
    await Share.share({ message: link }).catch(() => {});
    return;
  }
  try {
    await Clipboard.setStringAsync(link);
    Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    useToastStore.getState().showToast("Link copied.", "success");
    trackLinkShared({ method: "copy", surface });
  } catch {
    useToastStore.getState().showToast("Couldn't copy the link. Try Share instead.", "error");
  }
}

/**
 * The page as visitors see it, in the browser. The plain link is a
 * universal link, so on this phone it would open the app again; the site
 * keeps `?view=web` out of the app (AASA exclude).
 */
export function webViewUrl(url: string): string {
  return `${url}${url.includes("?") ? "&" : "?"}view=web`;
}

/**
 * The muted part before the handle — "backchannel.it.com/r/" — taken from
 * the server's url so a staging host reads right too.
 */
export function urlPrefix(url: string, handle: string): string {
  const shown = displayUrl(url);
  return shown.endsWith(handle) ? shown.slice(0, shown.length - handle.length) : `${shown}/`;
}
