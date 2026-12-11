import React from "react";
import { ViewStyle } from "react-native";
import { Colors } from "@/constants/theme";
import { InitialTile } from "./InitialTile";
import { avatarGradient, personInitials } from "./avatarGradient";

/**
 * Renders a person's avatar photo, falling back to the name's muted
 * gradient with white serif initials (avatarGradient) when there's no
 * photo or it fails to load. Passing `backgroundColor` opts back into a
 * flat tile with one initial. Mirrors
 * CompanyLogo's API so the two can sit side by side in the same list
 * (e.g. Matches rows, which show either a person or a company as the
 * leading element depending on row type) without visually clashing —
 * both are variant wrappers around the shared InitialTile implementation.
 *
 * Usage:
 *   <Avatar photoUrl={applicant.image} name={applicant.name} size={52} />
 */
export interface AvatarProps {
  photoUrl?: string | null;
  /** Full name or first name — the first character becomes the fallback initial. */
  name?: string | null;
  /** Square edge length in pixels. */
  size: number;
  /** Corner radius. Defaults to ~30% of `size` (soft-square, matching the app's card language). Pass `size / 2` for a circle. */
  borderRadius?: number;
  backgroundColor?: string;
  textColor?: string;
  initialFontSize?: number;
  style?: ViewStyle;
}

export function Avatar({
  photoUrl,
  name,
  size,
  borderRadius,
  backgroundColor,
  textColor = Colors.paper,
  initialFontSize,
  style,
}: AvatarProps) {
  const flat = backgroundColor != null;
  return (
    <InitialTile
      imageUrl={photoUrl}
      name={name}
      size={size}
      borderRadius={borderRadius ?? Math.round(size * 0.3)}
      backgroundColor={backgroundColor ?? Colors.ink}
      gradient={flat ? undefined : avatarGradient(name)}
      initials={flat ? undefined : personInitials(name)}
      textColor={textColor}
      initialFontSize={initialFontSize ?? Math.round(size * (flat ? 0.4 : 0.36))}
      style={style}
      resizeMode="cover"
    />
  );
}
