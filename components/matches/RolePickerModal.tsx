import { formatServerDate } from "@/utils/serverTime";
import { ChevronRight, MessageCircle } from "@/components/ui/icons";
import React from "react";
import {
    Image,
    StyleSheet,
    Text,
    TouchableOpacity,
    useWindowDimensions,
    View,
} from "react-native";
import { BlurView } from "expo-blur";
import { CompanyLogo } from "../ui/CompanyLogo";
import {
    DismissibleSheet,
    SheetScrollView,
} from "../ui/DismissibleSheet";
import { canvasSheet, SheetCloseButton } from "./JobSheetKit";
import { Match } from "./matchesQueries";
import { Colors, Fonts, Radii, Type } from "@/constants/theme";
import { sheetMaxHeight } from "@/lib/responsive";

export interface RoleGroup {
  items: Match[];
  getMessageUserId: (m: Match) => string | undefined;
}

interface RolePickerModalProps {
  /** The grouped match card that was tapped, or null when closed. */
  roleGroup: RoleGroup | null;
  onClose: () => void;
  /** View this specific role's matched profile. */
  onSelectRole: (match: Match) => void;
  /** Message this specific role's counterpart. */
  onMessageRole: (match: Match) => void;
}

/**
 * Role picker — shown when a grouped match card (same person, multiple
 * roles) is tapped. Lets the user choose which role to view or message so
 * neither action silently defaults to the most-recent match.
 */
export function RolePickerModal({
  roleGroup,
  onClose,
  onSelectRole,
  onMessageRole,
}: RolePickerModalProps) {
  const { height } = useWindowDimensions();
  return (
    <View
      style={styles.modalOverlay}
    >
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
        style={[
          styles.modalContent,
          canvasSheet,
          { maxHeight: sheetMaxHeight(height, 0.88) },
        ]}
      >
        {roleGroup && (
          <>
            <SheetCloseButton onPress={onClose} />
            <View style={[styles.rolePickerHeader, { paddingRight: 36 }]}>
              {roleGroup.items[0].image ? (
                <Image
                  source={{ uri: roleGroup.items[0].image }}
                  style={styles.rolePickerAvatar}
                />
              ) : (
                <View
                  style={[
                    styles.rolePickerAvatar,
                    {
                      backgroundColor: Colors.ink,
                      alignItems: "center",
                      justifyContent: "center",
                    },
                  ]}
                >
                  <Text
                    style={{
                      fontSize: 20,
                      fontFamily: Fonts.sansBold,
                      color: Colors.paper,
                    }}
                  >
                    {(roleGroup.items[0].name || "?")[0].toUpperCase()}
                  </Text>
                </View>
              )}
              <View style={{ flex: 1, marginLeft: 14 }}>
                <Text style={styles.rolePickerName} numberOfLines={1}>
                  {roleGroup.items[0].name}
                </Text>
                <Text style={styles.rolePickerSub}>
                  Matched on {roleGroup.items.length} roles. Pick one to view
                  or message
                </Text>
              </View>
            </View>

            <SheetScrollView
              style={{
                marginTop: 8,
                borderTopWidth: 1,
                borderTopColor: Colors.border,
              }}
            >
              {roleGroup.items.map((m) => (
                <View key={m.id} style={styles.rolePickerRow}>
                  <TouchableOpacity
                    accessibilityRole="button"
                    style={styles.rolePickerRowMain}
                    activeOpacity={0.7}
                    onPress={() => onSelectRole(m)}
                  >
                    <CompanyLogo
                      logoUrl={m.companyLogoUrl}
                      name={m.company || m.appliedRole}
                      size={44}
                      borderRadius={14}
                      initialFontSize={18}
                    />
                    <View style={{ flex: 1, marginLeft: 12 }}>
                      <Text style={styles.rolePickerRole} numberOfLines={1}>
                        {m.appliedRole || "Role"}
                      </Text>
                      <Text style={styles.rolePickerMeta} numberOfLines={1}>
                        {[m.company, formatServerDate(m.date) && `Matched ${formatServerDate(m.date)}`]
                          .filter(Boolean)
                          .join(" · ")}
                      </Text>
                    </View>
                    <ChevronRight color={Colors.faint} size={18} strokeWidth={2.2} />
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.rolePickerMsgBtn}
                    activeOpacity={0.8}
                    onPress={() => onMessageRole(m)}
                    accessibilityRole="button"
                    accessibilityLabel={`Message ${m.name}`}
                  >
                    <MessageCircle color={Colors.ink} size={16} strokeWidth={2.5} />
                  </TouchableOpacity>
                </View>
              ))}
            </SheetScrollView>
          </>
        )}
      </DismissibleSheet>
    </View>
  );
}

const styles = StyleSheet.create({
  modalOverlay: { flex: 1, justifyContent: "flex-end" },
  modalContent: {
    backgroundColor: Colors.paper,
    borderTopLeftRadius: Radii.xl,
    borderTopRightRadius: Radii.xl,
    // Gripper hugs the sheet edge (PM: it floated too far down) —
    // 12 matches the sheets that already looked right.
    paddingTop: 12,
    paddingHorizontal: 28,
    paddingBottom: 40,
    // maxHeight (sheet sizes to its content; only grows to fill/scroll past
    // this cap) is applied inline above via sheetMaxHeight(), computed from
    // the live useWindowDimensions() height — not a frozen Dimensions.get
    // snapshot, so it stays correct across rotation / Split View / Stage
    // Manager resize.
  },
  rolePickerHeader: {
    flexDirection: "row",
    alignItems: "center",
    marginBottom: 8,
  },
  rolePickerAvatar: { width: 52, height: 52, borderRadius: 26 },
  rolePickerName: { fontFamily: Type.heading.fontFamily, fontSize: 20, color: Colors.ink },
  rolePickerSub: {
    fontFamily: Fonts.sans,
    fontSize: 13,
    color: Colors.body,
    marginTop: 3,
    lineHeight: 18,
  },
  // Flat rows between hairlines, the same Docket group language as the
  // Matches sections themselves; no card, no shadow.
  rolePickerRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  rolePickerRowMain: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
  },
  rolePickerRole: { fontSize: 15, fontFamily: Fonts.sansBold, color: Colors.ink },
  rolePickerMeta: { fontFamily: Fonts.sans, fontSize: 13, color: Colors.muted, marginTop: 2 },
  // Outline, not filled: one filled ink action per surface, and this
  // sheet has a row of them.
  rolePickerMsgBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: Colors.paper,
    borderWidth: 1.5,
    borderColor: Colors.ink,
    alignItems: "center",
    justifyContent: "center",
    marginLeft: 12,
  },
});
