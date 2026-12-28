import { formatServerDate } from "@/utils/serverTime";
import { Check, MessageCircle } from "@/components/ui/icons";
import { Colors } from "@/constants/theme";
import { reportUser } from "@/lib/api";
import { useQueryClient } from "@tanstack/react-query";
import { BlurView } from "expo-blur";
import React, { useState } from "react";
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
import { ReportUserSheet } from "../ui/ReportUserSheet";
import { useToastStore } from "@/stores/useToastStore";
import {
    BarFooter,
    canvasSheet,
    HostCard,
    PosterHero,
    QuietAction,
    ReadMoreText,
    SectionCard,
    SkeletonCard,
    SkillChips,
    StatStrip,
    Timeline,
} from "./JobSheetKit";
import { JobOpportunity, matchesScreenKeys } from "./matchesQueries";
import { modalStyles, useModalSizing } from "./sharedModalStyles";

interface JobDetailModalProps {
  /** The liked job whose detail is being viewed, or null when closed. */
  job: JobOpportunity | null;
  onClose: () => void;
  /** Wired only when the job is MATCHED — messages the sponsor. */
  onNavigateToMessages?: (jobId: string) => void;
  /**
   * Replaces the default Message/Waiting CTA. Used when this modal is
   * layered over another flow whose action should carry through — e.g. an
   * interested sponsor's job context, where the right action is "Connect",
   * not a waiting state.
   */
  cta?: {
    label: string;
    icon?: React.ReactNode;
    onPress: () => void;
    loading?: boolean;
  };
  /**
   * True while the caller is still fetching the full posting in the
   * background (thread strip / interested sponsor open with basics only).
   * Renders a skeleton where the details will land instead of letting
   * them pop in mid-read.
   */
  enriching?: boolean;
  /**
   * First name for the footer's "Matched with X · Message" — defaults to
   * the insider's. Pass it when the viewer IS the insider (a sponsor
   * looking at their own posting), where the person they'd message is the
   * matched applicant, not themselves.
   */
  messageName?: string;
  /** Skip the sheet's slide-in — pass when this modal is LAYERED over
   * another sheet (see DismissibleSheet.instant). */
  instant?: boolean;
}

/**
 * Liked-job detail sheet — Gallery layout: poster hero, App-Store stat
 * strip, the insider as an Airbnb-style host card, a vertical timeline,
 * and detail sections as floating cards on the soft canvas. The action
 * bar is pinned under the scroll with the current state spelled out.
 */
