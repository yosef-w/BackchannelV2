import {
    Briefcase,
    Check,
    CheckCircle,
    DollarSign,
    ExternalLink,
    MapPin,
} from "@/components/ui/icons";
import type { Job } from "@/types/jobs";
import { formatSalary } from "@/types/jobs";
import { BlurView } from "expo-blur";
import React from "react";
import {
    Image,
      StyleSheet,
    Text,
    TouchableOpacity,
    useWindowDimensions,
    View,
} from "react-native";
import { cardStyles } from "../home/cardStyles";
import { CompanyLogo } from "../ui/CompanyLogo";
import {
    DismissibleSheet,
    SheetScrollView,
} from "../ui/DismissibleSheet";
import { SkillChips } from "../matches/JobSheetKit";
import { extractDisplayDomain } from "./jobTransforms";
import { openExternalUrl } from "@/lib/openExternalUrl";
import { jobsModalStyles } from "./jobsModalStyles";
import { Colors, Fonts, Type } from "@/constants/theme";
import { sheetColumn, sheetMaxHeight } from "@/lib/responsive";

interface JobDetailsModalProps {
  /** The browse/sponsored job whose detail is being viewed, or null when closed. */
  job: Job | null;
  /** Your own role: opens the stop-sponsoring reasons (same path as the
   * role menu, with Undo). */
  onStopSponsoring: (job: Job) => void;
  onSponsor: (job: Job) => void;
  onClose: () => void;
}

/**
 * Full job-detail sheet (hero, comp strip, role details, skills,
 * requirements, highlights, description, sponsors, action button).
 * Extracted from JobsView; the unsponsor mutation and the sponsor-flow
 * hand-off stay owned by the caller and arrive as callbacks.
 */
