import type { Job } from "@/types/jobs";
import {
  ChevronRight,
  DollarSign,
  MapPin,
  MoreHorizontal,
} from "@/components/ui/icons";
import React from "react";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { CompanyLogo } from "../ui/CompanyLogo";
import { PressableScale } from "../ui/PressableScale";
import { FontScale } from "@/lib/responsive";
import { Colors, Fonts } from "@/constants/theme";
import { roleCard } from "./roleCardStyles";

interface SponsoredJobCardProps {
  job: Job;
  onPress?: () => void;
  onMenu?: () => void;
  onApplicantPress?: () => void;
}

/**
 * A sponsored job as a management card, in the Home cards' language
 * (roleCardStyles). The header carries the momentum: a serif applicant
 * count on the right (the marketplace's "price" position), "quiet" for
 * roles nobody has liked yet, and the footer is the applicants doorway —
 * an outlined "N new" pill for unactioned interest plus "View applicants".
 * No description — the sponsor knows their own job; what changed since
 * they last looked is the point.
 */
export function SponsoredJobCard({
  job,
  onPress,
  onMenu,
  onApplicantPress,
}: SponsoredJobCardProps) {
  const pending = job.pendingApplicants ?? 0;
  const applicants = job.applicants ?? 0;
  return (
    <PressableScale
      style={roleCard.card}
      onPress={onPress}
      // One accessible card hides the nested More / applicants buttons from
      // VoiceOver; expose them as rotor actions (touch is unchanged).
      accessibilityRole="button"
      accessibilityLabel={`${job.title}, ${job.company}, ${
        applicants === 0
          ? "no applicants yet"
          : applicants === 1
            ? "1 applicant"
            : `${applicants} applicants`
      }${pending > 0 ? `, ${pending} new` : ""}`}
      accessibilityActions={[
        ...(onMenu ? [{ name: "more", label: "More options" }] : []),
        ...(onApplicantPress
          ? [{ name: "applicants", label: "View applicants" }]
          : []),
      ]}
      onAccessibilityAction={(e) => {
        if (e.nativeEvent.actionName === "more") onMenu?.();
        else if (e.nativeEvent.actionName === "applicants") onApplicantPress?.();
      }}
    >
      <View style={roleCard.header}>
        <CompanyLogo
          logoUrl={job.image}
          name={job.company}
          size={52}
          borderRadius={14}
          initialFontSize={21}
        />
        <View style={roleCard.headerInfo}>
          <Text style={roleCard.company} numberOfLines={1}>
            {job.company}
          </Text>
          {/* Two lines before truncating — real titles lose their meaning
              cut at one. */}
          <Text style={roleCard.title} numberOfLines={2}>
            {job.title}
          </Text>
        </View>
        <View style={styles.countCol}>
          <Text
            style={[styles.countNum, applicants === 0 && styles.countZero]}
          >
            {applicants}
          </Text>
          <Text
            style={styles.countLabel}
            maxFontSizeMultiplier={FontScale.chrome}
          >
            {applicants === 0
              ? "quiet"
              : applicants === 1
                ? "applicant"
                : "applicants"}
          </Text>
        </View>
        {!!onMenu && (
          <TouchableOpacity
            style={roleCard.moreBtn}
            onPress={(e) => {
              e.stopPropagation();
              onMenu();
            }}
            activeOpacity={0.7}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            accessibilityLabel="More options"
          >
            <MoreHorizontal color={Colors.faint} size={18} />
          </TouchableOpacity>
        )}
      </View>

      <View style={roleCard.tagsRow}>
        {!!job.location && (
          <View style={roleCard.tag}>
            <MapPin size={10} color={Colors.body} />
            <Text style={roleCard.tagText} numberOfLines={1}>
              {job.location}
            </Text>
          </View>
        )}
        {!!job.salary && (
          <View style={roleCard.tag}>
            <DollarSign size={10} color={Colors.body} />
            <Text style={roleCard.tagText} numberOfLines={1}>
              {job.salary}
            </Text>
          </View>
        )}
      </View>

      {/* Footer — the applicants doorway. */}
      <TouchableOpacity
        style={roleCard.footer}
        onPress={(e) => {
          e.stopPropagation();
          onApplicantPress?.();
        }}
        activeOpacity={0.7}
        accessibilityRole="button"
        accessibilityLabel={
          applicants === 1
            ? "View 1 applicant"
            : `View ${applicants} applicants`
        }
      >
        {pending > 0 ? (
          <View style={roleCard.outlinePill}>
            <Text style={roleCard.outlinePillText}>{pending} new</Text>
          </View>
        ) : (
          <View />
        )}
        <View style={roleCard.linkRow}>
          <Text style={roleCard.link}>View applicants</Text>
          <ChevronRight size={15} color={Colors.ink} strokeWidth={2.2} />
        </View>
      </TouchableOpacity>
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  countCol: {
    alignItems: "flex-end",
    minWidth: 52,
  },
  // The serif stat-number voice — who wants this role.
  countNum: {
    fontFamily: Fonts.serif,
    fontSize: 26,
    lineHeight: 29,
    color: Colors.ink,
  },
  countZero: { color: Colors.faint },
  countLabel: {
    fontFamily: Fonts.sansMedium,
    fontSize: 11.5,
    color: Colors.muted,
    marginTop: 1,
  },
});
