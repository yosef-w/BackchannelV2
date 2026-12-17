/**
 * /r with no handle (a truncated link) — nothing to open. Like
 * /invite/<code>: opened while the app is running, step back to whatever
 * was on screen (a <Redirect href="/"> would land a signed-in user on the
 * marketing splash on top of their tabs); on a cold start, hand over to
 * the normal launch routing.
 */
import { useRouter } from "expo-router";
import { useEffect } from "react";

export default function LinkIndexRoute() {
  const router = useRouter();
  useEffect(() => {
    if (router.canGoBack()) router.back();
    else router.replace("/");
  }, [router]);
  return null;
}