export function JobDetailsModal({
  job,
  onStopSponsoring,
  onSponsor,
  onClose,
}: JobDetailsModalProps) {
  // LIVE window height — the old module-level Dimensions.get() snapshot froze
  // at launch and cropped this sheet's top after a rotation or in a shorter
  // Stage Manager window.
  const { height: windowHeight } = useWindowDimensions();
  const salaryText = job
    ? job.salaryMin && job.salaryMax
      ? formatSalary(job.salaryMin, job.salaryMax, job.salaryCurrency)
      : (job.salary || "").trim()
    : "";
  return (
    <View style={jobsModalStyles.modalOverlay}>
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
          jobsModalStyles.modalContent,
          sheetColumn,
          { maxHeight: sheetMaxHeight(windowHeight, 0.88) },
        ]}
      >
        {job && (
          <SheetScrollView contentContainerStyle={{ paddingBottom: 8 }}>
            {/* Hero: Company Logo (initial fallback) + Title + Company + Location */}
            {/* Dossier ID row — square tile beside the serif title. */}
            <View style={styles.jobModalHero}>
              <CompanyLogo
                logoUrl={job.image}
                name={job.company}
                size={64}
                borderRadius={16}
                initialFontSize={26}
              />
              <View style={styles.jobModalHeroText}>
                <Text style={styles.jobModalHeroTitle} numberOfLines={3}>
                  {job.title}
                </Text>
                <Text style={styles.jobModalHeroCompany} numberOfLines={2}>
                  {job.company}
                  {job.location ? ` · ${job.location}` : ""}
                  {job.workArrangement === "Remote" && !/remote/i.test(job.location || "") ? " · Remote" : ""}
                </Text>
              </View>
            </View>

            {/* Fact strip — only the facts we have (data honesty: no
                "Not specified" cell, and no strip at all when empty). */}
            {(!!salaryText || !!job.experienceLevel) && (
              <View style={styles.jobModalCompStrip}>
                {!!salaryText && (
                  <View style={styles.jobModalCompCell}>
                    <DollarSign size={14} color={Colors.body} />
                    <View style={styles.jobModalCompText}>
                      <Text style={styles.jobModalCompLabel}>SALARY</Text>
                      <Text style={styles.jobModalCompValue}>{salaryText}</Text>
                    </View>
                  </View>
                )}
                {!!job.experienceLevel && (
                  <View
                    style={[
                      styles.jobModalCompCell,
                      !!salaryText && styles.jobModalCompCellBorder,
                    ]}
                  >
                    <Briefcase size={14} color={Colors.body} />
                    <View style={styles.jobModalCompText}>
                      <Text style={styles.jobModalCompLabel}>EXPERIENCE</Text>
                      <Text style={styles.jobModalCompValue}>{job.experienceLevel}</Text>
                    </View>
                  </View>
                )}
              </View>
            )}

            {/* Role Details — work arrangement + employment type chips */}
            {(!!job.workArrangement || !!job.type) && (
              <View style={styles.detailSection}>
                <View style={styles.detailSectionHeader}>
                  <Text style={styles.detailSectionTitle}>Role details</Text>
                </View>
                <View style={styles.skillsRow}>
                  {!!job.workArrangement && (
                    <View style={styles.roleDetailChip}>
                      <MapPin size={13} color={Colors.ink} />
                      <Text style={styles.roleDetailChipText}>
                        {job.workArrangement}
                      </Text>
                    </View>
                  )}
                  {!!job.type && (
                    <View style={styles.roleDetailChip}>
                      <Briefcase size={13} color={Colors.ink} />
                      <Text style={styles.roleDetailChipText}>{job.type}</Text>
                    </View>
                  )}
                </View>
              </View>
            )}

            {/* Core Responsibilities */}
            {!!job.coreResponsibilities && (
              <View style={styles.detailSection}>
                <View style={styles.detailSectionHeader}>
                  <Text style={styles.detailSectionTitle}>
                    What you&apos;ll do
                  </Text>
                </View>
                <View style={styles.jobDetailCard}>
                  <Text style={styles.jobDetailText}>
                    {job.coreResponsibilities}
                  </Text>
                </View>
              </View>
            )}

            {/* Required Skills */}
            {(job.skills || []).length > 0 && (
              <View style={styles.detailSection}>
                <View style={styles.detailSectionHeader}>
                  <Text style={styles.detailSectionTitle}>
                    Skills they want
                  </Text>
                </View>
                <SkillChips skills={job.skills} />
              </View>
            )}

            {/* Requirements text fallback when no structured skills */}
            {(job.skills || []).length === 0 && !!job.requirements && (
              <View style={styles.detailSection}>
                <View style={styles.detailSectionHeader}>
                  <Text style={styles.detailSectionTitle}>Requirements</Text>
                </View>
                <View style={styles.jobDetailCard}>
                  <Text style={styles.jobDetailText}>{job.requirements}</Text>
                </View>
              </View>
            )}

            {/* Benefits / Highlights */}
            {(job.benefits || []).length > 0 && (
              <View style={styles.detailSection}>
                <View style={styles.detailSectionHeader}>
                  <Text style={styles.detailSectionTitle}>Highlights</Text>
                </View>
                {job.benefits.map((benefit, i) => (
                  <View key={i} style={styles.benefitRow}>
                    <View style={styles.benefitIcon}>
                      <Check size={14} color={Colors.ink} />
                    </View>
                    <Text style={styles.benefitText}>{benefit}</Text>
                  </View>
                ))}
              </View>
            )}

            {/* Source — trust signal + verification link, shown to the
                sponsor for their own listing regardless of how it was
                created. Same header+title pattern every other section on
                this modal uses. See BACKEND_CHANGES_NEEDED.md §O/§P. */}
            {job.url && extractDisplayDomain(job.url) && (
              <View style={styles.detailSection}>
                <View style={styles.detailSectionHeader}>
                  <Text style={styles.detailSectionTitle}>Source</Text>
                </View>
                <TouchableOpacity
                  style={cardStyles.originalPostingRow}
                  onPress={() => openExternalUrl(job.url)}
                  activeOpacity={0.7}
                >
                  <ExternalLink size={14} color={Colors.body} strokeWidth={2} />
                  <Text style={cardStyles.originalPostingText}>
                    {extractDisplayDomain(job.url)}
                  </Text>
                </TouchableOpacity>
              </View>
            )}

            {/* About the role — full description last (longest free-form text) */}
            {!!job.description && (
              <View style={styles.jobSection}>
                <View style={styles.detailSectionHeader}>
                  <Text style={styles.detailSectionTitle}>About the role</Text>
                </View>
                <Text style={styles.jobSectionText}>{job.description}</Text>
              </View>
            )}

            {/* Job Sponsors */}
            {(job.currentSponsors || []).length > 0 && (
              <View style={styles.sponsorInfoCard}>
                <View style={styles.detailSectionHeader}>
                  <Text style={styles.detailSectionTitle}>Sponsors</Text>
                </View>
                <View style={styles.sponsorList}>
                  {job.currentSponsors.map((sponsor, i) => (
                    <View key={i} style={styles.sponsorCardContent}>
                      {sponsor.image ? (
                        <Image
                          source={{ uri: sponsor.image }}
                          style={styles.sponsorCardAvatar}
                        />
                      ) : (
                        <View
                          style={[
                            styles.sponsorCardAvatar,
                            {
                              backgroundColor: Colors.ink,
                              alignItems: "center",
                              justifyContent: "center",
                            },
                          ]}
                        >
                          <Text
                            style={{
                              fontSize: 16,
                              fontFamily: Fonts.sansBold,
                              color: Colors.paper,
                            }}
                          >
                            {(sponsor.name || "?")[0].toUpperCase()}
                          </Text>
                        </View>
                      )}
                      <View style={styles.sponsorCardText}>
                        <Text style={styles.sponsorCardName} numberOfLines={2}>
                          {sponsor.name}
                        </Text>
                        {!!sponsor.role && (
                          <Text style={styles.sponsorCardRole}>
                            {sponsor.role}
                          </Text>
                        )}
                      </View>
                      {sponsor.canRefer && (
                        <View
                          style={styles.canReferBadge}
                          accessible
                          accessibilityLabel="Can refer"
                        >
                          <CheckCircle size={12} color={Colors.ink} />
                        </View>
                      )}
                    </View>
                  ))}
                </View>
              </View>
            )}

            {/* Action — your own role: a quiet way to stop (the same
                reason + Undo path as the role menu). Someone else's open
                role: Sponsor. */}
            {job.isSponsored ? (
              <TouchableOpacity
                style={styles.stopLink}
                onPress={() => onStopSponsoring(job)}
                activeOpacity={0.7}
                accessibilityRole="button"
              >
                <Text style={styles.stopLinkText}>Stop sponsoring</Text>
              </TouchableOpacity>
            ) : (
              <TouchableOpacity
                style={styles.applyBtnLarge}
                onPress={() => onSponsor(job)}
                accessibilityRole="button"
              >
                <Text style={styles.applyBtnLargeText}>Sponsor this role</Text>
              </TouchableOpacity>
            )}
          </SheetScrollView>
        )}
      </DismissibleSheet>
    </View>
  );
}

