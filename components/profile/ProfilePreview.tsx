// ProfilePreview — the Profile tab's PREVIEW: you, as the other side meets
// you on their Home deck, drawn by the same components the deck uses
// (2026-12 rebuild — the old preview had fallen behind both decks):
//
//   applicant → the sponsor deck's hero card (SponsorApplicantCard). Its
//               data comes the way the deck's does: your OWN public profile
//               (GET /api/profiles/<you>/public/) through the deck's mapping
//               (enrichedFromPublicProfile), so the stat grid shows exactly
//               what sponsors receive — and nothing they don't. The parts
//               you edit on this screen (photo, bio, prompts, experience,
//               education, skills) come from local state so edits show at
//               once.
//   sponsor   → the applicant deck's role brief (JobBriefCard) for one of
//               your roles, with you as "your way in" and your answers as
//               the quote — applicants meet sponsors there now, not on the
//               retired Vouch section. A picker switches between your roles;
//               with none yet, an example role shows the frame.
//
// A still copy of the decision controls sits under each card, where it sits
// on the real screen. Purely presentational otherwise: nothing here writes.

import React, { useEffect, useMemo, useState } from "react";
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { JobBriefCard } from "@/components/home/applicant/JobBriefCard";
import { buildJobFacts } from "@/components/home/applicant/jobFacts";
import { DecisionPills } from "@/components/home/sponsor/DecisionPills";
import { SponsorApplicantCard } from "@/components/home/sponsor/SponsorApplicantCard";
import {
  enrichedFromPublicProfile,
  sponsorFromPublicProfile,
} from "@/components/home/sponsor/enrichedProfile";
import { buildApplicantFacts, buildFitSummary } from "@/components/home/sponsor/facts";
import { PILLS_CLEARANCE } from "@/components/home/sponsor/stageLayout";
import { Colors, Fonts } from "@/constants/theme";
import { getPublicProfile, type PublicProfileResponse } from "@/lib/api";
import { useJobsStore } from "@/stores/useJobsStore";
import type { Job } from "@/types/jobs";
import type {
  EnrichedApplicantProfile,
  ProfileDeckCard,
  ProfilePrompt,
} from "@/types/profiles";

export interface ProfilePreviewProps {
  userType: "applicant" | "sponsor";
  userId: string | null;
  /** How far the Profile scroll pads its column — cancelled so the card
   * gets the deck's own 16pt gutters. */
  bleed: number;
  name: string;
  photoUrl: string;
  /** "Austin, TX" — the screen's city/state. */
  location: string;
  bio: string;
  prompts: ProfilePrompt[];
  skills: string[];
  /** What you're looking for; empty when you haven't said. */
  desiredRole: string;
  experiences: EnrichedApplicantProfile["experiences"];
  education: EnrichedApplicantProfile["education"];
  certifications: EnrichedApplicantProfile["certifications"];
  languages: EnrichedApplicantProfile["languages"];
  achievements: string;
  /** Sponsor: your title at your company ("Design Manager"). */
  jobTitle: string;
  company: string;
}

/** Your public profile, fetched each time the preview opens (it's what the
 * other side's deck fetches). null until it lands, or if it fails — the
 * preview then shows only what's on this screen. */
