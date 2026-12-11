import { ChevronRight, X } from "@/components/ui/icons";
import { StatusChip } from "@/components/ui/StatusChip";
import { BlurView } from "expo-blur";
import React from "react";
import {
    ActivityIndicator,
    useWindowDimensions,
    Image,
    StyleSheet,
    Text,
    TouchableOpacity,
    View,
} from "react-native";
import {
    DismissibleSheet,
    SheetScrollView,
} from "../ui/DismissibleSheet";
import { jobsModalStyles } from "./jobsModalStyles";
import { sheetColumn, sheetMaxHeight } from "@/lib/responsive";
import { Applicant } from "./jobTransforms";
import { Colors, Fonts } from "@/constants/theme";

interface TopApplicantsModalProps {
  applicants: Applicant[];
  isLoading: boolean;
  error: string | null;
  onSelectApplicant: (applicant: Applicant) => void;
  onClose: () => void;
}

/**
 * Top Applicants list for a sponsored job — each row opens the applicant
 * detail sheet. Extracted from JobsView; the applicants fetch and the
 * detail-sheet hand-off stay owned by the caller.
 */
export function TopApplicantsModal({
  applicants,
  isLoading,
  error,
  onSelectApplicant,
  onClose,
}: TopApplicantsModalProps) {
  const { height: windowHeight } = useWindowDimensions();
  return (
    <View style={jobsModalStyles.modalOverlay}>
      <TouchableOpacity
        style={StyleSheet.absoluteFill}
        activeOpacity={1}
        onPress={onClose}
      >
        <BlurView intensity={30} style={StyleSheet.absoluteFill} tint="dark" />
      </TouchableOpacity>

      <DismissibleSheet
        scrollDismiss
        onDismiss={onClose}
        style={[
          jobsModalStyles.modalContent,
          // Absolute px — a % maxHeight resolves against the sheet's
          // content-sized gesture-root wrapper and mis-measures.
          sheetColumn,
          { maxHeight: sheetMaxHeight(windowHeight, 0.6) },
        ]}
      >
        <View style={jobsModalStyles.modalHeader}>
          <Text style={jobsModalStyles.modalMainTitle}>Top Applicants</Text>
          <TouchableOpacity
            onPress={onClose}
            style={jobsModalStyles.closeButton}
            accessibilityRole="button"
            accessibilityLabel="Close"
          >
            <X color={Colors.ink} size={24} />
          </TouchableOpacity>
        </View>

        <SheetScrollView
          contentContainerStyle={{ paddingBottom: 20 }}
          showsVerticalScrollIndicator={false}
        >
          {isLoading ? (
            <View style={{ padding: 40, alignItems: "center" }}>
              <ActivityIndicator size="small" color={Colors.ink} />
              <Text
                style={{
                  marginTop: 12,
                  color: Colors.muted,
                  fontSize: 13,
                  fontFamily: Fonts.sansSemiBold,
                }}
              >
                Loading applicants…
              </Text>
            </View>
          ) : error ? (
            <View style={{ padding: 20, alignItems: "center" }}>
              <Text
                style={{
                  textAlign: "center",
                  color: Colors.danger,
                  fontSize: 14,
                  fontFamily: Fonts.sansSemiBold,
                }}
              >
                {error}
              </Text>
            </View>
          ) : applicants.length === 0 ? (
            <View style={{ padding: 20, alignItems: "center" }}>
              <Text style={{ textAlign: "center", color: Colors.muted, fontFamily: Fonts.sans, fontSize: 16 }}>
                No applicants yet.
              </Text>
            </View>
          ) : (
            applicants.map((applicant, i) => (
              // Entire row is the tap target — opens the applicant
              // profile detail modal. Larger hit area than just the
              // chevron, and matches MatchesView's "tap the card"
              // affordance for consistency.
              <TouchableOpacity
                key={applicant.id || i}
                style={styles.applicantRow}
                activeOpacity={0.7}
                onPress={() => onSelectApplicant(applicant)}
              >
                {applicant.image ? (
                  <Image
                    source={{ uri: applicant.image }}
                    style={styles.applicantAvatar}
                  />
                ) : (
                  <View
                    style={[
                      styles.applicantAvatar,
                      {
                        borderWidth: 1,
                        borderColor: Colors.border,
                        alignItems: "center",
                        justifyContent: "center",
                      },
                    ]}
                  >
                    <Text
                      style={{
                        fontFamily: Fonts.serif,
                        fontSize: 18,
                        color: Colors.muted,
                      }}
                    >
                      {(applicant.name || "?")[0].toUpperCase()}
                    </Text>
                  </View>
                )}
                <View style={{ flex: 1 }}>
                  <Text style={styles.applicantName}>{applicant.name}</Text>
                  <Text style={styles.applicantRole}>
                    {applicant.company
                      ? `${applicant.role} · ${applicant.company}`
                      : applicant.role}
                  </Text>
                </View>
                {/* "Matched" status tag — a sibling of the info column
                    so the row's alignItems:"center" keeps it vertically
                    centered against the avatar, not pinned to the name. */}
                {applicant.status === "MATCHED" && (
                  <StatusChip label="Matched" tone="active" />
                )}
                {/* Chevron now a visual affordance only — the entire
                    row above handles the tap. */}
                <View style={styles.messageApplicantBtn}>
                  <ChevronRight color={Colors.paper} size={18} strokeWidth={2.5} />
                </View>
              </TouchableOpacity>
            ))
          )}
        </SheetScrollView>
      </DismissibleSheet>
    </View>
  );
}

const styles = StyleSheet.create({
  applicantRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 16,
    borderBottomWidth: 1,
    borderBottomColor: Colors.surface,
  },
  applicantAvatar: {
    width: 48,
    height: 48,
    borderRadius: 12,
    backgroundColor: Colors.surface,
  },
  applicantName: { fontSize: 16, fontFamily: Fonts.sansBold, color: Colors.ink },
  applicantRole: { fontFamily: Fonts.sans, fontSize: 13, color: Colors.body, marginTop: 2 },
  messageApplicantBtn: {
    backgroundColor: Colors.ink,
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: "center",
    justifyContent: "center",
  },
});
