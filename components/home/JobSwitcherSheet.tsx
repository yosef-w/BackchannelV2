import { BlurView } from "expo-blur";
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
import { sheetMaxHeight } from "@/lib/responsive";

interface SwitcherJob {
  jobId: string;
  title?: string;
  company?: string;
  likesCount?: number;
}

interface JobSwitcherSheetProps {
  visible: boolean;
  jobs: SwitcherJob[];
  activeJobId: string | null;
  onSwitch: (jobId: string) => void;
  onClose: () => void;
}

/**
 * Bottom sheet for a sponsor to pick which sponsored role the deck reviews
 * applicants for. Rows use the shared grouped-card language; the
 * pending-applicant count keeps the same pill shape on every row so the
 * eye can scan high/low counts easily — active counts are black/white,
 * zero is the same shape muted.
 */
export function JobSwitcherSheet({
  visible,
  jobs,
  activeJobId,
  onSwitch,
  onClose,
}: JobSwitcherSheetProps) {
  // LIVE window height — a module-level Dimensions.get() snapshot froze at
  // launch and cropped the sheet after a rotation or a shorter Stage
  // Manager window (never re-measured).
  const { height: windowHeight } = useWindowDimensions();
  return (
    <Modal visible={visible} transparent animationType="none" onRequestClose={onClose}>
      <View
        style={styles.overlay}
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
          style={[styles.sheet, { maxHeight: sheetMaxHeight(windowHeight, 0.7) }]}
        >
          <Text style={styles.title}>
            Switch <Text style={styles.titleEm}>roles.</Text>
          </Text>
          <Text style={styles.subtitle}>
            Pick which role to review applicants for. When you connect,
            it&apos;s for that role.
          </Text>

          <SheetScrollView style={{ marginTop: 8 }}>
            {jobs.map((job) => {
              const isActive = job.jobId === activeJobId;
              const count = job.likesCount ?? 0;
              return (
                <TouchableOpacity
                  key={job.jobId}
                  style={[styles.row, isActive && styles.rowActive]}
                  onPress={() => onSwitch(job.jobId)}
                  activeOpacity={0.7}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: isActive }}
                  accessibilityLabel={[
                    job.title || "Untitled role",
                    job.company,
                    count === 0 ? "No one waiting" : `${count} waiting`,
                  ]
                    .filter(Boolean)
                    .join(", ")}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={styles.rowTitle} numberOfLines={2}>
                      {job.title || "Untitled role"}
                    </Text>
                    {!!job.company && (
                      <Text style={styles.rowCompany} numberOfLines={1}>
                        {job.company}
                      </Text>
                    )}
                  </View>
                  {/* Pending interest in the serif stat-number voice —
                      the board cards' count language. */}
                  <View style={styles.countCol}>
                    <Text
                      style={[
                        styles.countNum,
                        count === 0 && styles.countNumMuted,
                      ]}
                    >
                      {count}
                    </Text>
                    <Text style={styles.countLabel}>
                      {count === 0 ? "QUIET" : "WAITING"}
                    </Text>
                  </View>
                </TouchableOpacity>
              );
            })}
          </SheetScrollView>
        </DismissibleSheet>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: "flex-end" },
  sheet: {
    backgroundColor: Colors.paper,
    borderTopLeftRadius: Radii.xl,
    borderTopRightRadius: Radii.xl,
    // Gripper hugs the sheet edge (PM: it floated too far down) —
    // 12 matches the sheets that already looked right.
    paddingTop: 12,
    paddingHorizontal: 28,
    paddingBottom: 40,
    // maxHeight is computed live (see sheetMaxHeight call at the call
    // site) — a % here would resolve against DismissibleSheet's
    // content-sized GestureHandlerRootView wrapper and collapse, same as
    // the reason it isn't a percentage; a static px would freeze across
    // rotation / Stage Manager resize.
  },
  title: {
    ...Type.heading,
    color: Colors.ink,
    marginTop: 4,
  },
  titleEm: {
    fontFamily: Fonts.serifItalic,
    color: Colors.muted,
  },
  subtitle: {
    fontSize: 14,
    fontFamily: Fonts.sansMedium,
    color: Colors.body,
    lineHeight: 20,
    marginTop: 6,
    marginBottom: 12,
  },
  // Bounded selection rows on paper — the SelectionCard language;
  // active flips the border ink.
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 14,
    paddingHorizontal: 15,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.paper,
    marginBottom: 8,
  },
  rowActive: {
    borderColor: Colors.ink,
    borderWidth: 1.5,
  },
  rowTitle: { fontSize: 15, fontFamily: Fonts.sansBold, color: Colors.ink },
  rowCompany: {
    fontSize: 12.5,
    fontFamily: Fonts.sansMedium,
    color: Colors.body,
    marginTop: 2,
  },
  countCol: { alignItems: "flex-end", minWidth: 42 },
  countNum: {
    fontFamily: Fonts.serif,
    fontSize: 20,
    lineHeight: 23,
    color: Colors.ink,
  },
  countNumMuted: { color: Colors.faint },
  countLabel: {
    fontSize: 7.5,
    fontFamily: Fonts.sansBold,
    letterSpacing: 1,
    color: Colors.faint,
    marginTop: 1,
  },
});
