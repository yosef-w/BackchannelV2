// ProfileDetailSheet — the standardized bottom-sheet for surfacing a
// person's profile (applicant or sponsor) from various entry points in the
// app: matched cards on MatchesView, "Top Applicants" rows on JobsView,
// and the participant header in MessagesView threads.
//
// Why a shared component: we ended up with three near-identical modals
// that drifted in subtle ways (different paddings, different chip styles,
// different ways of rendering insights). Consolidating them keeps the
// experience consistent and means one place to update if we change the
// design language.
//
// The component handles its own public-profile fetch and loading state,
// so consumers just pass `userId` plus a small seed of fields they
// already know (name, image, current role/company) for immediate render
// while the richer fields arrive.

import { getPublicProfile, reportUser, type PublicProfileResponse } from "@/lib/api";
import {
  BarFooter,
  canvasSheet,
  PersonHero,
  QuietAction,
  ReadMoreText,
  RoleTicket,
  SectionCard,
  SkeletonCard,
  SkillChips,
} from "@/components/matches/JobSheetKit";
import { currentRoleText, experienceYearsText } from "@/components/matches/personFacts";
import { matchesScreenKeys } from "@/components/matches/matchesQueries";
import { candidateLocation } from "@/components/messages/referralCandidate";
import type { StatusTone } from "./StatusChip";
import { useQueryClient } from "@tanstack/react-query";
import React, { useEffect, useState } from "react";
import {
  Modal,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
  type ViewStyle,
} from "react-native";
import { BlurView } from "expo-blur";
import { DismissibleSheet, SheetScrollView } from "./DismissibleSheet";
import { ReportUserSheet } from "./ReportUserSheet";
import { useToastStore } from "@/stores/useToastStore";
import { Colors, Fonts, Radii } from "@/constants/theme";
import { sheetMaxHeight } from "@/lib/responsive";

export interface ProfileDetailSheetProps {
  visible: boolean;
  onDismiss: () => void;

  /** User id used to fetch the full public profile. */
  userId: string;

  /**
   * Which side of the marketplace this profile represents — drives which
   * fields we render below the hero (applicant: bio + skills + experience
   * + insights; sponsor: capability pills + companies-can-refer + sponsor
   * insights).
   */
  variant: "applicant" | "sponsor";

  /**
   * Seed data shown immediately while the public-profile fetch resolves.
   * If `userId` is empty (e.g., legacy match without a stored id), the
   * sheet renders only these fields and the fallback note.
   */
  initial: {
    name: string;
    image?: string;
    role?: string;
    company?: string;
  };

  /**
   * Optional small status pill rendered under the name (e.g., "Matched",
   * "Liked your role"). Default green when colors are omitted.
   */
  badge?: {
    label: string;
    tone?: StatusTone;
  };

  /**
   * Optional context card under the hero (e.g.,
   * "INTERESTED IN: Senior PM · Stripe"). Skipped when omitted.
   * When `logoUrl` is supplied (PR #62 logo pipeline), the company logo
   * is rendered alongside the text; otherwise the card stays text-only.
   */
  roleContext?: {
    label: string;
    title: string;
    company?: string;
    logoUrl?: string | null;
    /** When provided, the block becomes tappable (chevron affordance) —
     * e.g. opening the full job detail for the role a sponsor wants the
     * applicant for. */
    onPress?: () => void;
  };

  /** Required primary action button (pinned at the bottom). */
  primaryCta: {
    label: string;
    icon?: React.ReactNode;
    onPress: () => void;
    loading?: boolean;
    disabled?: boolean;
  };

  /**
   * Optional secondary action button rendered ABOVE the primary, with an
   * outline style. Used for e.g., "View Full Profile" sitting above a
   * primary "Provide Referral".
   */
  secondaryCta?: {
    label: string;
    icon?: React.ReactNode;
    onPress: () => void;
  };

  /**
   * Called after a report is successfully recorded — reporting also
   * blocks server-side (see lib/api.ts's reportUser doc comment), so a
   * caller showing this person in a list (matches, top applicants) will
   * usually want to remove them and close this sheet.
   */
  onReported?: () => void;

  /**
   * Hide the Report action. Defaults to shown — this is the one place
   * most profile views (matches, top applicants) can report someone at
   * all. The message-thread header is the one caller that opts out
   * (`false`): it already has its own report flow via ThreadMenuSheet
   * that's conversation-aware (closes the specific thread, moves it to
   * Past Connections) — this sheet's plain reportUser() call has no
   * conversationId and would leave that thread-specific bookkeeping
   * undone, so surfacing a second, less-complete report path there would
   * just be confusing.
   */
  showReportAction?: boolean;
}