function useOwnPublicProfile(userId: string | null) {
  const [pub, setPub] = useState<PublicProfileResponse | null>(null);
  useEffect(() => {
    if (!userId) return;
    let live = true;
    getPublicProfile(userId)
      .then((p) => {
        if (live) setPub(p);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [userId]);
  return pub;
}

function StillDecision({ acceptLabel }: { acceptLabel: string }) {
  return (
    <View
      style={styles.decision}
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <DecisionPills acceptLabel={acceptLabel} onPass={() => {}} onAccept={() => {}} disabled />
    </View>
  );
}

export function ProfilePreview(props: ProfilePreviewProps) {
  const pub = useOwnPublicProfile(props.userId);
  return (
    <View style={{ marginHorizontal: -props.bleed }}>
      <View style={[styles.band, { marginHorizontal: props.bleed }]}>
        <View style={styles.liveDot} />
        <Text style={styles.bandText}>
          {props.userType === "applicant"
            ? "LIVE · EXACTLY AS SPONSORS SEE YOU"
            : "LIVE · HOW APPLICANTS SEE YOUR ROLES"}
        </Text>
      </View>
      {props.userType === "applicant" ? (
        <ApplicantSide {...props} pub={pub} />
      ) : (
        <SponsorSide {...props} pub={pub} />
      )}
    </View>
  );
}

// ── Applicant: the sponsor deck's hero card ───────────────────────────────

/** POSITIONS[0] as the deck reads it: "" when none is saved, null when the
 * profile hasn't loaded (or didn't say). */
function savedPosition(pub: PublicProfileResponse | null): string | null {
  const raw = pub?.applicant_profile?.POSITIONS;
  if (raw == null) return null;
  try {
    const list: unknown = typeof raw === "string" ? JSON.parse(raw) : raw;
    return Array.isArray(list) ? String(list[0] ?? "") : null;
  } catch {
    return null;
  }
}

function ApplicantSide(p: ProfilePreviewProps & { pub: PublicProfileResponse | null }) {
  const facts = useMemo(() => {
    const card: ProfileDeckCard = {
      id: "me",
      USER_ID: "me",
      name: p.name,
      location: p.location,
      skills: p.skills,
      // The deck reads the saved position, so once it's here show that one.
      desiredRole: savedPosition(p.pub) ?? p.desiredRole,
      bio: p.bio,
      prompts: p.prompts,
      image: p.photoUrl,
      company: "",
    };
    // Server-only fields (years, current role, work style, comp, start,
    // level, city/state) exactly as the deck receives them; what this
    // screen edits, from this screen.
    const server = p.pub ? enrichedFromPublicProfile(p.pub) : null;
    const enriched: EnrichedApplicantProfile = {
      ...(server ?? {}),
      experiences: p.experiences,
      education: p.education,
      certifications: p.certifications,
      languages: p.languages,
      achievements: p.achievements,
      prompts: p.prompts,
      bio: p.bio,
      skills: p.skills,
    };
    return buildApplicantFacts(card, enriched);
  }, [p]);
  const fit = useMemo(() => buildFitSummary(facts, null), [facts]);

  return (
    <>
      <SponsorApplicantCard
        facts={facts}
        role={null}
        fit={fit}
        layout="hero"
        tail={24}
        afterOpening={<StillDecision acceptLabel="Connect" />}
      />
      <Text style={[styles.footnote, { marginHorizontal: p.bleed }]}>
        Sponsors also see which of their roles you&apos;re suggested for, on the
        photo. The buttons are for show.
      </Text>
    </>
  );
}

// ── Sponsor: the applicant deck's role brief ──────────────────────────────

function exampleRole(company: string): Job {
  return {
    id: "preview-example",
    title: "Your role",
    company: company || "Your company",
    location: "",
    locations: [],
    type: "",
    salary: "",
    salaryMin: null,
    salaryMax: null,
    salaryCurrency: null,
    postedAt: "",
    description: "",
    summary: "",
    skills: [],
    highlights: [],
    experienceLevel: "",
    workArrangement: "",
    isRemote: false,
    url: "",
    applicants: 0,
    image: "",
    currentSponsors: [],
    benefits: [],
  };
}

function SponsorSide(p: ProfilePreviewProps & { pub: PublicProfileResponse | null }) {
  const myJobs = useJobsStore((s) => s.myJobs);
  const activeId = useJobsStore((s) => s.activeSponsoredJobId);
  const roles = myJobs.filter((j) => !!j?.id && !!j?.title);
  const [pickedId, setPickedId] = useState<string | null>(null);
  const picked =
    roles.find((j) => String(j.id) === pickedId) ??
    roles.find((j) => String(j.id) === String(activeId ?? "")) ??
    roles[0] ??
    null;

  // Cheap to build, so no memo: the compiler can't preserve one keyed on
  // the whole props object anyway.
  const facts = (() => {
    const base = picked ?? exampleRole(p.company);
    const sp = p.pub?.sponsor_profile;
    // You, as the job's sponsor — the same fields the browse API sends
    // applicants (sponsorInfo): name, title, photo, tenure, referral.
    const job: Job = {
      ...base,
      isSponsored: true,
      sponsorInfo: {
        name: p.name,
        role: p.jobTitle,
        image: p.photoUrl,
        yearsAtCompany: sp?.DURATION || undefined,
        canRefer: sp?.REFERRAL_ELIGIBLE === true,
        userId: p.userId ?? undefined,
      },
    };
    const server = p.pub ? sponsorFromPublicProfile(p.pub) : null;
    return buildJobFacts(
      job,
      {
        bio: p.bio,
        insights: p.prompts,
        companiesCanReferTo: server?.companiesCanReferTo ?? [],
        verified: server?.verified ?? false,
      },
      null,
    );
  })();

  return (
    <>
      {roles.length > 1 ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.picker}
        >
          {roles.map((j) => {
            const on = picked != null && String(j.id) === String(picked.id);
            return (
              <TouchableOpacity
                key={String(j.id)}
                onPress={() => setPickedId(String(j.id))}
                style={[styles.pick, on && styles.pickOn]}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
              >
                <Text style={[styles.pickText, on && styles.pickTextOn]} numberOfLines={1}>
                  {j.title}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      ) : null}
      <JobBriefCard facts={facts} afterOpening={<StillDecision acceptLabel="Interested" />} />
      <Text style={[styles.footnote, { marginHorizontal: p.bleed }]}>
        {picked
          ? "Applicants meet you under every role you sponsor, and read your answers further down. The buttons are for show."
          : "An example role. Sponsor a role to see it here exactly as applicants do."}
      </Text>
    </>
  );
}

const styles = StyleSheet.create({
  band: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 7,
    marginTop: 18,
    marginBottom: 4,
  },
  liveDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: Colors.ink },
  bandText: {
    fontFamily: Fonts.sansSemiBold,
    fontSize: 11,
    letterSpacing: 1.5,
    color: Colors.muted,
  },
  decision: { paddingHorizontal: 16, marginTop: PILLS_CLEARANCE },
  picker: { paddingHorizontal: 16, paddingTop: 8, gap: 8 },
  pick: {
    height: 36,
    maxWidth: 220,
    paddingHorizontal: 14,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.paper,
    justifyContent: "center",
  },
  pickOn: { borderColor: Colors.ink, borderWidth: 1.5 },
  pickText: { fontFamily: Fonts.sansMedium, fontSize: 13, color: Colors.body },
  pickTextOn: { fontFamily: Fonts.sansSemiBold, color: Colors.ink },
  footnote: {
    fontFamily: Fonts.sans,
    fontSize: 13,
    lineHeight: 18,
    color: Colors.muted,
    textAlign: "center",
    marginTop: 20,
  },
});
