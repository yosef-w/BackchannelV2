// QrCode — draws a QR code with react-native-svg (already in the binary),
// from the pure-JS encoder in ./qr. One <Path> for all dark modules, a
// 4-module quiet zone, ink on paper. Crisp at any size, no network.

import React, { useMemo } from "react";
import Svg, { Path, Rect } from "react-native-svg";
import { Colors } from "@/constants/theme";
import { encodeQr, qrPath } from "./qr";

const QUIET = 4;

export function QrCode({
  value,
  size,
  accessibilityLabel,
}: {
  value: string;
  size: number;
  accessibilityLabel: string;
}) {
  const { d, dim } = useMemo(() => {
    const qr = encodeQr(value, "M");
    return { d: qrPath(qr, QUIET), dim: qr.size + QUIET * 2 };
  }, [value]);
  // Whole points per module, so module edges land on pixel boundaries and
  // neighbouring modules never show antialiased hairline seams.
  const px = Math.max(dim, Math.floor(size / dim) * dim);
  return (
    <Svg
      width={px}
      height={px}
      viewBox={`0 0 ${dim} ${dim}`}
      accessible
      accessibilityRole="image"
      accessibilityLabel={accessibilityLabel}
      testID="link-qr"
    >
      <Rect x={0} y={0} width={dim} height={dim} fill={Colors.paper} />
      <Path d={d} fill={Colors.ink} />
    </Svg>
  );
}
