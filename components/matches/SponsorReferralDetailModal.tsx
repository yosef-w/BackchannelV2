import { MessageCircle } from "@/components/ui/icons";
import {
    getPublicProfile,
    type PublicProfileResponse,
} from "@/lib/api";
import { useToastStore } from "@/stores/useToastStore";
import { BlurView } from "expo-blur";
import React, { useEffect, useRef, useState } from "react";
import {
    StyleSheet,
    Text,
    TouchableOpacity,
 View } from "react-native";
import {
    DismissibleSheet,
    SheetScrollView,
} from "../ui/DismissibleSheet";
import {
    BarFooter,
    canvasSheet,
    PacketCard,
    PersonHero,
    QuietAction,
    RoleTicket,
    SectionCard,
    SkeletonCard,
    Timeline,
    type PacketField,
} from "./JobSheetKit";
import { stageInfo } from "../referrals/referralRows";
import { Referral } from "./matchesQueries";
import { afterReferredStep } from "./referralJourney";
import { modalStyles, useModalSizing } from "./sharedModalStyles";
import { Colors, Fonts } from "@/constants/theme";

interface SponsorReferralDetailModalProps {
  /** The submitted referral being viewed, or null when closed. */
  referral: Referral | null;
  onClose: () => void;
  /** Message the referred applicant (jobId, applicantUserId). */
  onMessage?: (jobId: string, userId: string) => void;
  /** Open the withdraw confirmation for this referral. */
  onWithdraw: (referral: Referral) => void;
}

/**
 * Sponsor-side referral detail — the permanent home of the referral
 * packet. The flow's receipt shows it once; this sheet (Matches →
 * Referrals → tap a row) holds it forever, so a sponsor can enter the
 * applicant into their company's ATS portal whenever they get around
 * to it. Applicant details are fetched fresh from the public profile.
 */
