// RoleSheet — the one bottom-sheet shell every My Roles sheet uses
// (sponsor, review, menu, stop): dark blur behind, swipe or tap outside to
// close, keyboard-aware. One shell so the four read as one family.

import { BlurView } from "expo-blur";
import React from "react";
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  StyleSheet,
  TouchableOpacity,
  useWindowDimensions,
  type ViewStyle,
} from "react-native";
import { DismissibleSheet } from "@/components/ui/DismissibleSheet";
import { Colors, Radii } from "@/constants/theme";
import { sheetColumn, sheetMaxHeight } from "@/lib/responsive";

export function RoleSheet({
  visible,
  onClose,
  children,
  heightFraction = 0.88,
  scrollDismiss = false,
  fixedHeight = false,
  avoidKeyboard = true,
  fitsScreen = false,
  locked = false,
  height: exactHeight,
  style,
}: {
  visible: boolean;
  onClose: () => void;
  children: React.ReactNode;
  heightFraction?: number;
  /** Pass true when the sheet's content is a SheetScrollView. */
  scrollDismiss?: boolean;
  /** Fixed at the fraction instead of sizing to content. Required for a
   * sheet whose content arrives after it opens (a fetched list): a
   * content-sized sheet with only a maxHeight wedges at its first size and
   * clips what loads into it. */
  fixedHeight?: boolean;
  /** False for a sheet with no text fields: a keyboard left up from the
   * screen behind would otherwise squeeze the overlay and clip the sheet. */
  avoidKeyboard?: boolean;
  /** See DismissibleSheet: the scrolling body gives way to the keyboard. */
  fitsScreen?: boolean;
  /** See DismissibleSheet: can't be dragged away while sending. */
  locked?: boolean;
  /** An exact height, computed by the sheet from its own measured content
   * (capped by the caller). Wins over fixedHeight / heightFraction. */
  height?: number;
  style?: ViewStyle;
}) {
  const { height } = useWindowDimensions();
  return (
    <Modal visible={visible} transparent animationType="none" onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={styles.overlay}
        behavior={avoidKeyboard ? (Platform.OS === "ios" ? "padding" : "height") : undefined}
        enabled={avoidKeyboard}
      >
        <TouchableOpacity
          style={StyleSheet.absoluteFill}
          activeOpacity={1}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Close"
        >
          <BlurView intensity={60} style={StyleSheet.absoluteFill} tint="dark" />
        </TouchableOpacity>
        <DismissibleSheet
          onDismiss={onClose}
          scrollDismiss={scrollDismiss}
          fitsScreen={fitsScreen}
          locked={locked}
          style={[
            styles.sheet,
            sheetColumn,
            exactHeight !== undefined
              ? { height: Math.min(exactHeight, sheetMaxHeight(height, heightFraction)) }
              : fixedHeight
                ? { height: sheetMaxHeight(height, heightFraction) }
                : { maxHeight: sheetMaxHeight(height, heightFraction) },
            ...(style ? [style] : []),
          ]}
        >
          {children}
        </DismissibleSheet>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: "flex-end" },
  sheet: {
    backgroundColor: Colors.paper,
    borderTopLeftRadius: Radii.xl,
    borderTopRightRadius: Radii.xl,
    paddingTop: 12,
    paddingHorizontal: 24,
    paddingBottom: 36,
  },
});