export function JobDetailModal({
  job,
  onClose,
  onNavigateToMessages,
  cta,
  enriching,
  messageName,
  instant,
}: JobDetailModalProps) {
  const sizing = useModalSizing();
  const matched = job?.status === "MATCHED";
  const counterpartFirstName =
    messageName ||
    (job && job.sponsorInfo.name && job.sponsorInfo.name !== "Sponsor"
      ? job.sponsorInfo.name.split(" ")[0]
      : "the sponsor");

  const [reportSheetOpen, setReportSheetOpen] = useState(false);
  const [isReporting, setIsReporting] = useState(false);
  const showToast = useToastStore((s) => s.showToast);
  const queryClient = useQueryClient();
  const sponsorUserId = job?.sponsorInfo.userId;

  const handleSubmitReport = async (
    reason: Parameters<typeof reportUser>[0]["reason"],
    detail: string,
  ) => {
    if (!sponsorUserId) return;
    setIsReporting(true);
    const ok = await reportUser({ reportedUserId: sponsorUserId, reason, detail });
    setIsReporting(false);
    setReportSheetOpen(false);
    if (ok) {
      showToast("Reported and blocked. You won't be shown to each other again.", "success");
      // The server ended everything between the two; drop them on screen too.
      queryClient.invalidateQueries({ queryKey: matchesScreenKeys.root });
      queryClient.invalidateQueries({ queryKey: ["conversations"] });
      onClose();
    } else {
      showToast(
        "Couldn't record your report. Please try again later.",
        "error",
      );
    }
  };

  const stats: { label: string; value: string }[] = [];
  if (job) {
    if (job.salary) {
      stats.push({ label: "Salary", value: job.salary });
    }
    if (job.experienceLevel)
      stats.push({ label: "Level", value: job.experienceLevel });
    if (job.workArrangement)
      stats.push({ label: "Setting", value: job.workArrangement });
    else if (job.type) stats.push({ label: "Type", value: job.type });
  }

  // Skeleton only while the details area would otherwise be empty; the
  // moment any real detail lands, the real sections take over.
  const showSkeleton =
    !!enriching &&
    !!job &&
    !job.description &&
    !job.coreResponsibilities &&
    job.skills.length === 0 &&
    job.benefits.length === 0;

  return (
    <>
    {/* Plain View, deliberately NOT a KeyboardAvoidingView: this sheet has
       no inputs, and opening it while the thread's keyboard was up made
       the KAV compress the overlay while the sheet kept its full-screen
       height cap — the bottom of the sheet (footer included) was clipped
       OUTSIDE the scroll view, which read as "modal stuck / can't scroll
       to the rest". Callers with a live keyboard also dismiss it. */}
    <View style={modalStyles.modalOverlay}>
      <TouchableOpacity
        style={StyleSheet.absoluteFill}
        activeOpacity={1}
        onPress={onClose}
      >
        <BlurView intensity={60} style={StyleSheet.absoluteFill} tint="dark" />
      </TouchableOpacity>

      <DismissibleSheet
        scrollDismiss
        instant={instant}
        onDismiss={onClose}
        style={[
          modalStyles.modalContent,
          canvasSheet,
          modalStyles.modalContentTall,
          sizing.content,
          sizing.tall,
        ]}
      >
        {job && (
          <>
            <SheetScrollView
              style={styles.scroll}
              contentContainerStyle={{ paddingBottom: 16 }}
            >
              <PosterHero
                logoUrl={job.companyLogoUrl}
                logoName={job.company}
                title={job.title}
                company={job.company}
                location={job.location}
                // REMOTE_OPTION is also set on hybrid roles; the Setting row says that.
                remote={job.remoteOption && job.workArrangement !== "Hybrid"}
                sourceUrl={job.url}
                onClose={onClose}
              />

              <StatStrip stats={stats} />

              {/* Enrichment skeleton — holds the details area's place while
                  the full posting loads. */}
              {showSkeleton && <SkeletonCard title="About the role" />}

              {!!job.description && (
                <SectionCard title="About the role">
                  <ReadMoreText text={job.description} />
                </SectionCard>
              )}

              {!!job.coreResponsibilities && (
                <SectionCard title="What you'll do">
                  <Text style={modalStyles.jobSectionText}>
                    {job.coreResponsibilities}
                  </Text>
                </SectionCard>
              )}

              {job.skills.length > 0 && (
                <SectionCard title="Skills">
                  <SkillChips skills={job.skills} />
                </SectionCard>
              )}

              {job.benefits.length > 0 && (
                <SectionCard title="Highlights">
                  {job.benefits.map((benefit, idx) => (
                    <View key={idx} style={modalStyles.benefitRow}>
                      <Check size={14} color={Colors.ink} />
                      <Text style={modalStyles.benefitText}>{benefit}</Text>
                    </View>
                  ))}
                </SectionCard>
              )}

              {/* The insider + journey close the sheet (PM feedback: the
                  role description is what a candidate reads first — it
                  moved up under the stats; the human context and the
                  progression state read as the wrap-up). */}
              <HostCard
                label="Your insider"
                name={job.sponsorInfo.name}
                role={
                  job.sponsorInfo.role !== "Sponsor"
                    ? job.sponsorInfo.role
                    : undefined
                }
                image={job.sponsorInfo.image}
                // No pill when messageName is set: the viewer is (or may
                // be) the insider themself, and "Matched with you" on your
                // own card reads wrong — the footer carries the state.
                pill={
                  matched && !cta && !messageName
                    ? { label: "Matched with you" }
                    : undefined
                }
              >
                {/* Only when there's an actual sponsor id to report AND the
                    viewer isn't the insider themself (messageName is set
                    when the viewer IS the sponsor looking at their own
                    posting — "Report yourself" makes no sense there). */}
                {!!sponsorUserId && !messageName && (
                  <View style={{ marginTop: 12, alignItems: "center" }}>
                    <QuietAction
                      label={`Report ${counterpartFirstName}`}
                      destructive
                      onPress={() => setReportSheetOpen(true)}
                    />
                  </View>
                )}
              </HostCard>

              {/* Journey — liked → matched → chat. Only for liked jobs
                  (layered contexts carry their own action via cta). */}
              {!!job.likedAt && !cta && (
                <Timeline
                  steps={[
                    {
                      label: "Interested",
                      sub: formatServerDate(job.likedAt) || undefined,
                      state: "done",
                    },
                    {
                      label: "Matched",
                      sub: matched ? undefined : "Waiting on the sponsor",
                      state: matched ? "done" : "active",
                    },
                    {
                      label: "Start the chat",
                      sub: matched ? "Unlocked" : "Unlocks on match",
                      state: matched ? "active" : "todo",
                    },
                  ]}
                />
              )}
            </SheetScrollView>

            {/* Action bar — the state and the action, always visible. */}
            {cta ? (
              <BarFooter
                button={{
                  label: cta.label,
                  icon: cta.icon,
                  onPress: cta.onPress,
                  loading: cta.loading,
                }}
              />
            ) : matched && onNavigateToMessages && !!job.jobId ? (
              <BarFooter
                context={{
                  title: `Matched with ${counterpartFirstName}`,
                  done: true,
                }}
                button={{
                  label: "Message",
                  icon: (
                    <MessageCircle color={Colors.paper} size={17} strokeWidth={2.5} />
                  ),
                  onPress: () => {
                    const jid = job.jobId as string;
                    onClose();
                    onNavigateToMessages(jid);
                  },
                }}
              />
            ) : (
              <BarFooter
                context={{
                  title: `Waiting on ${counterpartFirstName}`,
                  sub: "Chat unlocks when they accept",
                  waiting: true,
                }}
              />
            )}
          </>
        )}
      </DismissibleSheet>
    </View>

    <ReportUserSheet
      visible={reportSheetOpen}
      reportedName={counterpartFirstName}
      isSubmitting={isReporting}
      onSubmit={handleSubmitReport}
      onClose={() => setReportSheetOpen(false)}
    />
    </>
  );
}

const styles = StyleSheet.create({
  // flex: 1 (not just shrink) — the sheet is fixed-height now, so the
  // scroll fills it and the action bar stays pinned to the bottom.
  scroll: { flex: 1 },
});
