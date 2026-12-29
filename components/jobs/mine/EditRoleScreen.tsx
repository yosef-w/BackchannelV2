// EditRoleScreen — fix a role after it's posted (2026-12). Same fields the
// sponsor checked when adding it, saved through the edit endpoint that
// already existed (PATCH /api/jobs/<id>/edit/) but had no way in from the
// app. Only changed fields are sent.

import type { Job } from "@/types/jobs";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, StyleSheet, Switch, Text, TextInput, TouchableOpacity, View } from "react-native";
import { EditorScreen } from "@/components/profile/EditorScreen";
import { PressableScale } from "@/components/ui/PressableScale";
import { AndroidInputFix, Colors, Fonts, Glass } from "@/constants/theme";
import { confirmDiscard } from "../confirmDiscard";
import { JOB_TYPES, jobTypeValue, parseCurrency, parsePayRange, payText } from "./yourRoles";

export interface RoleEdits {
  title?: string;
  location?: string;
  description?: string;
  /** null clears it. */
  salary_min?: number | null;
  salary_max?: number | null;
  salary_currency?: string;
  employment_type?: string;
  remote_option?: boolean;
  work_arrangement?: string;
}

/** The pay field as it opens. */
const payOf = (job: Job) => payText(job.salaryMin, job.salaryMax, job.salaryCurrency);

/** The Remote switch as it opens. Hybrid roles can carry the remote flag
 * too, and saying "Remote" here would offer to save that. */
const remoteOf = (job: Job) =>
  // The feed also says "Remote OK".
  job.workArrangement ? /^remote/i.test(job.workArrangement) : !!job.isRemote;

/** The field shows rounded thousands, so a figure the sponsor left alone
 * comes back rounded: that's not a change. */
const sameAmount = (typed: number | null, stored: number | null) =>
  (typed || null) === (stored || null) ||
  (!!typed && !!stored && stored >= 1000 && typed === Math.round(stored / 1000) * 1000);

/** The fields that changed, in the edit endpoint's shape. Pure. */
export function roleEdits(
  job: Job,
  next: { title: string; location: string; pay: string; type: string | null; remote: boolean; description: string },
): RoleEdits {
  const out: RoleEdits = {};
  if (next.title.trim() && next.title.trim() !== job.title) out.title = next.title.trim();
  if (next.location.trim() !== (job.location || "")) out.location = next.location.trim();
  if (next.description.trim() !== (job.description || "").trim()) out.description = next.description.trim();
  // Untouched pay is never re-read: the text is rounded, the stored pay isn't.
  if (next.pay.trim() !== payOf(job)) {
    const pay = next.pay.trim() ? parsePayRange(next.pay) : { min: null, max: null };
    if (pay) {
      if (!sameAmount(pay.min, job.salaryMin)) out.salary_min = pay.min;
      if (!sameAmount(pay.max, job.salaryMax)) out.salary_max = pay.max;
      // "$" alone could be any dollar, but it does rule out euros and pounds.
      const leavesEuro = next.pay.includes("$") && /^(EUR|GBP)$/.test(job.salaryCurrency || "");
      const currency = parseCurrency(next.pay) ?? (leavesEuro ? "USD" : null);
      if (currency && currency !== (job.salaryCurrency || "USD")) out.salary_currency = currency;
    }
  }
  if (next.type && next.type !== jobTypeValue(job.type)) out.employment_type = next.type;
  if (next.remote !== remoteOf(job)) {
    out.remote_option = next.remote;
    // Applicants read the arrangement, so it has to agree with the switch.
    if (next.remote) out.work_arrangement = "Remote";
    else if (/remote/i.test(job.workArrangement || "")) out.work_arrangement = "";
  }
  return out;
}

export function EditRoleScreen({
  job,
  isSaving,
  onSave,
  onClose,
}: {
  job: Job | null;
  isSaving: boolean;
  onSave: (edits: RoleEdits) => void;
  onClose: () => void;
}) {
  // EditBody mounts per role and reports as soon as it does.
  const dirty = useRef(false);
  const reportDirty = useCallback((value: boolean) => {
    dirty.current = value;
  }, []);
  return (
    <EditorScreen
      visible={!!job}
      title="Edit details"
      onClose={() => confirmDiscard(dirty.current && !isSaving, "Discard your changes?", onClose)}
    >
      {job && (
        <EditBody key={job.id} job={job} isSaving={isSaving} onSave={onSave} onDirty={reportDirty} />
      )}
    </EditorScreen>
  );
}