// Helpers — parse JSON-encoded TEXT columns coming back from the Postgres
// adapter (it uppercases keys; values arrive as strings for variant
// columns like SKILLS, INSIGHTS, PROFESSIONAL_EXPERIENCES).
const parseJsonArray = <T,>(v: unknown): T[] => {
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
};

export function ProfileDetailSheet({
  visible,
  onDismiss,
  userId,
  variant,
  initial,
  badge,
  roleContext,
  primaryCta,
  secondaryCta,
  onReported,
  showReportAction = true,
}: ProfileDetailSheetProps) {
  const [profile, setProfile] = useState<PublicProfileResponse | null>(
    null,
  );
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const queryClient = useQueryClient();
  const [reportSheetOpen, setReportSheetOpen] = useState(false);
  const [isReporting, setIsReporting] = useState(false);
  const showToast = useToastStore((s) => s.showToast);
  // LIVE window height — a module-level Dimensions.get() snapshot froze at
  // launch and never re-measured after a rotation or Stage Manager resize.
  const { height: windowHeight } = useWindowDimensions();
  // Fixed height: the profile loads after the sheet opens, and a
  // content-sized sheet (min/max) wedges at its first size and clips what
  // arrives — the same bug the My Roles review sheet had.
  const dynamicSheet: ViewStyle = {
    height: sheetMaxHeight(windowHeight, 0.9),
  };

  // Re-fetch on every open so stale data doesn't linger across separate
  // profiles. Reset state on close so the next open shows the spinner
  // immediately instead of flashing the previous person's data.
  useEffect(() => {
    if (!visible) {
      setProfile(null);
      return;
    }
    if (!userId) return;
    let cancelled = false;
    setLoading(true);
    setFailed(false);
    getPublicProfile(userId)
      .then((p) => {
        if (!cancelled) setProfile(p);
      })
      .catch((err) => {
        console.warn("[ProfileDetailSheet] getPublicProfile failed:", err);
        if (!cancelled) setFailed(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [visible, userId]);

  // Derive the rich fields with sane fallbacks. The applicant_profile
  // shape comes from /api/profiles/<userId>/public/ and has the same
  // contract documented in lib/api.ts → getPublicProfile.
  const ap: Partial<NonNullable<PublicProfileResponse["applicant_profile"]>> =
    profile?.applicant_profile || {};
  const sp: Partial<NonNullable<PublicProfileResponse["sponsor_profile"]>> =
    profile?.sponsor_profile || {};
  const bio: string = profile?.BIO || "";
  const location = candidateLocation(profile);
  const skills: string[] = parseJsonArray(ap.SKILLS);
  const insights = (
    variant === "applicant" ? parseJsonArray(ap.INSIGHTS) : sp.INSIGHTS || []
  ) as Array<{ question: string; answer: string }>;
  const yearsText = experienceYearsText(profile);
  const years = yearsText ? `${yearsText} of experience` : "";

  // Sponsor-variant fields
  const sponsorCapabilities = {
    openToReferrals: !!sp.OPEN_TO_REFERRALS,
    financialReward: !!sp.FINANCIAL_REWARD,
    duration: sp.DURATION || "",
  };
  const canReferTo: string[] = Array.isArray(sp.COMPANIES_CAN_REFER_TO)
    ? sp.COMPANIES_CAN_REFER_TO
    : [];

  // Effective values — fetched data wins, initial seed is the fallback.
  const displayedRole =
    variant === "applicant"
      ? currentRoleText(profile) || initial.role || ""
      : sp.JOB_TITLE || initial.role || "";
  const displayedCompany =
    variant === "applicant"
      ? initial.company || ""
      : sp.COMPANY || initial.company || "";

  const isEmpty =
    !bio &&
    !years &&
    skills.length === 0 &&
    insights.length === 0 &&
    !sponsorCapabilities.openToReferrals &&
    !sponsorCapabilities.financialReward &&
    !sponsorCapabilities.duration &&
    canReferTo.length === 0;

  const firstName = initial.name?.split(" ")[0] || "this person";

  const handleSubmitReport = async (
    reason: Parameters<typeof reportUser>[0]["reason"],
    detail: string,
  ) => {
    if (!userId) return;
    setIsReporting(true);
    const ok = await reportUser({ reportedUserId: userId, reason, detail });
    setIsReporting(false);
    setReportSheetOpen(false);
    if (ok) {
      showToast(`Reported and blocked. You won't be shown to each other again.`, "success");
      // The server ended everything between the two; drop them on screen too.
      queryClient.invalidateQueries({ queryKey: matchesScreenKeys.root });
      queryClient.invalidateQueries({ queryKey: ["conversations"] });
      onDismiss();
      onReported?.();
    } else {
      showToast(
        "Couldn't record your report. Please try again later.",
        "error",
      );
    }
  };

  return (
    <Modal visible={visible} transparent animationType="none" onRequestClose={onDismiss}>
      <View
        style={styles.overlay}
      >
        <TouchableOpacity
          style={StyleSheet.absoluteFill}
          activeOpacity={1}
          onPress={onDismiss}
        >
          <BlurView
            intensity={60}
            style={StyleSheet.absoluteFill}
            tint="dark"
          />
        </TouchableOpacity>

        <DismissibleSheet
          scrollDismiss
          onDismiss={onDismiss}
          style={{ ...styles.sheet, ...dynamicSheet, ...canvasSheet }}
        >
          <View style={{ flex: 1 }}>
            <SheetScrollView
              contentContainerStyle={{ paddingBottom: 16 }}
              style={{ flexShrink: 1, flexGrow: 1 }}
            >
              {/* ── Hero — photo-forward, centered on a poster card. ── */}
              <PersonHero
                name={initial.name}
                image={initial.image}
                meta={
                  [displayedRole, displayedCompany]
                    .filter(Boolean)
                    .join(" · ") || undefined
                }
                location={location || undefined}
                // Tenure/experience live on the person's hero card — a lone
                // fact pill floating between content cards read as noise.
                // DURATION is the sponsor's "How long have you worked
                // there?" answer, so it gets the company for context.
                infoPill={
                  variant === "sponsor" && sponsorCapabilities.duration
                    ? `${sponsorCapabilities.duration} at ${displayedCompany || "their company"}`
                    : variant === "applicant" && years
                      ? years
                      : undefined
                }
                pill={badge}
                onClose={onDismiss}
              />

              {/* ── Role context — a tappable role ticket; lands on the
                  job sheet when wired. ── */}
              {roleContext && (
                <RoleTicket
                  label={roleContext.label}
                  title={roleContext.title}
                  company={roleContext.company}
                  logoUrl={roleContext.logoUrl}
                  onPress={roleContext.onPress}
                />
              )}

              {/* ── Loading or content ────────────────────────────── */}
              {loading && isEmpty ? (
                // Skeleton cards where About and Insights will land —
                // same loading language as every other Gallery sheet.
                <>
                  <SkeletonCard title="About" />
                  <SkeletonCard title="Insights" />
                </>
              ) : (
                <>
                  {/* About / bio — collapses past ~280 chars so long bios
                      don't wall off the rest of the profile. */}
                  {!!bio && (
                    <SectionCard title="About">
                      <ReadMoreText text={bio} />
                    </SectionCard>
                  )}

                  {/* Sponsor: capability pills (tenure moved to the hero) */}
                  {variant === "sponsor" &&
                    (sponsorCapabilities.openToReferrals ||
                      sponsorCapabilities.financialReward) && (
                      <View style={styles.capRow}>
                        {sponsorCapabilities.openToReferrals && (
                          <View style={styles.capPill}>
                            <Text style={styles.capPillText}>
                              Open to referrals
                            </Text>
                          </View>
                        )}
                        {sponsorCapabilities.financialReward && (
                          <View style={styles.capPill}>
                            <Text style={styles.capPillText}>
                              Referral bonus
                            </Text>
                          </View>
                        )}
                      </View>
                    )}

                  {/* Applicant skills */}
                  {variant === "applicant" && skills.length > 0 && (
                    <SectionCard title="Skills">
                      <SkillChips skills={skills} />
                    </SectionCard>
                  )}

                  {/* Sponsor: companies can refer to */}
                  {variant === "sponsor" && canReferTo.length > 0 && (
                    <SectionCard title="Can refer to">
                      <View style={styles.chipRow}>
                        {canReferTo.map((c, i) => (
                          <View key={i} style={styles.darkChip}>
                            <Text style={styles.darkChipText}>{c}</Text>
                          </View>
                        ))}
                      </View>
                    </SectionCard>
                  )}

                  {/* Insights (Q&A prompts) — Hinge-style, each on its own
                      soft inset inside the card. */}
                  {insights.length > 0 && (
                    <SectionCard title="Insights">
                      {insights.map((p, i) => (
                        <View
                          key={i}
                          style={[
                            styles.insightCard,
                            i === insights.length - 1 && { marginBottom: 0 },
                          ]}
                        >
                          <Text style={styles.insightQ}>{p.question}</Text>
                          <Text style={styles.insightA}>{p.answer}</Text>
                        </View>
                      ))}
                    </SectionCard>
                  )}

                  {/* Empty fallback */}
                  {!loading && isEmpty && (
                    <SectionCard>
                      <Text style={styles.fallbackText}>
                        {failed
                          ? "Couldn't load this profile. Close it and try again."
                          : `${firstName} hasn't filled out a profile yet.`}
                      </Text>
                    </SectionCard>
                  )}
                </>
              )}

              {/* Report — quiet, at the end, below the primary CTAs'
                  visual weight (the same "destructive actions don't
                  compete with the primary action" convention used
                  throughout this app). This is the one report entry point
                  most profile views (matches, top applicants) have at
                  all — see the audit note on showReportAction above. */}
              {showReportAction && !!userId && (
                <View style={styles.reportRow}>
                  <QuietAction
                    label={`Report ${firstName}`}
                    destructive
                    onPress={() => setReportSheetOpen(true)}
                  />
                </View>
              )}
            </SheetScrollView>

            {/* ── Pinned action bar — primary pill, secondary outlined
                below it when present. ── */}
            <BarFooter
              button={{
                label: primaryCta.label,
                icon: primaryCta.icon,
                onPress: primaryCta.onPress,
                loading: primaryCta.loading,
                disabled: primaryCta.disabled,
                spinnerOnLoading: true,
              }}
            >
              {secondaryCta && (
                <QuietAction
                  label={secondaryCta.label}
                  onPress={secondaryCta.onPress}
                />
              )}
            </BarFooter>
          </View>
        </DismissibleSheet>
      </View>

      <ReportUserSheet
        visible={reportSheetOpen}
        reportedName={firstName}
        isSubmitting={isReporting}
        onSubmit={handleSubmitReport}
        onClose={() => setReportSheetOpen(false)}
      />
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: "flex-end" },
  reportRow: { alignItems: "center", marginTop: 4, marginBottom: 8 },
  sheet: {
    backgroundColor: Colors.paper,
    borderTopLeftRadius: Radii.xl,
    borderTopRightRadius: Radii.xl,
    // Gripper hugs the sheet edge (PM: it floated too far down) —
    // 12 matches the sheets that already looked right.
    paddingTop: 12,
    paddingHorizontal: 28,
    paddingBottom: 40,
  },
  // Pill rows float directly on the canvas under the centered hero, so
  // they center too — left-aligned they read as misplaced.
  capRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    justifyContent: "center",
    gap: 8,
    marginBottom: 16,
  },
  // Chips match the kit's SkillChips: pill radius, tint fill, no border.
  // Chip radius = half the one-line height (6 + 16 + 6): a pill on one
  // line, a rounded rectangle when long text wraps (999 made an oval).
  capPill: {
    backgroundColor: Colors.surface,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 6,
    maxWidth: "100%",
  },
  capPillText: { fontSize: 12, lineHeight: 16, fontFamily: Fonts.sansBold, color: Colors.body },
  chipRow: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  // Light chips — chips are information, not the star; black is reserved
  // for display type and the CTA pill.
  darkChip: {
    backgroundColor: Colors.surface,
    borderRadius: 14,
    paddingHorizontal: 12,
    paddingVertical: 6,
    maxWidth: "100%",
  },
  darkChipText: { fontSize: 12, lineHeight: 16, fontFamily: Fonts.sansBold, color: Colors.ink },
  // Flat blocks between hairlines, not tinted inset boxes.
  insightCard: {
    borderTopWidth: 1,
    borderTopColor: Colors.border,
    paddingVertical: 12,
  },
  insightQ: {
    fontSize: 12,
    fontFamily: Fonts.sansBold,
    color: Colors.muted,
    letterSpacing: 0.8,
    marginBottom: 6,
    textTransform: "uppercase",
  },
  insightA: {
    fontSize: 14,
    fontFamily: Fonts.sansMedium,
    color: Colors.ink,
    lineHeight: 20,
  },
  fallbackText: {
    fontSize: 13,
    color: Colors.body,
    fontFamily: Fonts.sansMedium,
    lineHeight: 19,
  },
});
