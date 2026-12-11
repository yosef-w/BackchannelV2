import type { Job } from "@/types/jobs";
import {
  DollarSign,
  MapPin,
  MoreHorizontal,
} from "@/components/ui/icons";
import React from "react";
import { Text, TouchableOpacity, View } from "react-native";
import { CompanyLogo } from "../ui/CompanyLogo";
import { PressableScale } from "../ui/PressableScale";
import { hitSlopTo44 } from "@/lib/responsive";
import { Colors } from "@/constants/theme";
import { roleCard } from "./roleCardStyles";

interface JobCardProps {
  job: Job;
  isSponsored?: boolean;
  /** Present on Browse cards only — its absence marks a My Sponsored card. */
  onSponsor?: () => void;
  onPress?: () => void;
  onMenu?: () => void;
  onApplicantPress?: () => void;
}

/**
 * A Browse-tab job listing in the Home cards' language (roleCardStyles):
 * company over a serif title, hairline tag pills, an outlined "Sponsor"
 * pill in the footer, and a quiet "✓ Sponsoring" once the role carries the
 * sponsor's name (never a disabled-looking card).
 */
export function JobCard({
  job,
  isSponsored,
  onSponsor,
  onPress,
  onMenu,
  onApplicantPress,
}: JobCardProps) {
  return (
    <PressableScale
      style={roleCard.card}
      onPress={onPress}
      // The card is one accessible element, which hides the nested More /
      // applicants / Sponsor buttons from VoiceOver. Expose them as rotor
      // actions instead (touch behavior is unchanged).
      accessibilityRole="button"
      accessibilityLabel={[job.title, job.company, job.location, job.salary]
        .filter(Boolean)
        .join(", ")}
      accessibilityActions={[
        ...(onMenu ? [{ name: "more", label: "More options" }] : []),
        ...(isSponsored && onApplicantPress
          ? [{ name: "applicants", label: "View applicants" }]
          : []),
        ...(!isSponsored && onSponsor
          ? [{ name: "sponsor", label: `Sponsor ${job.title}` }]
          : []),
      ]}
      onAccessibilityAction={(e) => {
        if (e.nativeEvent.actionName === "more") onMenu?.();
        else if (e.nativeEvent.actionName === "applicants") onApplicantPress?.();
        else if (e.nativeEvent.actionName === "sponsor") onSponsor?.();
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
          {/* Two lines before truncating — real titles ("Senior Staff
              Software Engineer, Infrastructure") lose their meaning cut
              at one. */}
          <Text style={roleCard.title} numberOfLines={2}>
            {job.title}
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

      <View style={roleCard.footer}>
        {isSponsored && !!onApplicantPress ? (
          <TouchableOpacity
            onPress={(e) => {
              e.stopPropagation();
              onApplicantPress();
            }}
            activeOpacity={0.7}
            hitSlop={hitSlopTo44(110, 24)}
          >
            <Text style={roleCard.link}>
              {job.applicants === 1
                ? "1 applicant ›"
                : `${job.applicants} applicants ›`}
            </Text>
          </TouchableOpacity>
        ) : (
          <View />
        )}
        {isSponsored ? (
          <Text style={roleCard.quietText}>✓ Sponsoring</Text>
        ) : (
          <TouchableOpacity
            onPress={(e) => {
              e.stopPropagation();
              onSponsor?.();
            }}
            style={roleCard.outlinePill}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel={`Sponsor ${job.title}`}
            hitSlop={hitSlopTo44(100, 27)}
          >
            <Text style={roleCard.outlinePillText}>Sponsor</Text>
          </TouchableOpacity>
        )}
      </View>
    </PressableScale>
  );
}
