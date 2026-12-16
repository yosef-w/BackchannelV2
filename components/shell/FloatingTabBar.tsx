// FloatingTabBar — the glass bar. A floating capsule of frosted glass over
// the page: the page shows through, a hairline of light runs along its top
// edge, and the active tab sits under a lens — a solid white pill that
// glides between tabs (2026-12 "D·Glass", after iOS's Liquid Glass tab
// bar). Every tab gets an equal slot and the lens fills its slot less an
// even 5pt margin on all four sides, so it's the same size on "Feed" as on
// "Referrals" and its corners run concentric with the capsule's.
//
// Still the custom tabBar of the (tabs) expo-router layout; still slides
// off-screen while the user scrolls down on HomeView via the shell's
// navTranslateY shared value (HomeView is the only writer). Count pills
// per route arrive via `badges`.

import type { BottomTabBarProps } from "expo-router/js-tabs";
import { BlurView } from "expo-blur";
import * as Haptics from "expo-haptics";
import {
  Briefcase,
  Home,
  Handshake,
  MessageCircle,
  Star,
  User,
} from "@/components/ui/icons";
import React, { useEffect, useRef, useState } from "react";
import {
  type LayoutChangeEvent,
  Platform,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from "react-native";
import Animated, {
  FadeIn,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from "react-native-reanimated";
import { useShell } from "./ShellContext";
import {
  APPLICANT_MARKETPLACE_ENABLED,
  REFERRALS_TAB_ENABLED,
} from "@/constants/config";
import { Colors, Fonts } from "@/constants/theme";
import { FontScale } from "@/lib/responsive";

import {
  BAR_BORDER,
  BAR_HEIGHT,
  INNER_HEIGHT,
  LENS_HEIGHT,
  LENS_MARGIN,
  ROW_PAD,
  capsuleWidthFor,
  lensFrame,
} from "./tabBarGeometry";

// Route name → tab chrome. Order here is the render order; must match the
// Tabs.Screen declarations in app/(tabs)/_layout.tsx.
const TAB_ITEMS: {
  name: string;
  icon: React.ComponentType<{
    color: string;
    size: number;
    strokeWidth: number;
  }>;
  label: string;
  /** Label for sponsors when it differs (their Jobs tab is "My Roles"). */
  sponsorLabel?: string;
  sponsorOnly?: boolean;
}[] = [
  { name: "home", icon: Home, label: "Feed" },
  { name: "matches", icon: Star, label: "Matches" },
  // Jobs is no longer sponsor-only — applicants get a read-only
  // browse/search view (ApplicantJobsBrowseView). For sponsors the same
  // route is where they manage the roles they own, so it reads "My Roles".
  { name: "jobs", icon: Briefcase, label: "Jobs", sponsorLabel: "My Roles" },
  { name: "messages", icon: MessageCircle, label: "Inbox" },
  { name: "profile", icon: User, label: "Account" },
];

// Referrals tab (REFERRALS_TAB_ENABLED): Matches and Inbox are one tab,
// in Matches' old second slot — it's the tab people come back for. Its
// icon is a handshake (2026-12-15): the tab is for referrals — the Up next
// queue first, conversations second — so a chat bubble undersold it. The
// unread badge still says when a message is waiting. The matches route stays registered
// (it redirects here) but never gets a button.
const REFERRALS_TAB_ITEMS: typeof TAB_ITEMS = [
  { name: "home", icon: Home, label: "Feed" },
  { name: "messages", icon: Handshake, label: "Referrals" },
  { name: "jobs", icon: Briefcase, label: "Jobs", sponsorLabel: "My Roles" },
  { name: "profile", icon: User, label: "Account" },
];

function TabItem({
  item,
  isActive,
  badge,
  onPress,
}: {
  item: (typeof TAB_ITEMS)[number];
  isActive: boolean;
  /** Count pill on the icon — "someone is waiting for you here". */
  badge?: number;
  onPress: () => void;
}) {
  const Icon = item.icon;
  return (
    <TouchableOpacity
      onPress={() => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        onPress();
      }}
      activeOpacity={0.8}
      style={styles.tab}
      accessibilityRole="tab"
      accessibilityLabel={
        badge ? `${item.label}, ${badge} waiting for you` : item.label
      }
      accessibilityState={{ selected: isActive }}
    >
      <View>
        <Icon
          color={isActive ? Colors.ink : Colors.body}
          size={20}
          strokeWidth={isActive ? 2.2 : 1.6}
        />
        {/* The count pill — ink on glass, the header's pill language. */}
        {!!badge && badge > 0 && (
          <Animated.View
            key={badge > 9 ? "9+" : String(badge)}
            entering={FadeIn.duration(200)}
            style={styles.badge}
          >
            <Text style={styles.badgeText}>{badge > 9 ? "9+" : badge}</Text>
          </Animated.View>
        )}
      </View>
      <Text
        style={[styles.label, isActive && styles.labelActive]}
        numberOfLines={1}
        // Capped, not uncapped like body text — this 10pt label lives in a
        // fixed-height slot (styles.tab) that can't grow with it. Without
        // a cap, large Dynamic Type both clips the label AND (since the
        // capsule was previously a frozen SCREEN_WIDTH*0.9 — see below)
        // could push tabs outside the bar entirely.
        maxFontSizeMultiplier={FontScale.chrome}
      >
        {item.label}
      </Text>
    </TouchableOpacity>
  );
}

type FloatingTabBarProps = BottomTabBarProps & {
  /** Per-route count pills, keyed by route name (e.g. { matches: 3 }). */
  badges?: Partial<Record<string, number>>;
};

// Lightly damped: the lens glides to the new tab and settles with the
// faintest give, the way iOS's own lens moves. Duration + dampingRatio
// rather than raw stiffness/mass so the feel is easy to reason about.
const INDICATOR_SPRING = { duration: 340, dampingRatio: 0.82 };

export function FloatingTabBar({
  state,
  navigation,
  badges,
}: FloatingTabBarProps) {
  const shell = useShell();

  const navAnimatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: shell.navTranslateY.value }],
    opacity: 1 - Math.min(1, shell.navTranslateY.value / 120),
  }));

  const isSponsor = shell.userType === "sponsor";
  const visibleItems = (REFERRALS_TAB_ENABLED ? REFERRALS_TAB_ITEMS : TAB_ITEMS)
    .filter(
      (item) =>
        (!item.sponsorOnly || isSponsor) &&
        // Applicants' Jobs tab is the marketplace, which ships with Premium.
        (item.name !== "jobs" || isSponsor || APPLICANT_MARKETPLACE_ENABLED),
    )
    .map((item) =>
      isSponsor && item.sponsorLabel ? { ...item, label: item.sponsorLabel } : item,
    );

  // LIVE width (rotation, Split View, Stage Manager all resize the window),
  // capped by capsuleWidthFor — see there.
  const { width: windowWidth } = useWindowDimensions();
  const capsuleWidth = capsuleWidthFor(windowWidth, visibleItems.length);

  const activeIndex = visibleItems.findIndex(
    (item) => state.routes[state.index]?.name === item.name,
  );

  // The lens. Tabs are equal slots, so where it goes follows from the row's
  // width alone — measured once per resize rather than per tab, which also
  // retires the old per-tab onLayout race (several tabs re-measuring in one
  // frame used to retarget the spring and read as jitter). The first
  // placement snaps; every later one glides.
  const [rowWidth, setRowWidth] = useState(0);
  const handleRowLayout = (e: LayoutChangeEvent) => {
    const w = e.nativeEvent.layout.width;
    setRowWidth((prev) => (Math.abs(prev - w) < 0.5 ? prev : w));
  };
  const lensX = useSharedValue(0);
  const lensWidth = useSharedValue(0);
  const lensVisible = useSharedValue(0);
  const placedRef = useRef(false);
  const lastRowWidthRef = useRef(0);

  useEffect(() => {
    const frame = lensFrame(rowWidth, visibleItems.length, activeIndex);
    if (!frame) {
      // A route with no tab button (e.g. the old Matches route, which
      // redirects): no lens rather than one stranded on the wrong tab.
      lensVisible.value = 0;
      return;
    }
    const resized = lastRowWidthRef.current !== rowWidth;
    lastRowWidthRef.current = rowWidth;
    lensVisible.value = 1;
    if (!placedRef.current || resized) {
      // First placement, or the window changed size: snap, don't slide
      // across the bar for a change the user didn't make.
      lensX.value = frame.x;
      lensWidth.value = frame.width;
      placedRef.current = true;
      return;
    }
    lensX.value = withSpring(frame.x, INDICATOR_SPRING);
    lensWidth.value = withSpring(frame.width, INDICATOR_SPRING);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeIndex, rowWidth, visibleItems.length]);

  const indicatorStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: lensX.value }],
    width: lensWidth.value,
    opacity: lensVisible.value,
  }));

  return (
    <Animated.View
      style={[styles.navContainer, navAnimatedStyle]}
      pointerEvents="box-none"
    >
      <View style={[styles.capsule, { width: capsuleWidth }]}>
        {/* The glass: system blur under a milky wash so type stays
            legible whatever scrolls beneath. Android gets the wash alone
            (no native blur) — still a light capsule, just opaque. */}
        {/* The blur carries the capsule's own radius: on iOS a
            UIVisualEffectView clipped only by its parent can paint a
            dark halo outside the rounded corners on re-layout (tab
            changes) — rounding the effect view itself keeps it inside. */}
        <BlurView
          intensity={38}
          tint="light"
          style={[StyleSheet.absoluteFill, styles.blur]}
        />
        <View style={styles.wash} pointerEvents="none" />
        <View style={styles.edgeLight} pointerEvents="none" />
        <View style={styles.row} onLayout={handleRowLayout}>
          <Animated.View
            style={[styles.indicator, indicatorStyle]}
            pointerEvents="none"
          />
          {visibleItems.map((item) => {
            const routeIndex = state.routes.findIndex(
              (r) => r.name === item.name,
            );
            const isActive = state.index === routeIndex;
            return (
              <TabItem
                key={item.name}
                item={item}
                isActive={isActive}
                badge={badges?.[item.name]}
                onPress={() => {
                  // Re-tapping the active tab is a no-op: nothing in the app
                  // listens for tabPress, and expo-router's stack would answer
                  // the event with a popToTop that no navigator handles.
                  if (isActive) return;
                  const route = state.routes[routeIndex];
                  const event = navigation.emit({
                    type: "tabPress",
                    target: route?.key,
                    canPreventDefault: true,
                  });
                  if (!event.defaultPrevented) {
                    navigation.navigate(item.name);
                  }
                }}
              />
            );
          })}
        </View>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  navContainer: {
    position: "absolute",
    bottom: 22,
    left: 0,
    right: 0,
    alignItems: "center",
  },
  capsule: {
    // width set inline above (live + capped) — see capsuleWidth.
    height: BAR_HEIGHT,
    borderRadius: BAR_HEIGHT / 2,
    overflow: "hidden",
    // A hairline edge and the light along the top do the floating — no
    // drop shadow. On iOS a shadow on a non-opaque view (the glass) is
    // computed from its contents' alpha every frame; with a BlurView
    // inside an overflow-hidden capsule it rendered as a smeared shadow
    // off to the side on tab changes.
    borderWidth: BAR_BORDER,
    borderColor: "rgba(10,10,10,0.1)",
  },
  blur: {
    borderRadius: BAR_HEIGHT / 2,
    overflow: "hidden",
  },
  // A faintly warm grey glass rather than a white one: the lens is white,
  // and white on white would vanish.
  wash: {
    ...StyleSheet.absoluteFill,
    backgroundColor:
      Platform.OS === "android"
        ? "rgba(240,240,236,0.94)"
        : "rgba(236,236,231,0.62)",
  },
  // The hairline of light along the top edge — what makes glass read as
  // glass rather than as a translucent sheet.
  edgeLight: {
    position: "absolute",
    top: 0,
    left: 12,
    right: 12,
    height: 1,
    backgroundColor: "rgba(255,255,255,0.85)",
  },
  row: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: ROW_PAD,
    position: "relative",
  },
  // Equal slots — every tab owns the same share of the row, which is what
  // lets the lens be one size everywhere (see lensFrame). The whole slot is
  // the touch target. `minWidth: 0` lets a long label at a large Dynamic
  // Type size ellipsize inside its slot instead of pushing its neighbours.
  tab: {
    flex: 1,
    minWidth: 0,
    height: INNER_HEIGHT,
    paddingHorizontal: 4,
    alignItems: "center",
    justifyContent: "center",
    gap: 3,
  },
  // The lens: a solid white pill (opaque, so iOS draws its shadow from a
  // path instead of re-deriving it from alpha every frame) that glides
  // between slots. Height and top come from the geometry constants above;
  // left/width are animated (lensX/lensWidth).
  indicator: {
    position: "absolute",
    top: LENS_MARGIN,
    left: 0,
    height: LENS_HEIGHT,
    borderRadius: LENS_HEIGHT / 2,
    backgroundColor: Colors.paper,
    shadowColor: Colors.ink,
    shadowOpacity: 0.12,
    shadowRadius: 5,
    shadowOffset: { width: 0, height: 2 },
    elevation: 2,
  },
  label: {
    fontSize: 10,
    fontFamily: Fonts.sansSemiBold,
    letterSpacing: 0.2,
    color: Colors.body,
  },
  labelActive: {
    color: Colors.ink,
    fontFamily: Fonts.sansBold,
  },
  badge: {
    position: "absolute",
    top: -7,
    right: -11,
    minWidth: 17,
    height: 17,
    paddingHorizontal: 5,
    borderRadius: 9,
    backgroundColor: Colors.ink,
    alignItems: "center",
    justifyContent: "center",
    zIndex: 2,
  },
  badgeText: {
    fontSize: 10,
    fontFamily: Fonts.sansBold,
    color: Colors.paper,
    letterSpacing: -0.2,
    includeFontPadding: false,
  },
});
