// The welcome screen: what a signed-out person lands on.
//
// Redesigned 2026-12-11 to continue the launch door film instead of
// starting over after it: on a cold start the film floods white out of
// the logo's doorway and glides the logo into this screen's header
// (components/cinema/LaunchDoor.tsx). This screen publishes where its
// header logo sits (lib/launchIntro.ts → welcomeHeader) so the film can
// land on exactly those pixels, then the copy and buttons rise in once
// the film has cleared. The name therefore appears once, as the real
// logo; the old typed "BackChannel." and the drifting ghost cards are gone.
//
// One ink shape on the surface (the main button); sign-in is a quiet link.

import React, { useCallback, useEffect, useRef } from "react";
import { ScrollView, StatusBar, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { BackChannelLogo } from "@/assets/brand/BackChannelLogo";
import { LOGO_HEADER_SIZE, LOGO_HEADER_TOP } from "@/components/brand/LogoHeader";
import { PressableScale } from "@/components/ui/PressableScale";
import { Colors, Fonts } from "@/constants/theme";
import { useLaunchIntro } from "@/lib/launchIntro";
import { useRouteFocused } from "@/lib/useRouteFocused";


const RISE = 16;
const STAGGER_MS = 90;
const RISE_MS = 560;
const settle = Easing.bezier(0.22, 1, 0.36, 1);

interface SplashScreenProps {
  onGetStarted: () => void;
  /**
   * Direct entry to sign-in, skipping role selection and the onboarding
   * slides entirely. Without this, a returning user had no way back to
   * login short of walking the full new-user funnel.
   */
  onSignIn: () => void;
  /**
   * True once auth has loaded and this screen is the one the launch will
   * stay on (signed out). Only then does it offer its header to the film:
   * a signed-in launch is about to be redirected to Home, and the film
   * must lift away over that instead.
   */
  holdsLaunch?: boolean;
  /** Still finding out whether someone is signed in: no buttons yet. */
  checking?: boolean;
}

function useRise(on: boolean, index: number) {
  const p = useSharedValue(0);
  useEffect(() => {
    if (!on) return;
    p.set(withDelay(index * STAGGER_MS, withTiming(1, { duration: RISE_MS, easing: settle })));
  }, [on, index, p]);
  return p;
}

function Rise({ p, children, style }: { p: SharedValue<number>; children: React.ReactNode; style?: object }) {
  const anim = useAnimatedStyle(() => ({
    opacity: p.value,
    transform: [{ translateY: (1 - p.value) * RISE }],
  }));
  return <Animated.View style={[style, anim]}>{children}</Animated.View>;
}

export const SplashScreen = ({ onGetStarted, onSignIn, holdsLaunch = false, checking = false }: SplashScreenProps) => {
  const insets = useSafeAreaInsets();
  const isFocused = useRouteFocused();
  // On a cold start this screen mounts UNDER the launch film. The copy
  // waits for it to clear, so it rises in when it can actually be seen.
  const introDone = useLaunchIntro((s) => s.done);
  const setWelcomeHeader = useLaunchIntro((s) => s.setWelcomeHeader);

  const headerRef = useRef<View>(null);
  const offerHeader = useCallback(() => {
    if (!holdsLaunch || !isFocused || useLaunchIntro.getState().done) return;
    headerRef.current?.measureInWindow((x, y, w, h) => {
      if (w > 0 && h > 0) setWelcomeHeader({ x, y, w, h });
    });
  }, [holdsLaunch, isFocused, setWelcomeHeader]);

  useEffect(() => {
    offerHeader();
    if (!holdsLaunch || !isFocused) setWelcomeHeader(null);
  }, [offerHeader, holdsLaunch, isFocused, setWelcomeHeader]);
  useEffect(() => () => setWelcomeHeader(null), [setWelcomeHeader]);

  const headline = useRise(introDone, 0);
  const subline = useRise(introDone, 1);
  const primary = useRise(introDone && !checking, 2);
  const secondary = useRise(introDone && !checking, 3);

  return (
    <View style={[styles.container, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
      <StatusBar barStyle="dark-content" />

      <View ref={headerRef} onLayout={offerHeader} style={styles.header} collapsable={false}>
        <BackChannelLogo size={LOGO_HEADER_SIZE} color={Colors.ink} />
      </View>

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={styles.body}
        showsVerticalScrollIndicator={false}
        alwaysBounceVertical={false}
      >
        <Rise p={headline}>
          <Text style={styles.headline} accessibilityRole="header">
            Get referred.{"\n"}Get hired.{"\n"}
            <Text style={styles.headlineAccent}>Get ahead.</Text>
          </Text>
        </Rise>
        <Rise p={subline}>
          <Text style={styles.subline}>
            People inside the companies you want vouch for you, directly. No cold applications.
          </Text>
        </Rise>
      </ScrollView>

      <View
        style={styles.footer}
        pointerEvents={checking ? "none" : "auto"}
        accessibilityElementsHidden={checking}
        importantForAccessibility={checking ? "no-hide-descendants" : "auto"}
      >
        <Rise p={primary}>
          <PressableScale
            pressedScale={0.97}
            onPress={onGetStarted}
            style={styles.button}
            accessibilityRole="button"
          >
            <Text style={styles.buttonText}>Get connected</Text>
          </PressableScale>
        </Rise>
        <Rise p={secondary}>
          <TouchableOpacity
            activeOpacity={0.7}
            onPress={onSignIn}
            style={styles.signInLink}
            accessibilityRole="button"
            accessibilityLabel="Already have an account? Sign in"
          >
            <Text style={styles.signInLinkText}>
              Already have an account?{" "}
              <Text style={styles.signInLinkHighlight}>Sign in</Text>
            </Text>
          </TouchableOpacity>
        </Rise>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.paper,
  },
  // Same spot as LogoHeader on the account screens, so the logo stays
  // put between them; the launch film lands on whatever this measures.
  header: {
    alignSelf: "center",
    marginTop: LOGO_HEADER_TOP,
  },
  scroll: { flex: 1 },
  body: {
    flexGrow: 1,
    justifyContent: "center",
    paddingHorizontal: 30,
    paddingBottom: 24,
  },
  headline: {
    fontFamily: Fonts.serif,
    fontSize: 46,
    lineHeight: 49,
    letterSpacing: -0.6,
    color: Colors.ink,
    // iOS clips a Text to its measured width; the italic line can render
    // a hair wider than measured.
    paddingRight: 8,
  },
  headlineAccent: {
    fontFamily: Fonts.serifItalic,
    color: Colors.muted,
  },
  subline: {
    marginTop: 20,
    fontFamily: Fonts.sans,
    fontSize: 16.5,
    lineHeight: 25,
    color: Colors.body,
    maxWidth: 340,
  },
  footer: {
    paddingHorizontal: 24,
    paddingBottom: 12,
    gap: 8,
  },
  button: {
    height: 54,
    borderRadius: 27,
    backgroundColor: Colors.ink,
    justifyContent: "center",
    alignItems: "center",
  },
  buttonText: {
    fontFamily: Fonts.sansSemiBold,
    fontSize: 16,
    color: Colors.paper,
    paddingHorizontal: 8,
  },
  signInLink: {
    minHeight: 44,
    justifyContent: "center",
    alignItems: "center",
  },
  // Padding on the Text itself: the bold nested "Sign in" measures a hair
  // narrower than it renders, and iOS would shave its last glyph.
  signInLinkText: {
    fontFamily: Fonts.sans,
    fontSize: 15,
    color: Colors.muted,
    textAlign: "center",
    paddingHorizontal: 6,
  },
  signInLinkHighlight: {
    fontFamily: Fonts.sansBold,
    color: Colors.ink,
  },
});
