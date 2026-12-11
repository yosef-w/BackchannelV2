// PressableScale — the marketing site's press feedback, ported.
//
// The site's cards and primary buttons shrink slightly on press
// (`:active { transform: scale(0.98) }`) instead of dimming. Most of the
// app uses TouchableOpacity's opacity dim, which is fine for utility
// chrome — this component exists for HERO moments (role cards, primary
// pills) where the tactile scale reads as more deliberate. Not a
// wholesale TouchableOpacity replacement; use sparingly.
//
// Springs (2026-12): a firm spring in, a slightly livelier one out, so a
// release settles with a hint of give instead of a linear ease — the press
// the decision pills and the Home card share. Reduce Motion keeps the
// plain timing curve (no overshoot).

import React from "react";
import { Pressable, type PressableProps, type ViewStyle, type StyleProp } from "react-native";
import Animated, {
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";

const SPRING_IN = { damping: 22, stiffness: 420, mass: 0.6 };
const SPRING_OUT = { damping: 13, stiffness: 300, mass: 0.6 };

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

interface PressableScaleProps extends PressableProps {
  /** Scale while pressed. Site uses 0.98 for cards, 0.96 for small pills. */
  pressedScale?: number;
  style?: StyleProp<ViewStyle>;
  children?: React.ReactNode;
}

export function PressableScale({
  pressedScale = 0.98,
  style,
  children,
  onPressIn,
  onPressOut,
  ...rest
}: PressableScaleProps) {
  const scale = useSharedValue(1);
  const reduceMotion = useReducedMotion();

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
  }));

  return (
    <AnimatedPressable
      {...rest}
      style={[style, animatedStyle]}
      onPressIn={(e) => {
        scale.value = reduceMotion
          ? withTiming(pressedScale, { duration: 90 })
          : withSpring(pressedScale, SPRING_IN);
        onPressIn?.(e);
      }}
      onPressOut={(e) => {
        scale.value = reduceMotion
          ? withTiming(1, { duration: 140 })
          : withSpring(1, SPRING_OUT);
        onPressOut?.(e);
      }}
    >
      {children}
    </AnimatedPressable>
  );
}
