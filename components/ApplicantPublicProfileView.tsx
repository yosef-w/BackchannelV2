import { getPublicProfile, type PublicProfileResponse } from "@/lib/api";
import type { PublicProfileUserData } from "@/types/profiles";
import {
  currentExperience,
  filledEntries,
  normalizeCertification,
  normalizeEducation,
  normalizeExperience,
  normalizeLanguage,
} from "@/utils/profileEntries";
import {
    Award,
    Briefcase,
    ChevronLeft,
    Globe,
    GraduationCap,
    MapPin,
    Target,
} from "@/components/ui/icons";
import React, { useEffect, useState } from "react";
import {
    ActivityIndicator,
    Image,
    Platform,
    ScrollView,
    StatusBar,
    StyleSheet,
    Text,
    TouchableOpacity,
    View,
} from "react-native";
import Animated, { FadeInUp } from "react-native-reanimated";
import { LoadProblem } from "./profile/LoadProblem";
import { ExpandableText } from "./ui/ExpandableText";
import { ScreenContainer } from "./ui/ScreenContainer";
import { hitSlopTo44 } from "@/lib/responsive";
import { Colors, Fonts, Type } from "@/constants/theme";

interface ApplicantPublicProfileViewProps {
  userData: PublicProfileUserData;
  onClose: () => void;
}