const styles = StyleSheet.create({
  stopLink: { alignSelf: "center", minHeight: 44, justifyContent: "center", paddingHorizontal: 16, marginTop: 12 },
  stopLinkText: { fontFamily: Fonts.sansSemiBold, fontSize: 14.5, color: Colors.danger },
  // ── Desk rebrand: dossier ID row + flat hairline sections ─────────
  jobModalHero: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    marginBottom: 18,
    paddingRight: 8,
  },
  jobModalHeroText: { flex: 1, minWidth: 0 },
  jobModalHeroTitle: {
    fontFamily: Type.heading.fontFamily,
    fontSize: 22,
    lineHeight: 27,
    color: Colors.ink,
    letterSpacing: -0.3,
  },
  jobModalHeroCompany: {
    fontSize: 13.5,
    fontFamily: Fonts.sansMedium,
    color: Colors.body,
    lineHeight: 19,
    marginTop: 5,
  },
  // Flat hairline fact strip (was the recessed offWhite box).
  jobModalCompStrip: {
    flexDirection: "row",
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: Colors.border,
    marginBottom: 24,
  },
  jobModalCompCell: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 16,
  },
  jobModalCompCellBorder: {
    borderLeftWidth: 1,
    borderLeftColor: Colors.border,
  },
  jobModalCompText: { flex: 1, minWidth: 0 },
  jobModalCompLabel: {
    fontSize: 12,
    lineHeight: 15,
    fontFamily: Fonts.sansBold,
    color: Colors.muted,
    letterSpacing: 1.2,
    marginBottom: 2,
  },
  // The serif stat-number voice.
  jobModalCompValue: {
    fontFamily: Fonts.serif,
    fontSize: 15,
    color: Colors.ink,
  },
  detailSection: {
    marginBottom: 24,
  },
  detailSectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 10,
  },
  // Caps section labels — the ledger-key voice (12px accessibility floor).
  detailSectionTitle: {
    fontSize: 12,
    fontFamily: Fonts.sansBold,
    letterSpacing: 1.2,
    textTransform: "uppercase",
    color: Colors.muted,
  },
  skillsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  // Radius = half the one-line height (7 + 17 + 7): a pill on one line, a
  // rounded rectangle if a long value wraps (999 made it an oval).
  roleDetailChip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: Colors.surface,
    borderRadius: 15.5,
    paddingHorizontal: 12,
    paddingVertical: 7,
    maxWidth: "100%",
  },
  roleDetailChipText: {
    flexShrink: 1,
    fontSize: 12.5,
    lineHeight: 17,
    fontFamily: Fonts.sansSemiBold,
    color: Colors.body,
  },
  // Flat body text — the recessed card retires.
  jobDetailCard: {},
  jobDetailText: {
    fontSize: 14,
    color: Colors.body,
    lineHeight: 21,
    fontFamily: Fonts.sansMedium,
  },
  // Icon pinned to the first line; the text takes the rest of the row and
  // wraps (it had no flex, so a long highlight ran past the sheet's edge).
  benefitRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 8,
    marginBottom: 10,
  },
  benefitIcon: { height: 21, justifyContent: "center" },
  benefitText: {
    flex: 1,
    minWidth: 0,
    fontSize: 14,
    lineHeight: 21,
    color: Colors.body,
    fontFamily: Fonts.sansMedium,
  },
  jobSection: { marginBottom: 24 },
  jobSectionText: { fontFamily: Fonts.sans, fontSize: 14, color: Colors.body, lineHeight: 22 },
  // Flat section between hairlines (was a recessed card).
  sponsorInfoCard: {
    borderTopWidth: 1,
    borderTopColor: Colors.border,
    paddingTop: 16,
    marginBottom: 24,
  },
  sponsorList: { gap: 12 },
  sponsorCardText: { flex: 1, minWidth: 0 },
  sponsorCardContent: { flexDirection: "row", alignItems: "center", gap: 12 },
  sponsorCardAvatar: { width: 40, height: 40, borderRadius: 12 },
  sponsorCardName: { fontSize: 14, fontFamily: Fonts.sansBold, color: Colors.ink },
  sponsorCardRole: {
    fontSize: 12,
    color: Colors.body,
    fontFamily: Fonts.sansSemiBold,
    marginTop: 2,
  },
  canReferBadge: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: Colors.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  applyBtnLarge: {
    backgroundColor: Colors.ink,
    minHeight: 54,
    borderRadius: 27,
    paddingHorizontal: 24,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  applyBtnLargeText: { color: Colors.paper, fontSize: 16, fontFamily: Fonts.sansBold },
});
