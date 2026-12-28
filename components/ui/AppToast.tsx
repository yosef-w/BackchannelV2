import { CheckCircle, Info, XCircle } from "@/components/ui/icons";
import React, { useEffect, useRef, useState } from "react";
import {
  AccessibilityInfo,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Layout } from "@/lib/responsive";
import { useScreenReader } from "@/lib/useScreenReader";
import {
  Gesture,
  GestureDetector,
  GestureHandlerRootView,
} from "react-native-gesture-handler";
import { FullWindowOverlay } from "react-native-screens";
import Animated, {
  FadeInDown,
  FadeOutUp,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { useToastStore } from "@/stores/useToastStore";
import { Colors, Fonts } from "@/constants/theme";
import * as Haptics from "expo-haptics";

const ICON_SIZE = 18;

// How long the fade-out takes (ms) — keep mounted this long after hide
const EXIT_ANIMATION_MS = 300;
const AUTO_DISMISS_MS = 3500;
// A toast with a button (Undo) stays up long enough to reach it.
const AUTO_DISMISS_ACTION_MS = 5500;
// A screen-reader user needs time to hear the message and reach Dismiss.
const AUTO_DISMISS_SCREEN_READER_MS = 8000;

// Swipe-up dismissal: either the finger travels this far up, or flicks
// with this velocity — matching the system-notification gesture users
// already know.
const SWIPE_DISMISS_DISTANCE = -32;
const SWIPE_DISMISS_VELOCITY = -600;

function ToastIcon({ variant }: { variant: string }) {
  if (variant === "success")
    return <CheckCircle size={ICON_SIZE} color={Colors.paper} strokeWidth={2.5} />;
  if (variant === "error")
    return <XCircle size={ICON_SIZE} color={Colors.paper} strokeWidth={2.5} />;
  return <Info size={ICON_SIZE} color={Colors.paper} strokeWidth={2.5} />;
}

export function AppToast() {
  const { visible, message, variant, action, seq, hideToast } = useToastStore();
  const insets = useSafeAreaInsets();
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const exitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Ref, not an effect dep: toggling VoiceOver must not re-fire the haptic
  // and announcement of a toast that's already showing.
  const screenReader = useScreenReader();
  const screenReaderRef = useRef(screenReader);
  screenReaderRef.current = screenReader;

  // Keep the Animated.View mounted long enough for the exit animation to finish.
  // If we return null immediately when visible→false, SlideOutDown never plays.
  const [shouldRender, setShouldRender] = useState(false);

  useEffect(() => {
    if (visible) {
      // Cancel any pending unmount from a previous dismiss
      if (exitTimerRef.current) clearTimeout(exitTimerRef.current);
      setShouldRender(true);

      // Every toast lands physically as well as visually — success and
      // error get their system notification patterns, info a light tap.
      // Fired here (not at showToast call sites) so all 100+ callers get
      // it for free and no toast ever double-buzzes.
      if (variant === "success") {
        Haptics.notificationAsync(
          Haptics.NotificationFeedbackType.Success,
        ).catch(() => {});
      } else if (variant === "error") {
        Haptics.notificationAsync(
          Haptics.NotificationFeedbackType.Error,
        ).catch(() => {});
      } else {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
      }

      // VoiceOver/TalkBack never otherwise learn a toast appeared — it's
      // not a live region and isn't focused. This was the app's only
      // channel for many errors ("Couldn't open mail", failed saves) and
      // was completely silent to screen-reader users.
      // Variant prefix: the icon is the only other signal for "Couldn't
      // save" vs "Saved".
      AccessibilityInfo.announceForAccessibility(
        variant === "error"
          ? `Error: ${message}`
          : variant === "success"
            ? `Success: ${message}`
            : message,
      );

      // Auto-dismiss after AUTO_DISMISS_MS
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => {
        hideToast();
      }, screenReaderRef.current
        ? AUTO_DISMISS_SCREEN_READER_MS
        : action
          ? AUTO_DISMISS_ACTION_MS
          : AUTO_DISMISS_MS);
    } else {
      // Wait for exit animation to complete before unmounting
      exitTimerRef.current = setTimeout(() => {
        setShouldRender(false);
      }, EXIT_ANIMATION_MS);
    }
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
      if (exitTimerRef.current) clearTimeout(exitTimerRef.current);
    };
    // seq: a repeat of the same message restarts the timer.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, message, variant, seq]);

  // ── Swipe-up to dismiss ─────────────────────────────────────────────
  // The card follows the finger upward (downward drags get heavy
  // resistance — the toast lives at the top, there's nowhere to go), and
  // a far-enough drag or a flick dismisses. Anything else springs back.
  const translateY = useSharedValue(0);
  useEffect(() => {
    if (visible) translateY.value = 0; // fresh toast — reset any old drag
  }, [visible, translateY]);

  const pan = Gesture.Pan()
    .onUpdate((event) => {
      translateY.value =
        event.translationY < 0
          ? event.translationY
          : event.translationY * 0.15;
    })
    .onEnd((event) => {
      if (
        event.translationY < SWIPE_DISMISS_DISTANCE ||
        event.velocityY < SWIPE_DISMISS_VELOCITY
      ) {
        // Carry the card off-screen in the direction of the swipe, then
        // let hideToast run the normal exit/unmount timing.
        translateY.value = withTiming(-160, { duration: 180 });
        runOnJS(hideToast)();
      } else {
        translateY.value = withTiming(0, { duration: 180 });
      }
    });

  const dragStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: translateY.value }],
  }));

  if (!shouldRender) return null;

  const card = (
    // Outer wrapper spans the full width and centers its child — this is
    // what actually lets the capped inner card center on a wide screen.
    // (A single view can't combine absolute `left`/`right` insets with a
    // `maxWidth` cap and expect centering: once both `left` and `right`
    // are set, RN/Yoga uses them to pin BOTH edges and derive the width
    // directly, so a maxWidth clamp shrinks the box but leaves it pinned
    // to the left edge instead of centering it — `alignSelf` has no effect
    // once both edges are already pinned. Centering an absolutely
    // positioned box requires a separate positioning parent.)
    <View
      style={[
        styles.wrapper,
        Platform.OS === "ios"
          ? styles.wrapperInOverlay
          : { top: insets.top + 12 },
      ]}
      pointerEvents="box-none"
    >
      <GestureDetector gesture={pan}>
        <Animated.View
          entering={FadeInDown.duration(300)}
          exiting={FadeOutUp.duration(250)}
          // Not accessible: an accessible container swallowed the Dismiss
          // button, leaving it unreachable by VoiceOver. The message Text
          // carries the alert role instead.
          accessible={false}
          style={[styles.container, dragStyle]}
        >
          <ToastIcon variant={variant} />
          <Text
            style={styles.message}
            numberOfLines={3}
            accessibilityRole="alert"
          >
            {message}
          </Text>
          {action ? (
            <TouchableOpacity
              onPress={() => {
                action.onPress();
                hideToast();
              }}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              style={styles.actionBtn}
              accessibilityRole="button"
              accessibilityLabel={action.label}
            >
              <Text style={styles.actionText}>{action.label}</Text>
            </TouchableOpacity>
          ) : (
            <TouchableOpacity
              onPress={hideToast}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              style={styles.dismissBtn}
              accessibilityRole="button"
              accessibilityLabel="Dismiss"
            >
              <Text style={styles.dismissText}>Dismiss</Text>
            </TouchableOpacity>
          )}
        </Animated.View>
      </GestureDetector>
    </View>
  );

  if (Platform.OS !== "ios") return card;

  // Sheets and editors are native Modals, which iOS draws above the whole
  // React root, so a toast fired from one was hidden behind it. The overlay
  // attaches to the window itself. Keyed by seq so each new toast attaches
  // again, above any sheet that opened since the last one. It lets touches
  // through everywhere except the card, and must not trap VoiceOver.
  return (
    <FullWindowOverlay
      key={seq}
      unstable_accessibilityContainerViewIsModal={false}
    >
      {/* Outside the app's root view, so gestures need their own. Sized to
          the card, never the screen, so it can't swallow touches. */}
      <GestureHandlerRootView
        style={[styles.overlayRoot, { top: insets.top + 12 }]}
        pointerEvents="box-none"
      >
        {card}
      </GestureHandlerRootView>
    </FullWindowOverlay>
  );
}

