import { BlurView } from "expo-blur";
import { Briefcase, X } from "@/components/ui/icons";
import React from "react";
import {
  Modal,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from "react-native";
import {
  DismissibleSheet,
  SheetScrollView,
} from "../ui/DismissibleSheet";
import { Colors, Fonts, Radii, Type } from "@/constants/theme";
import { hitSlopTo44, sheetMaxHeight } from "@/lib/responsive";

interface JobDescriptionModalProps {
  visible: boolean;
  onClose: () => void;
  company: string;
  description: string;
}

/**
 * Render-only "About the Role" sheet. Extracted from HomeView verbatim —
 * showDescriptionModal stays in HomeView (opened from elsewhere in the
 * card UI), and company/description are derived from currentData in the
 * parent, which keeps its own currentData/fullProfileCache state since
 * both are read from many other places in HomeView.
 */
export function JobDescriptionModal({
  visible,
  onClose,
  company,
  description,
}: JobDescriptionModalProps) {
  const { height: windowHeight } = useWindowDimensions();
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <View style={{ flex: 1, justifyContent: "flex-end" }}>
        <TouchableOpacity
          style={StyleSheet.absoluteFill}
          activeOpacity={1}
          onPress={onClose}
        >
          <BlurView intensity={60} style={StyleSheet.absoluteFill} tint="dark" />
        </TouchableOpacity>

        <DismissibleSheet
          scrollDismiss
          onDismiss={onClose}
          style={{
            backgroundColor: Colors.paper,
            borderTopLeftRadius: Radii.xl,
            borderTopRightRadius: Radii.xl,
            paddingTop: 12,
            paddingBottom: 40,
            // Live window height — a % here resolves against
            // DismissibleSheet's content-sized gesture-root wrapper and
            // collapses; a frozen Dimensions.get() snapshot never
            // re-measures after a rotation or Stage Manager resize.
            maxHeight: sheetMaxHeight(windowHeight, 0.5),
          }}
        >
        {/* Header */}
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            paddingHorizontal: 28,
            marginBottom: 8,
          }}
        >
          <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
            <View
              style={{
                width: 40,
                height: 40,
                borderRadius: 12,
                backgroundColor: Colors.surface,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Briefcase color={Colors.ink} size={20} />
            </View>
            <View>
              <Text
                style={{
                  ...Type.heading,
                  color: Colors.ink,
                }}
              >
                About the Role
              </Text>
              <Text
                style={{
                  fontSize: 13,
                  fontFamily: Fonts.sansSemiBold,
                  color: Colors.muted,
                  marginTop: 2,
                }}
              >
                {company}
              </Text>
            </View>
          </View>
          <TouchableOpacity
            onPress={onClose}
            style={{
              width: 36,
              height: 36,
              backgroundColor: Colors.surface,
              borderRadius: 18,
              alignItems: "center",
              justifyContent: "center",
            }}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel="Close"
            hitSlop={hitSlopTo44(36, 36)}
          >
            <X color={Colors.body} size={18} />
          </TouchableOpacity>
        </View>

        {/* Divider */}
        <View
          style={{
            height: 1,
            backgroundColor: Colors.border,
            marginHorizontal: 28,
            marginVertical: 20,
          }}
        />

        {/* Content */}
        <SheetScrollView
          style={{ paddingHorizontal: 28, flexShrink: 1 }}
          contentContainerStyle={{ paddingBottom: 20 }}
        >
          <Text
            style={{
              fontSize: 16,
              lineHeight: 26,
              color: Colors.body,
              fontFamily: Fonts.sansMedium,
              letterSpacing: -0.2,
            }}
          >
            {description}
          </Text>
        </SheetScrollView>
        </DismissibleSheet>
      </View>
    </Modal>
  );
}
