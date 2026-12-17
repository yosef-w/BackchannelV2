/**
 * Any path the app has no screen for — a universal link the server's
 * apple-app-site-association sends here before this build knows the route
 * (e.g. /job/<id>), a mangled deep link, or a stale notification target.
 *
 * Without this file expo-router shows its developer "Unmatched Route"
 * screen. Same pattern as /invite/<code> and /r: opened while the app is
 * running, step back to whatever was on screen; on a cold start, hand over
 * to the normal launch routing (index → splash → sign-in / home).
 */
import { useRouter } from "expo-router";
import { useEffect } from "react";

export default function NotFoundRoute() {
  const router = useRouter();
  useEffect(() => {
    if (router.canGoBack()) router.back();
    else router.replace("/");
  }, [router]);
  return null;
}