const styles = StyleSheet.create({
  // Full-width positioning layer — top set inline (insets.top + 12) — was a
  // hardcoded 60, which sat over the TopBar on an iPad (shorter status bar,
  // no notch) and ignored the Dynamic Island on newer iPhones.
  wrapper: {
    position: "absolute",
    left: 0,
    right: 0,
    zIndex: 9999,
    alignItems: "center",
    paddingHorizontal: 16,
  },
  // iOS: the overlay root holds the position; the wrapper just fills it.
  wrapperInOverlay: { position: "relative" },
  overlayRoot: {
    position: "absolute",
    left: 0,
    right: 0,
    flex: 0,
  },
  container: {
    // Width-capped: was left/right:16 with no cap, so a ~1000pt banner with
    // centered text on a 13" iPad. `width` (not maxWidth) lets it shrink to
    // the 16pt gutters on a phone via the wrapper's paddingHorizontal.
    width: "100%",
    maxWidth: Layout.toastMaxWidth,
    backgroundColor: Colors.ink,
    borderRadius: 16,
    paddingVertical: 14,
    paddingHorizontal: 16,
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    shadowColor: Colors.ink,
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.3,
    shadowRadius: 14,
    elevation: 9999,
  },
  message: {
    flex: 1,
    color: Colors.paper,
    fontSize: 14,
    fontFamily: Fonts.sansMedium,
    lineHeight: 20,
    textAlign: "center",
  },
  // Undo-style action: a small paper pill on the ink card.
  actionBtn: {
    backgroundColor: Colors.paper,
    borderRadius: 14,
    paddingVertical: 6,
    paddingHorizontal: 12,
  },
  actionText: {
    color: Colors.ink,
    fontSize: 13,
    fontFamily: Fonts.sansBold,
  },
  dismissBtn: {
    paddingVertical: 4,
    paddingHorizontal: 8,
  },
  dismissText: {
    // On the ink card: muted is 3.69:1 here, mutedOnInk is 5.54:1.
    color: Colors.mutedOnInk,
    fontSize: 12,
    fontFamily: Fonts.sansSemiBold,
    letterSpacing: 0.3,
  },
});
