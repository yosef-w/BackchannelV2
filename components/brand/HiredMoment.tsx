// "You're hired." The one full-screen door moment inside the app: the
// door opens large on ink, the way the app itself opens. Shown after an
// applicant checks in a referral as Hired (ApplicantCheckInModal), hosted
// globally in app/_layout.tsx.

import React, { useEffect } from "react";
import { Modal, StatusBar, StyleSheet, Text, View } from "react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withTiming,
} from "react-native-reanimated";
import { PressableScale } from "@/components/ui/PressableScale";
import { LAUNCH_INK, LAUNCH_IVORY } from "@/components/cinema/LaunchDoor";
import { Colors, Fonts } from "@/constants/theme";
import { useBrandMoments, type HiredInfo } from "@/lib/brandMoments";
import { DoorMark } from "./DoorMark";

const settle = Easing.bezier(0.22, 1, 0.36, 1);

function useRise(delay: number) {
  const p = useSharedValue(0);
  useEffect(() => {
    p.set(withDelay(delay, withTiming(1, { duration: 560, easing: settle })));
  }, [p, delay]);
  return useAnimatedStyle(() => ({
    opacity: p.value,
    transform: [{ translateY: (1 - p.value) * 16 }],
  }));
}

/** "Product Designer at Northwind." — whatever parts we have. */
export function hiredLine(info: HiredInfo): string | null {
  const role = info.role?.trim();
  const company = info.company?.trim();
  if (role && company) return `${role} at ${company}.`;
  if (role) return `${role}.`;
  if (company) return `At ${company}.`;
  return null;
}

function Scene({ info, onDone }: { info: HiredInfo; onDone: () => void }) {
  const markIn = useRise(0);
  const title = useRise(1250);
  const sub = useRise(1360);
  const action = useRise(1500);
  const line = hiredLine(info);
  const sponsor = info.sponsorFirstName?.trim();

  return (
    <View style={styles.fill}>
      <StatusBar barStyle="light-content" />
      <View style={styles.center}>
        <Animated.View style={markIn}>
          <DoorMark size={124} color={LAUNCH_IVORY} mode="swing" delayMs={550} />
        </Animated.View>
        <Animated.Text style={[styles.title, title]} accessibilityRole="header">
          You&apos;re hired.
        </Animated.Text>
        <Animated.View style={sub}>
          {line ? <Text style={styles.sub}>{line}</Text> : null}
          {sponsor ? (
            <Text style={styles.sub}>
              {sponsor}&apos;s referral got you in. We&apos;ve let them know.
            </Text>
          ) : null}
        </Animated.View>
      </View>
      <Animated.View style={[styles.footer, action]}>
        <PressableScale
          pressedScale={0.97}
          onPress={onDone}
          style={styles.button}
          accessibilityRole="button"
        >
          <Text style={styles.buttonText}>Done</Text>
        </PressableScale>
      </Animated.View>
    </View>
  );
}

export function HiredMomentHost() {
  const hired = useBrandMoments((s) => s.hired);
  const dismiss = useBrandMoments((s) => s.dismissHired);
  return (
    <Modal visible={!!hired} animationType="fade" statusBarTranslucent onRequestClose={dismiss}>
      {hired && <Scene info={hired} onDone={dismiss} />}
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: {
    flex: 1,
    backgroundColor: LAUNCH_INK,
  },
  center: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 30,
  },
  title: {
    marginTop: 48,
    fontFamily: Fonts.serif,
    fontSize: 48,
    lineHeight: 52,
    letterSpacing: -0.6,
    color: LAUNCH_IVORY,
    textAlign: "center",
  },
  sub: {
    marginTop: 12,
    fontFamily: Fonts.sansLight,
    fontSize: 16.5,
    lineHeight: 25,
    color: Colors.mutedOnInk,
    textAlign: "center",
  },
  footer: {
    paddingHorizontal: 24,
    paddingBottom: 56,
  },
  button: {
    height: 54,
    borderRadius: 27,
    backgroundColor: LAUNCH_IVORY,
    alignItems: "center",
    justifyContent: "center",
  },
  buttonText: {
    fontFamily: Fonts.sansSemiBold,
    fontSize: 16,
    color: LAUNCH_INK,
  },
});
