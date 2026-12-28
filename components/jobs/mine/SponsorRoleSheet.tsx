// SponsorRoleSheet — put your name on a role, in one sheet (2026-12).
//
// Replaces the three-screen wizard (radio groups, a Yes/No "can you
// provide a referral?", four insight cards, "Sponsorship Confirmed!").
// One tap for how you know the role; "I can refer" is already on, because
// that's the point of sponsoring; one optional line only you could write.

import { JOB_PROMPT_CATEGORIES, JOB_PROMPT_EXAMPLES } from "@/constants/prompts";
import type { Job } from "@/types/jobs";
import React, { useMemo, useState } from "react";
import {
  ActivityIndicator,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { PressableScale } from "@/components/ui/PressableScale";
import { AndroidInputFix, Colors, Fonts, Glass } from "@/constants/theme";
import { promptAnswersToInsights, type JobInsights } from "../create/jobPromptInsights";
import { openRoleMeta } from "./OpenRoles";
import { RELATIONSHIPS } from "./yourRoles";
import { RoleSheet } from "./RoleSheet";
import { SheetScrollView } from "@/components/ui/DismissibleSheet";
import { hitSlopTo44 } from "@/lib/responsive";

const PROMPTS = JOB_PROMPT_CATEGORIES.flatMap((c) => c.prompts);
const TAKE_MAX = 300;
/** The chips sit 8 apart: half the gap each, so neighbours don't overlap. */
const CHIP_SLOP = { top: 4, bottom: 4 };

/** "THE TEAM YOU'D JOIN" → "The team you'd join". */
export function promptLabel(q: string): string {
  const lower = q.toLowerCase();
  return (lower.charAt(0).toUpperCase() + lower.slice(1)).replace(/\bresume\b/g, "résumé");
}

export interface SponsorChoice {
  relationship: string;
  canRefer: boolean;
  insights: JobInsights;
}

export function SponsorRoleSheet({
  job,
  company,
  isSponsoring,
  onClose,
  onConfirm,
}: {
  job: Job | null;
  company: string;
  isSponsoring: boolean;
  onClose: () => void;
  onConfirm: (choice: SponsorChoice) => void;
}) {
  return (
    <RoleSheet visible={!!job} onClose={onClose} scrollDismiss fitsScreen locked={isSponsoring}>
      {job && (
        // Keyed by role so every open starts clean.
        <SponsorBody
          key={job.id}
          job={job}
          company={company}
          isSponsoring={isSponsoring}
          onConfirm={onConfirm}
        />
      )}
    </RoleSheet>
  );
}

function SponsorBody({
  job,
  company,
  isSponsoring,
  onConfirm,
}: {
  job: Job;
  company: string;
  isSponsoring: boolean;
  onConfirm: (choice: SponsorChoice) => void;
}) {
  const [relationship, setRelationship] = useState<string | null>(null);
  const [canRefer, setCanRefer] = useState(true);
  const [takeOpen, setTakeOpen] = useState(false);
  const [promptIdx, setPromptIdx] = useState(0);
  const [take, setTake] = useState("");
  const question = PROMPTS[promptIdx % PROMPTS.length] ?? "";
  const example = (JOB_PROMPT_EXAMPLES[question] || "").replace(/^e\.g\.,\s*/, "");
  const rels = useMemo(
    () =>
      RELATIONSHIPS.map((r) =>
        r.value === "Other" && company.trim()
          ? { ...r, label: `Elsewhere at ${company.trim()}` }
          : r,
      ),
    [company],
  );
  const meta = openRoleMeta(job);
  const ready = !!relationship && !isSponsoring;

  return (
    <>
      <SheetScrollView
        style={styles.scroll}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <Text style={styles.eyebrow}>SPONSOR THIS ROLE</Text>
        <Text style={styles.title} accessibilityRole="header">
          {job.title}
        </Text>
        {!!meta && <Text style={styles.meta}>{meta}</Text>}

        <Text style={styles.q}>How do you know this role?</Text>
        <View style={styles.chips} accessibilityRole="radiogroup">
          {rels.map((r) => {
            const on = relationship === r.value;
            return (
              <PressableScale
                key={r.value}
                onPress={() => setRelationship(r.value)}
                pressedScale={0.96}
                style={[styles.chip, on && styles.chipOn]}
                hitSlop={CHIP_SLOP}
                accessibilityRole="radio"
                accessibilityState={{ checked: on }}
              >
                <Text style={[styles.chipText, on && styles.chipTextOn]}>{r.label}</Text>
              </PressableScale>
            );
          })}
        </View>

        <View style={styles.referRow}>
          <View style={styles.flex}>
            <Text style={styles.referTitle}>I can refer someone for it</Text>
            <Text style={styles.referNote}>
              {canRefer
                ? "You're able to put someone forward for this role."
                : "You can't put someone forward for this role right now."}
            </Text>
          </View>
          <Switch
            value={canRefer}
            onValueChange={setCanRefer}
            trackColor={{ true: Colors.go, false: Colors.borderStrong }}
            accessibilityLabel="I can refer someone for it"
          />
        </View>

        {takeOpen ? null : (
          <TouchableOpacity
            style={styles.takeAdd}
            onPress={() => setTakeOpen(true)}
            activeOpacity={0.7}
            accessibilityRole="button"
          >
            <Text style={styles.takeAddTitle}>
              + Add your take <Text style={styles.optional}>· optional</Text>
            </Text>
            <Text style={styles.takeAddSub}>
              One line about the team only you could write. It&apos;s why
              applicants ask you.
            </Text>
          </TouchableOpacity>
        )}
      </SheetScrollView>

      {/* Below the scrolling part, so it stays in view above the keyboard. */}
      {takeOpen && (
        <View style={styles.takeBox}>
          <View style={styles.takeHead}>
            <Text style={styles.takeQ} numberOfLines={2}>
              {promptLabel(question)}
            </Text>
            <TouchableOpacity
              onPress={() => setPromptIdx((i) => i + 1)}
              hitSlop={hitSlopTo44(96, 17)}
              accessibilityRole="button"
            >
              <Text style={styles.takeSwap}>Another prompt</Text>
            </TouchableOpacity>
          </View>
          <TextInput
            style={styles.takeInput}
            value={take}
            onChangeText={setTake}
            placeholder={example ? `e.g., ${example}` : "One line about the team"}
            placeholderTextColor={Colors.faint}
            multiline
            autoFocus
            maxLength={TAKE_MAX}
            autoCapitalize="sentences"
            accessibilityLabel={promptLabel(question)}
          />
        </View>
      )}

      <PressableScale
        onPress={() => {
          if (!relationship || isSponsoring) return;
          onConfirm({
            relationship,
            canRefer,
            insights: promptAnswersToInsights(
              take.trim() ? [{ question, answer: take.trim() }] : [],
            ),
          });
        }}
        pressedScale={0.97}
        style={[styles.cta, !ready && styles.ctaOff]}
        accessibilityRole="button"
        accessibilityState={{ disabled: !ready }}
        accessibilityHint={relationship ? undefined : "Pick how you know the role first"}
      >
        {isSponsoring ? (
          <ActivityIndicator color={Colors.paper} />
        ) : (
          <Text style={[styles.ctaText, !ready && styles.ctaTextOff]}>Sponsor role</Text>
        )}
      </PressableScale>
      <Text style={styles.foot}>You can stop any time from the role&apos;s menu.</Text>
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  scroll: { flexGrow: 0 },
  eyebrow: { fontFamily: Fonts.sansMedium, fontSize: 12, letterSpacing: 2, color: Colors.muted, marginTop: 4 },
  title: { fontFamily: Fonts.serif, fontSize: 23, lineHeight: 28, color: Colors.ink, marginTop: 8 },
  meta: { fontFamily: Fonts.sans, fontSize: 13, color: Colors.muted, marginTop: 4 },
  q: { fontFamily: Fonts.sansSemiBold, fontSize: 14.5, color: Colors.ink, marginTop: 22 },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 10 },
  chip: {
    minHeight: 38,
    paddingHorizontal: 15,
    borderRadius: 19,
    backgroundColor: Glass.onPaper,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Glass.hairline,
    justifyContent: "center",
  },
  chipOn: { backgroundColor: Colors.ink, borderColor: Colors.ink },
  chipText: { fontFamily: Fonts.sansSemiBold, fontSize: 13.5, color: Colors.ink },
  chipTextOn: { color: Colors.paper },
  referRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginTop: 18,
    borderRadius: 18,
    backgroundColor: Glass.group,
    paddingVertical: 13,
    paddingHorizontal: 14,
  },
  referTitle: { fontFamily: Fonts.sansSemiBold, fontSize: 14.5, color: Colors.ink },
  referNote: { fontFamily: Fonts.sans, fontSize: 12.5, lineHeight: 17, color: Colors.muted, marginTop: 2 },
  takeAdd: {
    marginTop: 10,
    borderRadius: 18,
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: Colors.borderStrong,
    paddingVertical: 13,
    paddingHorizontal: 14,
  },
  takeAddTitle: { fontFamily: Fonts.sansSemiBold, fontSize: 14.5, color: Colors.ink },
  optional: { fontFamily: Fonts.sansMedium, color: Colors.muted },
  takeAddSub: { fontFamily: Fonts.sans, fontSize: 12.5, lineHeight: 17, color: Colors.muted, marginTop: 2 },
  takeBox: { marginTop: 10, borderRadius: 18, backgroundColor: Glass.group, paddingVertical: 12, paddingHorizontal: 14 },
  takeHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 },
  takeQ: { flex: 1, fontFamily: Fonts.sansSemiBold, fontSize: 13, color: Colors.body },
  takeSwap: { fontFamily: Fonts.sansSemiBold, fontSize: 12.5, color: Colors.body },
  takeInput: {
    minHeight: 64,
    marginTop: 6,
    fontFamily: Fonts.sans,
    fontSize: 15,
    lineHeight: 21,
    color: Colors.ink,
    ...AndroidInputFix,
    paddingVertical: 0,
    textAlignVertical: "top",
  },
  cta: {
    marginTop: 16,
    height: 54,
    borderRadius: 27,
    backgroundColor: Colors.ink,
    alignItems: "center",
    justifyContent: "center",
  },
  ctaOff: { backgroundColor: Colors.surface },
  ctaText: { fontFamily: Fonts.sansSemiBold, fontSize: 16, color: Colors.paper },
  ctaTextOff: { color: Colors.faint },
  foot: { fontFamily: Fonts.sans, fontSize: 12, color: Colors.muted, textAlign: "center", marginTop: 9 },
});