/** Parse a field that may be a JSON-encoded string, a real array, or absent. */
function parseVariant<T>(v: string | T[] | null | undefined): T[] {
  if (!v) return [];
  if (typeof v === "string") {
    try {
      const parsed = JSON.parse(v);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return Array.isArray(v) ? v : [];
}

export function ApplicantPublicProfileView({
  userData,
  onClose,
}: ApplicantPublicProfileViewProps) {
  const [fullProfile, setFullProfile] = useState<PublicProfileResponse | null>(
    null,
  );
  // The other person's ID lives in otherParticipant of the conversation object.
  const userId =
    userData?.otherParticipant?.id || userData?.USER_ID || userData?.userId;
  const [loadingProfile, setLoadingProfile] = useState(!!userId);
  const [loadFailed, setLoadFailed] = useState(false);
  // Bumped by Try again.
  const [attempt, setAttempt] = useState(0);
  // A photo link that wouldn't load: show the initial instead of a gap.
  const [brokenPhoto, setBrokenPhoto] = useState<string | null>(null);

  useEffect(() => {
    if (!userId) return;
    let current = true;
    setLoadingProfile(true);
    setLoadFailed(false);
    getPublicProfile(String(userId))
      .then((pub) => {
        if (current) setFullProfile(pub);
      })
      .catch((err) => {
        console.warn(
          "[ApplicantPublicProfileView] Failed to fetch profile:",
          err,
        );
        if (current) setLoadFailed(true);
      })
      .finally(() => {
        if (current) setLoadingProfile(false);
      });
    return () => {
      current = false;
    };
  }, [userId, attempt]);

  // Parsed resume sections from full profile
  const ap: Partial<NonNullable<PublicProfileResponse["applicant_profile"]>> =
    fullProfile?.applicant_profile || {};
  const experiences = filledEntries(
    (parseVariant(ap.PROFESSIONAL_EXPERIENCES) as unknown[]).map(normalizeExperience),
  );
  const educationEntries = filledEntries(
    (parseVariant(ap.EDUCATION_ENTRIES) as unknown[]).map(normalizeEducation),
  );
  const certifications = filledEntries(
    (parseVariant(ap.CERTIFICATIONS) as unknown[]).map(normalizeCertification),
  );
  const languages = filledEntries(
    (parseVariant(ap.LANGUAGES) as unknown[]).map(normalizeLanguage),
  );
  const achievements: string = ap.ACHIEVEMENTS || "";

  // Merge skills — prefer full profile data if available
  const skills: string[] = parseVariant(ap.SKILLS).length
    ? parseVariant(ap.SKILLS)
    : Array.isArray(userData?.skills)
      ? userData.skills
      : [];

  // ── Display values — prefer full API data; fall back to conversation fields ──
  const displayName = fullProfile
    ? `${fullProfile.FIRST_NAME || ""} ${fullProfile.LAST_NAME || ""}`.trim()
    : userData?.otherParticipant?.name || userData?.name || "";

  const photoUrl =
    fullProfile?.PHOTO_URL ||
    userData?.otherParticipant?.profileImageUrl ||
    userData?.profileImageUrl;

  const currentRole =
    ap.CURRENT_ROLE || userData?.otherParticipant?.role || userData?.role || "";

  const currentCompany =
    currentExperience(experiences)?.company ||
    userData?.otherParticipant?.company ||
    userData?.company ||
    "";

  // LOCATION is the one every sign-up fills; CITY and STATE only exist once
  // someone has edited their profile.
  const locationStr =
    fullProfile?.LOCATION?.trim() ||
    [fullProfile?.CITY, fullProfile?.STATE].filter(Boolean).join(", ");

  const bio = fullProfile?.BIO || "";

  // POSITIONS is what the deck and matching read. DESIRED_ROLES only covers
  // someone whose positions an older app version blanked.
  const positions = parseVariant<string>(ap.POSITIONS);
  const desiredRoles = positions.length
    ? positions
    : parseVariant<string>(
        (ap as Record<string, unknown>).DESIRED_ROLES as
          | string
          | string[]
          | null
          | undefined,
      );

  // Insights / questionnaire answers. Same runtime as the untyped version
  // (`ap.INSIGHTS || []`, no parse) — the cast asserts the array form the
  // backend sends on this endpoint.
  const insights = (ap.INSIGHTS || []) as Array<{
    question: string;
    answer: string;
  }>;

  // Context from the conversation (the job this match is based on)
  const matchedJobTitle =
    userData?.jobContext?.jobTitle || userData?.appliedRole;
  const matchedJobCompany = userData?.jobContext?.company || "";

  // Real stats from full profile (2 cells match SponsorPublicProfileView layout)
  const profileStats = [
    { label: "YRS EXP.", value: ap.YEARS_EXPERIENCE || "—" },
    { label: "SKILLS", value: skills.length > 0 ? String(skills.length) : "—" },
  ];

  return (
    <View style={styles.container}>
      <StatusBar barStyle="dark-content" />

      <ScrollView
        style={styles.container}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
      <ScreenContainer variant="content">
        {/* Profile Header */}
        <View style={styles.profileHeader}>
          <TouchableOpacity
            onPress={onClose}
            style={styles.backBtn}
            hitSlop={hitSlopTo44(36, 36)}
            accessibilityRole="button"
            accessibilityLabel="Back"
          >
            <ChevronLeft color={Colors.ink} size={28} strokeWidth={2} />
          </TouchableOpacity>
          <View style={styles.avatarWrapper}>
            {photoUrl && photoUrl !== brokenPhoto ? (
              <Image
                source={{ uri: photoUrl }}
                style={styles.avatar}
                onError={() => setBrokenPhoto(photoUrl)}
              />
            ) : (
              <View style={[styles.avatar, styles.avatarFallback]}>
                <Text style={styles.avatarInitials}>
                  {displayName ? displayName.charAt(0).toUpperCase() : "?"}
                </Text>
              </View>
            )}
          </View>

          <Text style={styles.name}>{displayName || "Applicant"}</Text>

          {currentRole || currentCompany ? (
            <View style={styles.infoRow}>
              <Briefcase color={Colors.ink} size={14} strokeWidth={2} />
              <Text style={styles.infoText}>
                {[currentRole, currentCompany].filter(Boolean).join(" @ ")}
              </Text>
            </View>
          ) : null}

          {locationStr ? (
            <View style={styles.infoRow}>
              <MapPin color={Colors.faint} size={14} strokeWidth={2} />
              <Text style={styles.locationText}>{locationStr}</Text>
            </View>
          ) : null}

          {bio ? (
            <ExpandableText style={styles.bio} numberOfLines={5}>
              {bio}
            </ExpandableText>
          ) : null}
        </View>

        {/* Stats Grid — shown once profile has loaded */}
        {loadFailed ? (
          <LoadProblem
            title="Couldn't load this profile"
            body="Check your connection and try again."
            onRetry={() => setAttempt((n) => n + 1)}
          />
        ) : !loadingProfile ? (
          <View style={styles.statsGrid}>
            {profileStats.map((stat, index) => (
              <React.Fragment key={stat.label}>
                {index > 0 && <View style={styles.statDivider} />}
                <Animated.View
                  entering={FadeInUp.delay(index * 100).duration(400)}
                  style={styles.statBox}
                >
                  <Text style={styles.statValue}>{stat.value}</Text>
                  <Text style={styles.statLabel}>{stat.label}</Text>
                </Animated.View>
              </React.Fragment>
            ))}
          </View>
        ) : (
          <View style={styles.loadingRow}>
            <ActivityIndicator color={Colors.ink} size="small" />
            <Text style={styles.loadingText}>Loading profile details…</Text>
          </View>
        )}

        {/* Connected Via — the job this match is based on */}
        {matchedJobTitle ? (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>CONNECTED VIA</Text>
            <View style={styles.connectedCard}>
              <View style={styles.connectedIconCircle}>
                <Briefcase size={16} color={Colors.ink} strokeWidth={2} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.connectedJobTitle}>{matchedJobTitle}</Text>
                {matchedJobCompany ? (
                  <Text style={styles.connectedCompany}>
                    {matchedJobCompany}
                  </Text>
                ) : null}
              </View>
            </View>
          </View>
        ) : null}

        {/* Skills & Interests */}
        {skills.length > 0 && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>SKILLS & INTERESTS</Text>
            <View style={styles.tagCloud}>
              {skills.map((skill: string, idx: number) => (
                <View key={idx} style={styles.tag}>
                  <Text style={styles.tagText}>{skill}</Text>
                </View>
              ))}
            </View>
          </View>
        )}

        {/* Desired Roles */}
        {desiredRoles.length > 0 && (
          <View style={styles.section}>
            <Text style={styles.sectionTitle}>DESIRED ROLES</Text>
            <View style={styles.tagCloud}>
              {desiredRoles.map((role: string, idx: number) => (
                <View key={idx} style={styles.roleTag}>
                  <Target size={14} color={Colors.paper} strokeWidth={2.5} />
                  <Text style={styles.roleTagText}>{role}</Text>
                </View>
              ))}
            </View>
          </View>
        )}

        {/* ── Resume-derived sections (lazy-loaded) ── */}

        {/* Professional Experience */}
        {experiences.length > 0 && (
          <View style={styles.section}>
            <View style={styles.resumeSectionHeader}>
              <Briefcase size={15} color={Colors.ink} strokeWidth={2} />
              {/* marginBottom override — the standalone sectionTitle has
                  marginBottom:16 (needed when the label sits directly above
                  content), but inside a flex row that bottom margin makes
                  the text sit higher than the icon. The wrapping row's own
                  marginBottom already handles the separation to the cards
                  below. Same override applies to every resumeSectionHeader. */}
              <Text style={[styles.sectionTitle, { marginBottom: 0 }]}>
                PROFESSIONAL EXPERIENCE
              </Text>
            </View>
            {experiences.map((exp, idx) => (
              <View key={idx} style={styles.resumeCard}>
                <View style={styles.resumeCardRow}>
                  <Text style={styles.resumeCardTitle}>{exp.jobTitle}</Text>
                  <Text style={styles.resumeCardDate}>
                    {exp.startDate}
                    {exp.current
                      ? " – Present"
                      : exp.endDate
                        ? ` – ${exp.endDate}`
                        : ""}
                  </Text>
                </View>
                <Text style={styles.resumeCardSubtitle}>{exp.company}</Text>
                {exp.description ? (
                  <Text style={styles.resumeCardBody}>{exp.description}</Text>
                ) : null}
              </View>
            ))}
          </View>
        )}

        {/* Education */}
        {educationEntries.length > 0 && (
          <View style={styles.section}>
            <View style={styles.resumeSectionHeader}>
              <GraduationCap size={15} color={Colors.ink} strokeWidth={2} />
              <Text style={[styles.sectionTitle, { marginBottom: 0 }]}>
                EDUCATION
              </Text>
            </View>
            {educationEntries.map((edu, idx) => (
              <View key={idx} style={styles.resumeCard}>
                <Text style={styles.resumeCardTitle}>
                  {[edu.degree, edu.major].filter(Boolean).join(" in ")}
                </Text>
                <Text style={styles.resumeCardSubtitle}>{edu.university}</Text>
                <View style={styles.resumeCardFooterRow}>
                  {edu.graduationYear ? (
                    <Text style={styles.resumeCardDate}>
                      Class of {edu.graduationYear}
                    </Text>
                  ) : null}
                  {edu.gpa ? (
                    <Text style={styles.resumeCardDate}>GPA: {edu.gpa}</Text>
                  ) : null}
                </View>
              </View>
            ))}
          </View>
        )}

        {/* Certifications */}
        {certifications.length > 0 && (
          <View style={styles.section}>
            <View style={styles.resumeSectionHeader}>
              <Award size={15} color={Colors.ink} strokeWidth={2} />
              <Text style={[styles.sectionTitle, { marginBottom: 0 }]}>
                CERTIFICATIONS
              </Text>
            </View>
            <View style={styles.tagCloud}>
              {certifications.map((cert, idx) => (
                <View key={idx} style={styles.certBadge}>
                  <Text style={styles.certName}>{cert.name}</Text>
                  {cert.organization || cert.year ? (
                    <Text style={styles.certSub}>
                      {[cert.organization, cert.year].filter(Boolean).join(" • ")}
                    </Text>
                  ) : null}
                </View>
              ))}
            </View>
          </View>
        )}

        {/* Key Insights */}
        {insights.length > 0 && (
          <View style={styles.section}>
            <View style={styles.resumeSectionHeader}>
              <Text style={[styles.sectionTitle, { marginBottom: 0 }]}>
                KEY INSIGHTS
              </Text>
            </View>
            {insights.map(
              (insight: { question: string; answer: string }, idx: number) => (
                <View key={idx} style={styles.resumeCard}>
                  <Text style={styles.resumeCardTitle}>{insight.question}</Text>
                  <Text style={styles.resumeCardBody}>{insight.answer}</Text>
                </View>
              ),
            )}
          </View>
        )}

        {/* Languages */}
        {languages.length > 0 && (
          <View style={styles.section}>
            <View style={styles.resumeSectionHeader}>
              <Globe size={15} color={Colors.ink} strokeWidth={2} />
              <Text style={[styles.sectionTitle, { marginBottom: 0 }]}>
                LANGUAGES
              </Text>
            </View>
            <View style={styles.tagCloud}>
              {languages.map((lang, idx) => (
                <View key={idx} style={styles.langBadge}>
                  <Text style={styles.langName}>{lang.language}</Text>
                  {lang.proficiency ? (
                    <Text style={styles.langSub}>{lang.proficiency}</Text>
                  ) : null}
                </View>
              ))}
            </View>
          </View>
        )}

        {/* Achievements */}
        {achievements ? (
          <View style={styles.section}>
            <View style={styles.resumeSectionHeader}>
              <Text style={[styles.sectionTitle, { marginBottom: 0 }]}>
                ACHIEVEMENTS & AWARDS
              </Text>
            </View>
            <View style={styles.achievementsCard}>
              <ExpandableText style={styles.achievementsText} numberOfLines={5}>
                {achievements}
              </ExpandableText>
            </View>
          </View>
        ) : null}
      </ScreenContainer>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.paper,
    ...Platform.select({
      android: {
        paddingTop: StatusBar.currentHeight,
      },
    }),
  },
  scrollContent: {
    paddingHorizontal: 28,
    paddingTop: 20,
    paddingBottom: 140,
  },
  profileHeader: {
    alignItems: "center",
    marginBottom: 40,
    position: "relative",
  },
  backBtn: {
    position: "absolute",
    left: 0,
    top: 0,
    padding: 4,
    zIndex: 10,
  },
  avatarWrapper: {
    marginBottom: 20,
    position: "relative",
  },
  avatar: {
    width: 110,
    height: 110,
    borderRadius: 55,
    backgroundColor: Colors.offWhite,
  },
  name: {
    ...Type.title,
    fontSize: 28,
    lineHeight: 32,
    color: Colors.ink,
    textAlign: "center",
  },
  infoRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: 6,
  },
  infoText: {
    fontSize: 15,
    fontFamily: Fonts.sansSemiBold,
    color: Colors.ink,
    flexShrink: 1,
  },
  locationText: {
    fontSize: 14,
    color: Colors.faint,
    fontFamily: Fonts.sansMedium,
  },
  bio: {
    fontFamily: Fonts.sans,
    fontSize: 15,
    color: Colors.body,
    textAlign: "center",
    lineHeight: 22,
    marginTop: 16,
    paddingHorizontal: 10,
  },
  actionRow: {
    flexDirection: "row",
    gap: 12,
    marginTop: 24,
  },
  whiteBtn: {
    flexDirection: "row",
    backgroundColor: Colors.paper,
    paddingVertical: 12,
    paddingHorizontal: 20,
    borderRadius: 25,
    alignItems: "center",
    gap: 8,
    borderWidth: 1.5,
    borderColor: Colors.border,
  },
  whiteBtnText: {
    color: Colors.ink,
    fontFamily: Fonts.sansBold,
    fontSize: 14,
  },
  statsGrid: {
    flexDirection: "row",
    backgroundColor: Colors.offWhite,
    borderRadius: 24,
    padding: 24,
    marginBottom: 32,
  },
  statBox: {
    flex: 1,
    alignItems: "center",
  },
  // Matches the site's .stat-num (serif for stat/count displays).
  statValue: {
    fontFamily: Fonts.serif,
    fontSize: 22,
    color: Colors.ink,
  },
  statLabel: {
    fontSize: 10,
    fontFamily: Fonts.sansBold,
    color: Colors.faint,
    marginTop: 4,
    letterSpacing: 1,
  },
  loadingRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 16,
    paddingHorizontal: 4,
    marginBottom: 8,
  },
  loadingText: {
    fontSize: 13,
    color: Colors.muted,
    fontFamily: Fonts.sansSemiBold,
  },
  section: {
    marginBottom: 32,
  },
  sectionTitle: {
    fontSize: 13,
    fontFamily: Fonts.sansBold,
    color: Colors.faint,
    letterSpacing: 1.5,
    textTransform: "uppercase",
    marginBottom: 16,
  },
  tagCloud: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  tag: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
    backgroundColor: Colors.paper,
    borderWidth: 1.5,
    borderColor: Colors.border,
  },
  tagText: {
    fontSize: 14,
    fontFamily: Fonts.sansSemiBold,
    color: Colors.ink,
  },
  preferenceTag: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
    backgroundColor: Colors.surface,
    borderWidth: 1.5,
    borderColor: Colors.surface,
  },
  preferenceText: {
    fontSize: 14,
    fontFamily: Fonts.sansSemiBold,
    color: Colors.body,
  },
  roleTag: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
    backgroundColor: Colors.ink,
  },
  roleTagText: {
    fontSize: 14,
    fontFamily: Fonts.sansBold,
    color: Colors.paper,
  },
  // ── Resume section styles ──
  resumeSectionHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    marginBottom: 16,
  },
  resumeCard: {
    backgroundColor: Colors.offWhite,
    borderRadius: 16,
    padding: 18,
    marginBottom: 12,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  resumeCardRow: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "flex-start",
    marginBottom: 4,
  },
  resumeCardTitle: {
    fontSize: 15,
    fontFamily: Fonts.sansBold,
    color: Colors.ink,
    flex: 1,
    marginRight: 8,
  },
  resumeCardDate: {
    fontSize: 12,
    fontFamily: Fonts.sansSemiBold,
    color: Colors.muted,
  },
  resumeCardSubtitle: {
    fontSize: 14,
    fontFamily: Fonts.sansSemiBold,
    color: Colors.body,
    marginBottom: 6,
  },
  resumeCardBody: {
    fontFamily: Fonts.sans,
    fontSize: 13,
    color: Colors.body,
    lineHeight: 20,
    marginTop: 4,
  },
  resumeCardFooterRow: {
    flexDirection: "row",
    gap: 12,
    marginTop: 4,
  },
  certBadge: {
    backgroundColor: Colors.offWhite,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: Colors.border,
    marginBottom: 4,
  },
  certName: {
    fontSize: 14,
    fontFamily: Fonts.sansBold,
    color: Colors.ink,
  },
  certSub: {
    fontSize: 12,
    color: Colors.muted,
    fontFamily: Fonts.sansMedium,
    marginTop: 2,
  },
  langBadge: {
    backgroundColor: Colors.offWhite,
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderWidth: 1,
    borderColor: Colors.border,
    alignItems: "center",
    marginBottom: 4,
  },
  langName: {
    fontSize: 14,
    fontFamily: Fonts.sansBold,
    color: Colors.ink,
  },
  langSub: {
    fontSize: 12,
    color: Colors.muted,
    fontFamily: Fonts.sansMedium,
    marginTop: 2,
  },
  achievementsCard: {
    backgroundColor: Colors.offWhite,
    borderRadius: 16,
    padding: 18,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  achievementsText: {
    fontSize: 14,
    color: Colors.body,
    lineHeight: 22,
    fontFamily: Fonts.sansMedium,
  },

  // ── Avatar fallback ─────────────────────────────────────────────────────────
  avatarFallback: {
    alignItems: "center" as const,
    justifyContent: "center" as const,
    backgroundColor: Colors.surface,
  },
  avatarInitials: {
    fontSize: 40,
    fontFamily: Fonts.sansBold,
    color: Colors.ink,
  },

  // ── Stats divider ──────────────────────────────────────────────────────────────
  statDivider: {
    width: 1,
    backgroundColor: Colors.border,
    marginVertical: 4,
    alignSelf: "stretch" as const,
  },

  // ── Connected Via card ─────────────────────────────────────────────────────
  connectedCard: {
    flexDirection: "row" as const,
    alignItems: "center" as const,
    backgroundColor: Colors.offWhite,
    borderRadius: 18,
    padding: 16,
    gap: 12,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  connectedIconCircle: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: Colors.surface,
    alignItems: "center" as const,
    justifyContent: "center" as const,
  },
  connectedJobTitle: {
    fontSize: 15,
    fontFamily: Fonts.sansBold,
    color: Colors.ink,
  },
  connectedCompany: {
    fontSize: 13,
    fontFamily: Fonts.sansSemiBold,
    color: Colors.body,
    marginTop: 2,
  },
});