function EditBody({
  job,
  isSaving,
  onSave,
  onDirty,
}: {
  job: Job;
  isSaving: boolean;
  onSave: (e: RoleEdits) => void;
  onDirty: (dirty: boolean) => void;
}) {
  const [title, setTitle] = useState(job.title);
  const [location, setLocation] = useState(job.location || "");
  const [pay, setPay] = useState(payOf(job));
  const [type, setType] = useState<string | null>(jobTypeValue(job.type));
  const [remote, setRemote] = useState(remoteOf(job));
  const [description, setDescription] = useState(job.description || "");
  const [descOpen, setDescOpen] = useState(false);
  const edits = roleEdits(job, { title, location, pay, type, remote, description });
  const changed = Object.keys(edits).length > 0;
  const payBad = pay.trim().length > 0 && pay.trim() !== payOf(job) && !parsePayRange(pay);
  // Neither an emptied title nor unreadable pay counts as an edit to save,
  // but both are typing they'd lose.
  const dirty = changed || payBad || title.trim() !== job.title.trim();
  useEffect(() => {
    onDirty(dirty);
    return () => onDirty(false);
  }, [dirty, onDirty]);
  const canSave = changed && !!title.trim() && !payBad && !isSaving;
  const words = description.trim() ? description.trim().split(/\s+/).length : 0;

  return (
    <View style={styles.wrap}>
      <Field label="Title">
        <TextInput style={styles.input} value={title} onChangeText={setTitle} autoCapitalize="words" accessibilityLabel="Title" />
        <Text style={styles.note}>At {job.company} · roles are posted for the company you work at</Text>
      </Field>
      <Field label="Where">
        <TextInput
          style={styles.input}
          value={location}
          onChangeText={setLocation}
          placeholder="City, ST"
          placeholderTextColor={Colors.faint}
          autoCapitalize="words"
          accessibilityLabel="Location"
        />
        <View style={styles.switchRow}>
          <Text style={styles.switchLabel}>Remote</Text>
          <Switch
            value={remote}
            onValueChange={setRemote}
            trackColor={{ true: Colors.go, false: Colors.borderStrong }}
            accessibilityLabel="Remote"
          />
        </View>
      </Field>
      <Field label="Pay">
        <TextInput
          style={styles.input}
          value={pay}
          onChangeText={setPay}
          placeholder="e.g. $140k–$170k"
          placeholderTextColor={Colors.faint}
          accessibilityLabel="Pay"
        />
        {payBad && <Text style={styles.warn}>Use a range like $140k–$170k.</Text>}
      </Field>
      <Field label="Type">
        <View style={styles.chips}>
          {JOB_TYPES.map((t) => {
            const on = type === t.value;
            return (
              <PressableScale
                key={t.value}
                onPress={() => setType(t.value)}
                pressedScale={0.96}
                style={[styles.chip, on && styles.chipOn]}
                accessibilityRole="radio"
                accessibilityState={{ checked: on }}
              >
                <Text style={[styles.chipText, on && styles.chipTextOn]}>{t.label}</Text>
              </PressableScale>
            );
          })}
        </View>
      </Field>
      {descOpen ? (
        <Field label="Description">
          <TextInput
            style={[styles.input, styles.desc]}
            value={description}
            onChangeText={setDescription}
            multiline
            accessibilityLabel="Description"
          />
        </Field>
      ) : (
        <TouchableOpacity style={styles.fold} onPress={() => setDescOpen(true)} accessibilityRole="button">
          <View style={styles.flex}>
            <Text style={styles.foldTitle}>Description</Text>
            <Text style={styles.foldSub}>{words ? `${words} words` : "None yet"}</Text>
          </View>
          <Text style={styles.foldAction}>Read or edit</Text>
        </TouchableOpacity>
      )}
      <PressableScale
        onPress={() => canSave && onSave(edits)}
        pressedScale={0.97}
        style={[styles.cta, !canSave && styles.ctaOff]}
        accessibilityRole="button"
        accessibilityState={{ disabled: !canSave }}
      >
        {isSaving ? (
          <ActivityIndicator color={Colors.paper} />
        ) : (
          <Text style={[styles.ctaText, !canSave && styles.ctaTextOff]}>Save</Text>
        )}
      </PressableScale>
    </View>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  wrap: { paddingBottom: 40 },
  field: { marginTop: 20 },
  label: { fontFamily: Fonts.sansSemiBold, fontSize: 13, color: Colors.body },
  input: {
    minHeight: 46,
    borderBottomWidth: 1.5,
    borderBottomColor: Colors.border,
    fontFamily: Fonts.sansMedium,
    fontSize: 16,
    color: Colors.ink,
    ...AndroidInputFix,
    paddingVertical: 0,
  },
  desc: { minHeight: 160, paddingTop: 10, textAlignVertical: "top", lineHeight: 22 },
  note: { fontFamily: Fonts.sans, fontSize: 12, color: Colors.muted, marginTop: 6 },
  warn: { fontFamily: Fonts.sansMedium, fontSize: 12.5, color: Colors.danger, marginTop: 6 },
  switchRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 12 },
  switchLabel: { fontFamily: Fonts.sansMedium, fontSize: 15, color: Colors.ink },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 10 },
  chip: {
    minHeight: 36,
    paddingHorizontal: 14,
    borderRadius: 18,
    backgroundColor: Glass.onPaper,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Glass.hairline,
    justifyContent: "center",
  },
  chipOn: { backgroundColor: Colors.ink, borderColor: Colors.ink },
  chipText: { fontFamily: Fonts.sansSemiBold, fontSize: 13.5, color: Colors.ink },
  chipTextOn: { color: Colors.paper },
  fold: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    marginTop: 22,
    borderRadius: 18,
    backgroundColor: Glass.group,
    paddingVertical: 13,
    paddingHorizontal: 15,
  },
  foldTitle: { fontFamily: Fonts.sansSemiBold, fontSize: 15, color: Colors.ink },
  foldSub: { fontFamily: Fonts.sans, fontSize: 12.5, color: Colors.muted, marginTop: 1 },
  foldAction: { fontFamily: Fonts.sansSemiBold, fontSize: 13.5, color: Colors.body },
  cta: {
    marginTop: 28,
    height: 52,
    borderRadius: 26,
    backgroundColor: Colors.ink,
    alignItems: "center",
    justifyContent: "center",
  },
  ctaOff: { backgroundColor: Colors.surface },
  ctaText: { fontFamily: Fonts.sansSemiBold, fontSize: 15.5, color: Colors.paper },
  ctaTextOff: { color: Colors.faint },
});