export function SponsorReferralDetailModal({
  referral,
  onClose,
  onMessage,
  onWithdraw,
}: SponsorReferralDetailModalProps) {
  const sizing = useModalSizing();
  const showToast = useToastStore((s) => s.showToast);
  const [profile, setProfile] = useState<PublicProfileResponse | null>(null);
  const [loading, setLoading] = useState(false);
  // Guards a slow fetch from landing on a different referral's sheet.
  const activeReferralId = useRef<string | null>(null);

  useEffect(() => {
    activeReferralId.current = referral?.referralId ?? null;
    setProfile(null);
    if (!referral?.applicantUserId) {
      setLoading(false);
      return;
    }
    const rid = referral.referralId;
    setLoading(true);
    getPublicProfile(String(referral.applicantUserId))
      .then((p) => {
        if (activeReferralId.current === rid) setProfile(p);
      })
      .catch((err) =>
        console.warn(
          "[SponsorReferralDetail] Failed to fetch applicant profile:",
          err,
        ),
      )
      .finally(() => {
        if (activeReferralId.current === rid) setLoading(false);
      });
  }, [referral]);

  return (
    <View
      style={modalStyles.modalOverlay}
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
        // Fixed height: the applicant's profile loads after the sheet opens,
        // and a content-sized sheet wedges at its first size and clips it.
        style={[modalStyles.modalContent, canvasSheet, modalStyles.modalContentTall, sizing.tall]}
      >
        {referral &&
          (() => {
            const r = referral;
            const isReferred = r.status === "REFERRED";
            const stage = stageInfo(r);
            const knownName =
              [r.applicantFirstName, r.applicantLastName]
                .filter(Boolean)
                .join(" ") ||
              `${profile?.FIRST_NAME || ""} ${profile?.LAST_NAME || ""}`.trim();
            const name = knownName || "Applicant";
            const currentRole =
              profile?.applicant_profile?.CURRENT_ROLE || "";
            const location = [profile?.CITY, profile?.STATE]
              .filter(Boolean)
              .join(", ");
            const industry = profile?.applicant_profile?.INDUSTRY || "";
            const yearsExp = profile?.applicant_profile?.YEARS_EXPERIENCE;
            const referredDate = r.createdAt
              ? new Date(r.createdAt).toLocaleDateString("en-US", {
                  month: "short",
                  day: "numeric",
                })
              : undefined;

            const packetFields: PacketField[] = [
              { label: "Name", value: name },
              // §Q — sponsor-only; PacketCard drops empty rows, so this
              // stays invisible until the backend value is present.
              { label: "Email", value: r.applicantEmail || "" },
              { label: "Role", value: currentRole },
              { label: "Location", value: location },
              { label: "Industry", value: industry },
              {
                label: "Experience",
                value: yearsExp ? `${yearsExp} years` : "",
              },
              { label: "Portfolio", value: profile?.PORTFOLIO_URL || "" },
              {
                label: "Referred for",
                value: [r.jobTitle, r.jobCompany].filter(Boolean).join(" at "),
              },
            ];

            return (
              <>
                <SheetScrollView
                  style={styles.scroll}
                  contentContainerStyle={{ paddingBottom: 16 }}
                >
                  <PersonHero
                    name={name}
                    image={r.applicantPhotoUrl || profile?.PHOTO_URL || undefined}
                    meta={currentRole || undefined}
                    location={location || undefined}
                    pill={
                      isReferred
                        ? {
                            label: stage.label,
                            tone:
                              stage.tone === "off"
                                ? ("muted" as const)
                                : ("active" as const),
                          }
                        : { label: "Withdrawn", tone: "muted" as const }
                    }
                    onClose={onClose}
                  />

                  {!!(r.jobTitle || r.jobCompany) && (
                    <RoleTicket
                      label="Referred for"
                      title={r.jobTitle || "A role"}
                      company={r.jobCompany || undefined}
                      logoUrl={r.jobLogoUrl}
                    />
                  )}

                  {isReferred && (
                    <Timeline
                      steps={[
                        {
                          label: "Referred",
                          sub: referredDate,
                          state: "done",
                        },
                        afterReferredStep(r),
                      ]}
                    />
                  )}

                  {loading && !profile ? (
                    <SkeletonCard title="Referral Packet" />
                  ) : (
                    <PacketCard
                      fields={packetFields}
                      onCopied={(what) =>
                        showToast(`${what} copied.`, "success")
                      }
                    />
                  )}

                  {!!r.referralNote && (
                    <SectionCard title="Your Note">
                      <Text style={styles.noteText}>
                        &ldquo;{r.referralNote}&rdquo;
                      </Text>
                    </SectionCard>
                  )}
                </SheetScrollView>

                <BarFooter
                  context={
                    referredDate
                      ? {
                          title: isReferred
                            ? `Referred ${referredDate}`
                            : "Withdrawn",
                          done: isReferred,
                        }
                      : undefined
                  }
                  button={
                    onMessage && r.jobId && r.applicantUserId
                      ? {
                          label: "Message",
                          icon: (
                            <MessageCircle
                              color={Colors.paper}
                              size={17}
                              strokeWidth={2.5}
                            />
                          ),
                          onPress: () => {
                            onClose();
                            onMessage(r.jobId, r.applicantUserId);
                          },
                        }
                      : { label: "Done", onPress: onClose }
                  }
                >
                  {isReferred && (
                    <QuietAction
                      label={
                        knownName
                          ? `Withdraw ${knownName.split(" ")[0]}'s referral`
                          : "Withdraw referral"
                      }
                      destructive
                      onPress={() => {
                        onClose();
                        onWithdraw(r);
                      }}
                    />
                  )}
                </BarFooter>
              </>
            );
          })()}
      </DismissibleSheet>
    </View>
  );
}

const styles = StyleSheet.create({
  // Fills the fixed-height sheet above the pinned action bar.
  scroll: { flex: 1 },
  noteText: {
    fontSize: 14,
    fontFamily: Fonts.sansMedium,
    color: Colors.body,
    lineHeight: 21,
  },
});
