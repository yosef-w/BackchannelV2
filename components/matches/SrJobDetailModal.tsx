import { formatPay } from "@/utils/pay";
import { AlertTriangle, ChevronLeft } from "@/components/ui/icons";
import { BlurView } from "expo-blur";
import React from "react";
import {
    StyleSheet,
    Text,
    TouchableOpacity,
    View,
} from "react-native";
import {
    DismissibleSheet,
    SheetScrollView,
} from "../ui/DismissibleSheet";
import {
    BarFooter,
    canvasSheet,
    PosterHero,
    ReadMoreText,
    SectionCard,
    SkeletonCard,
    SkillChips,
    StatStrip,
} from "./JobSheetKit";
import { formatExperienceLevel } from "../jobs/jobTransforms";
import { parseSkillsField } from "./matchesQueries";
import { modalStyles, useModalSizing } from "./sharedModalStyles";

import type { SilverJobDetail } from "@/lib/api";
import { parseEmploymentType } from "@/types/jobs";
import { Colors, Fonts } from "@/constants/theme";

interface SrJobDetailModalProps {
  visible: boolean;
  loading: boolean;
  error: string | null;
  /** The prefetched/fetched silver job, or null before it loads. */
  detail: SilverJobDetail | null;
  onBack: () => void;
}

/**
 * Full role detail for the job a sponsor-request references — reached by
 * tapping "Tap to review this role" on the sponsor-request overview step.
 * Gallery layout, but a DRILL-IN, not a destination: the viewer is the
 * would-be insider themself, so there's no host card, and the pinned
 * action is the way back to the request.
 */
export function SrJobDetailModal({
  visible: _visible,
  loading,
  error,
  detail,
  onBack,
}: SrJobDetailModalProps) {
  const sizing = useModalSizing();
  const stats: { label: string; value: string }[] = [];
  if (detail) {
    const pay = formatPay(
      detail.SALARY_ANNUAL_MIN,
      detail.SALARY_ANNUAL_MAX,
      detail.SALARY_CURRENCY,
    );
    if (pay) stats.push({ label: "Salary", value: pay });
    const level = formatExperienceLevel(detail.EXPERIENCE_LEVEL);
    if (level) stats.push({ label: "Level", value: level });
    const type = parseEmploymentType(detail.EMPLOYMENT_TYPES);
    if (type) stats.push({ label: "Type", value: type });
  }
  const skills = detail ? parseSkillsField(detail.SKILLS) : [];

  return (
    <View
      style={modalStyles.modalOverlay}
    >
      <TouchableOpacity
        style={StyleSheet.absoluteFill}
        activeOpacity={1}
        onPress={onBack}
      >
        <BlurView intensity={60} style={StyleSheet.absoluteFill} tint="dark" />
      </TouchableOpacity>

      <DismissibleSheet
        scrollDismiss
        // Swaps in for the request sheet, which is already up.
        instant
        onDismiss={onBack}
        style={[
          modalStyles.modalContent,
          canvasSheet,
          modalStyles.modalContentTall,
          sizing.content,
          sizing.tall,
        ]}
      >
        {/* Header row — drill-in affordance back to the request. */}
        <TouchableOpacity
          accessibilityRole="button"
          style={styles.backRow}
          onPress={onBack}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        >
          <ChevronLeft size={18} color={Colors.ink} />
          <Text style={styles.backText}>Back to request</Text>
        </TouchableOpacity>

        {loading ? (
          <View style={{ paddingBottom: 8 }}>
            <SkeletonCard />
            <SkeletonCard title="About the role" />
          </View>
        ) : error ? (
          <View style={styles.errorContainer}>
            <AlertTriangle size={32} color={Colors.danger} />
            <Text style={styles.errorTitle}>Could not load role details</Text>
            <Text style={styles.errorSub}>{error}</Text>
          </View>
        ) : detail ? (
          <>
            <SheetScrollView
              style={styles.scroll}
              contentContainerStyle={{ paddingBottom: 16 }}
            >
              <PosterHero
                logoUrl={
                  detail.organization_logo ||
                  detail.ORGANIZATION_LOGO ||
                  undefined
                }
                logoName={detail.ORGANIZATION}
                title={detail.TITLE || "Open role"}
                company={detail.ORGANIZATION}
                location={detail.FULL_LOCATION || undefined}
                // Also set on hybrid roles.
                remote={
                  !!detail.IS_REMOTE &&
                  !/hybrid/i.test(detail.WORK_ARRANGEMENT ?? "")
                }
              />

              <StatStrip stats={stats} />

              {/* Description first — the role itself is what a candidate
                  reads to decide (PM feedback: it was buried under a long
                  ATS skill list). Silver descriptions run LONG; collapse. */}
              {!!detail.DESCRIPTION_TEXT && (
                <SectionCard title="About the role">
                  <ReadMoreText text={detail.DESCRIPTION_TEXT} />
                </SectionCard>
              )}

              {skills.length > 0 && (
                <SectionCard title="Skills">
                  <SkillChips skills={skills} />
                </SectionCard>
              )}
            </SheetScrollView>

            <BarFooter
              button={{
                label: "Back to request",
                icon: <ChevronLeft size={17} color={Colors.paper} strokeWidth={2.5} />,
                onPress: onBack,
              }}
            />
          </>
        ) : null}
      </DismissibleSheet>
    </View>
  );
}

const styles = StyleSheet.create({
  // flex: 1 (not just shrink) — the sheet is fixed-height now, so the
  // scroll fills it and the action bar stays pinned to the bottom.
  scroll: { flex: 1 },
  backRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginBottom: 18,
  },
  backText: {
    fontSize: 14,
    fontFamily: Fonts.sansSemiBold,
    color: Colors.ink,
  },
  errorContainer: {
    alignItems: "center",
    paddingVertical: 48,
    gap: 12,
  },
  errorTitle: {
    fontSize: 15,
    fontFamily: Fonts.sansBold,
    color: Colors.danger,
    marginTop: 12,
    textAlign: "center",
  },
  errorSub: {
    fontFamily: Fonts.sans,
    fontSize: 13,
    color: Colors.muted,
    marginTop: 4,
    textAlign: "center",
    lineHeight: 19,
  },
});
