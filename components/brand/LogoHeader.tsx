// The welcome screen's logo header, for the account screens around it
// (sign-in, verify email, reset password). Same spot and size as
// SplashScreen's, so the logo never moves from one to the next.

import React from "react";
import { StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { BackChannelLogo } from "@/assets/brand/BackChannelLogo";
import { Colors } from "@/constants/theme";

/** Below the safe-area top, in points. */
export const LOGO_HEADER_TOP = 40;
/** Lockup width 150pt; BackChannelLogo's `size` is its height. */
export const LOGO_HEADER_SIZE = 150 / 5.01407;
/** Space content should leave above itself to clear the header. */
export const LOGO_HEADER_CLEARANCE = LOGO_HEADER_TOP + LOGO_HEADER_SIZE + 18;

/** Absolutely positioned: render it as a direct child of a full-screen view. */
export function LogoHeader() {
  const insets = useSafeAreaInsets();
  return (
    <View
      pointerEvents="none"
      style={[styles.wrap, { top: insets.top + LOGO_HEADER_TOP }]}
    >
      <BackChannelLogo size={LOGO_HEADER_SIZE} color={Colors.ink} />
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: "absolute",
    left: 0,
    right: 0,
    alignItems: "center",
    zIndex: 1,
  },
});
