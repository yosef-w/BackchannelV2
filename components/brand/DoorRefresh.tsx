// Pull-to-refresh with the door (iOS). The native RefreshControl keeps
// doing the work (the pull gesture, the held gap while loading); its
// spinner is made transparent and this B sits in the gap instead. Pulling
// opens the door partway; once the refresh fires it swings fully open and
// stays open until the load finishes, then closes.
//
// Android keeps its stock spinner: its refresh indicator is a floating disc
// the door can't sit inside, and a half-hidden one would look broken.

import React, { useCallback, useEffect } from "react";
import {
  Platform,
  RefreshControl,
  StyleSheet,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from "react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { swing } from "@/components/cinema/launchDoorPath";
import { Colors } from "@/constants/theme";
import { fireBeat } from "@/components/cinema/engine";
import { DoorMark } from "./DoorMark";

const DOOR_REFRESH = Platform.OS === "ios";
/** iOS fires the refresh at roughly this pull distance. */
const PULL_THRESHOLD = 90;
/** How far the door opens from pulling alone, before the refresh fires. */
const PULL_OPEN = 0.55;
const MARK_W = 22;
const MARK_H = (MARK_W * 248.75) / 202.75;

export function useDoorRefresh(refreshing: boolean) {
  const gap = useSharedValue(0);
  const held = useSharedValue(0);

  useEffect(() => {
    if (!DOOR_REFRESH) return;
    if (refreshing) {
      fireBeat("tick");
      held.set(withTiming(1, { duration: 620, easing: swing }));
    } else {
      held.set(withTiming(0, { duration: 300, easing: Easing.out(Easing.quad) }));
    }
  }, [refreshing, held]);

  const onScroll = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      if (!DOOR_REFRESH) return;
      const y = e.nativeEvent.contentOffset.y;
      gap.set(y < 0 ? -y : 0);
    },
    [gap],
  );

  const progress = useDerivedValue(() =>
    Math.max(PULL_OPEN * Math.min(1, gap.value / PULL_THRESHOLD), held.value),
  );

  return { onScroll, gap, progress };
}

/** Drop-in for RefreshControl whose spinner yields to the door on iOS. */
export function DoorRefreshControl(
  props: React.ComponentProps<typeof RefreshControl>,
) {
  return (
    <RefreshControl
      {...props}
      tintColor={DOOR_REFRESH ? "transparent" : (props.tintColor ?? Colors.ink)}
    />
  );
}

/**
 * The B in the pulled-open gap above the list. Render it after the list,
 * inside the same container, at the list's top edge (`top`).
 */
export function DoorRefreshIndicator({
  state,
  top = 0,
}: {
  state: ReturnType<typeof useDoorRefresh>;
  top?: number;
}) {
  const { gap, progress } = state;
  const style = useAnimatedStyle(() => ({
    opacity: Math.min(1, gap.value / 36),
    transform: [{ translateY: Math.max(8, gap.value / 2 - MARK_H / 2) }],
  }));
  if (!DOOR_REFRESH) return null;
  return (
    <Animated.View pointerEvents="none" style={[styles.wrap, { top }, style]}>
      <DoorMark size={MARK_W} color={Colors.ink} progress={progress} />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: "absolute",
    left: 0,
    right: 0,
    alignItems: "center",
  },
});
