import { Image } from "expo-image";
import React, { useEffect, useState } from "react";
import { StyleSheet, Text, View, ViewStyle } from "react-native";
import Svg, { Defs, LinearGradient, Rect, Stop } from "react-native-svg";
import { Colors, Fonts } from "@/constants/theme";

/**
 * Shared image-with-initial-fallback tile — the implementation behind both
 * `Avatar` (people) and `CompanyLogo` (companies). Those two components
 * used to be independent, ~90%-identical copies of this same logic (audit
 * flagged them as a fork that would keep drifting); they're now thin
 * variant wrappers around this one implementation. Don't import this
 * directly from feature code — use `Avatar`/`CompanyLogo`, which pick the
 * right per-variant defaults (corner radius fraction, initial size
 * fraction, resize mode, placeholder-URL filtering).
 */
export interface InitialTileProps {
  imageUrl?: string | null;
  /** Full/first name or company name — the first character becomes the fallback initial. */
  name?: string | null;
  /** Square edge length in pixels. */
  size: number;
  /** Corner radius. Pass `size / 2` for a circle. */
  borderRadius: number;
  backgroundColor?: string;
  textColor?: string;
  initialFontSize: number;
  style?: ViewStyle;
  resizeMode: "cover" | "contain";
  /** Treat this URL as missing (renders the initial instead). Used by the
   * company variant to filter legacy Unsplash placeholder URLs. */
  isPlaceholderUrl?: (url: string) => boolean;
  /** People's fallback: a two-tone 135° gradient behind serif initials
   * (avatarGradient). Overrides backgroundColor when there's no image. */
  gradient?: readonly [string, string];
  /** Fallback text instead of the first character (e.g. two initials). */
  initials?: string;
}

export function InitialTile({
  imageUrl,
  name,
  size,
  borderRadius,
  backgroundColor = Colors.ink,
  textColor = Colors.paper,
  initialFontSize,
  style,
  resizeMode,
  isPlaceholderUrl,
  gradient,
  initials,
}: InitialTileProps) {
  const trimmedUrl = (imageUrl || "").trim();
  const usableUrl =
    trimmedUrl && !isPlaceholderUrl?.(trimmedUrl) ? trimmedUrl : "";

  const [imgFailed, setImgFailed] = useState(false);

  // Reset failure state when the URL changes (e.g. card recycled in a list).
  useEffect(() => {
    setImgFailed(false);
  }, [usableUrl]);

  const initial =
    initials || (name || "?").trim().charAt(0).toUpperCase() || "?";
  const showImage = !!usableUrl && !imgFailed;

  const containerStyle: ViewStyle = {
    width: size,
    height: size,
    borderRadius,
    overflow: "hidden",
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: showImage ? Colors.surface : gradient ? gradient[0] : backgroundColor,
  };

  return (
    <View style={[containerStyle, style]}>
      {showImage ? (
        <Image
          source={{ uri: usableUrl }}
          style={{ width: size, height: size }}
          contentFit={resizeMode}
          cachePolicy="memory-disk"
          transition={150}
          onError={() => setImgFailed(true)}
        />
      ) : gradient ? (
        <>
          <Svg style={StyleSheet.absoluteFill} width="100%" height="100%">
            <Defs>
              <LinearGradient id={`avatar-${gradient[0]}`} x1="0" y1="0" x2="1" y2="1">
                <Stop offset="0" stopColor={gradient[0]} />
                <Stop offset="1" stopColor={gradient[1]} />
              </LinearGradient>
            </Defs>
            <Rect x="0" y="0" width="100%" height="100%" fill={`url(#avatar-${gradient[0]})`} />
          </Svg>
          <Text
            style={[styles.initialSerif, { fontSize: initialFontSize, color: Colors.paper }]}
            maxFontSizeMultiplier={1}
            allowFontScaling={false}
          >
            {initial}
          </Text>
        </>
      ) : (
        <Text style={[styles.initial, { fontSize: initialFontSize, color: textColor }]}>
          {initial}
        </Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  initial: { fontFamily: Fonts.sansBold },
  initialSerif: { fontFamily: Fonts.serif, letterSpacing: 0.5 },
});
