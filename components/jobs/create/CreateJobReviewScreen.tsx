import { ChevronRight, Lock } from "@/components/ui/icons";
import React, { useEffect, useState } from "react";
import {
    ScrollView,
    StyleSheet,
    Text,
    TextInput,
    TouchableOpacity,
    View,
} from "react-native";
import { CreateJobStepHeader } from "./CreateJobStepHeader";
import { JobPreviewCard } from "./JobPreviewCard";
import { useKeyboardVisible } from "./useKeyboardVisible";
import { JOB_TYPES, jobTypeValue } from "../mine/yourRoles";
import { Colors, Fonts, Glass } from "@/constants/theme";
import type { ListingCompanyCheck } from "./listingCompany";

export interface EditableJobFields {
  title: string;
  company: string;
  location: string;
  salary: string;
  type: string;
  description: string;
}

interface CreateJobReviewScreenProps {
  visible: boolean;
  initial: EditableJobFields;
  /** True when the scrape found nothing — softens the framing so an empty
   * form doesn't read as a failure state. */
  wasAutoFilled: boolean;
  /** Whether the pasted link is a role at the sponsor's own company. */
  companyCheck: ListingCompanyCheck;
  /** Every edit as it's typed, so the flow knows there's work to lose. */
  onChange?: (fields: EditableJobFields) => void;
  onContinue: (fields: EditableJobFields) => void;
  onBack: () => void;
  onClose: () => void;
}

/**
 * Step 2 — the auto-filled (or blank) listing, fully editable before the
 * sponsor moves on. This is the "review" half of "review before you
 * commit": whatever the scrape got right stays, whatever it got wrong or
 * missed gets fixed here, in the same tap-a-field editor vocabulary as
 * Edit Profile.
 */
export function CreateJobReviewScreen({
  visible,
  initial,
  wasAutoFilled,
  companyCheck,
  onChange,
  onContinue,
  onBack,
  onClose,
}: CreateJobReviewScreenProps) {
  const [fields, setFields] = useState(initial);
  const keyboardVisible = useKeyboardVisible();
  // The description is the longest thing here and rarely needs fixing:
  // folded to a line until asked for. Missing, it has to be written (the
  // server won't take a role without one), so it opens.
  const [descOpen, setDescOpen] = useState(!initial.description.trim());

  // Re-seed local edit state whenever a fresh scrape result arrives.
  useEffect(() => {
    if (!visible) return;
    setFields(initial);
    setDescOpen(!initial.description.trim());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, initial]);

  if (!visible) return null;

  const set = (key: keyof EditableJobFields) => (value: string) => {
    const next = { ...fields, [key]: value };
    setFields(next);
    onChange?.(next);
  };

  const blocked = companyCheck.status !== "ok";
  const company = fields.company.trim();
  const desc = fields.description.trim();
  const canContinue =
    !blocked && fields.title.trim().length > 0 && company.length > 0 && desc.length > 0;
  const missing =
    blocked || !company || canContinue
      ? null
      : !fields.title.trim()
        ? "Add a title to continue."
        : "Add a short description to continue.";
  const words = desc ? desc.split(/\s+/).length : 0;

  return (
    <View style={styles.screen}>
      <CreateJobStepHeader
        title="Check the details"
        step={2}
        totalSteps={3}
        onBack={onBack}
        onClose={onClose}
      />
      {/* Keyboard avoidance is handled once at the flow root
          (CreateJobFlowScreen) — no per-screen KAV. */}
      <View style={styles.flex}>
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <JobPreviewCard fields={fields} pending={{}} />

          {companyCheck.status === "other-company" && (
            <View style={styles.notice} accessibilityRole="alert">
              <Text style={styles.noticeTitle}>
                {companyCheck.detectedCompany
                  ? `This looks like a role at ${companyCheck.detectedCompany}.`
                  : "This link looks like it's for another company."}
              </Text>
              <Text style={styles.noticeBody}>
                You can only post roles at {company}. Paste a link from{" "}
                {company}&apos;s careers page or job board.
              </Text>
              <TouchableOpacity
                style={styles.noticeAction}
                onPress={onBack}
                accessibilityRole="button"
                activeOpacity={0.85}
              >
                <Text style={styles.noticeActionText}>Paste a different link</Text>
              </TouchableOpacity>
            </View>
          )}
          {companyCheck.status === "no-company" && (
            <View style={styles.notice} accessibilityRole="alert">
              <Text style={styles.noticeTitle}>Add your company first.</Text>
              <Text style={styles.noticeBody}>
                Roles are posted for the company you work at. Add it in
                Account, under Edit profile, then come back to post this role.
              </Text>
            </View>
          )}

          <Text style={styles.helperText}>
            {wasAutoFilled
              ? "Here's what we found. Fix anything that's off before it goes live."
              : "We couldn't auto-read this page. Fill in the basics below."}
          </Text>

          <Field
            label="Title"
            required
            value={fields.title}
            onChangeText={set("title")}
            autoCapitalize="words"
          />
          {/* Locked: a listing is always for the sponsor's own company. */}
          {company ? (
            <View style={styles.field}>
              <View style={styles.fieldLabelRow}>
                <Text style={styles.fieldLabel}>Company</Text>
              </View>
              <View
                style={[styles.input, styles.lockedInput]}
                accessible
                accessibilityLabel={`Company, ${company}, locked`}
              >
                <Text style={styles.lockedText}>{company}</Text>
                <Lock color={Colors.muted} size={16} />
              </View>
              <Text style={styles.note}>
                Roles are posted for the company you work at.
              </Text>
            </View>
          ) : null}
          <Field
            label="Where"
            value={fields.location}
            onChangeText={set("location")}
            placeholder="e.g. New York, NY or Remote"
            autoCapitalize="words"
          />
          <Field
            label="Pay"
            value={fields.salary}
            onChangeText={set("salary")}
            placeholder="e.g. $120k–$150k"
          />
          <View style={styles.field}>
            <Text style={styles.fieldLabel}>Type</Text>
            <View style={styles.chips}>
              {JOB_TYPES.map((t) => {
                const on = jobTypeValue(fields.type) === t.value;
                return (
                  <TouchableOpacity
                    key={t.value}
                    style={[styles.chip, on && styles.chipOn]}
                    onPress={() => set("type")(on ? "" : t.label)}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: on }}
                    activeOpacity={0.85}
                  >
                    <Text style={[styles.chipText, on && styles.chipTextOn]}>{t.label}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
          {descOpen ? (
            <Field
              label="Description"
              required
              value={fields.description}
              onChangeText={set("description")}
              placeholder="What does this role involve?"
              multiline
              style={styles.descriptionInput}
            />
          ) : (
            <TouchableOpacity
              style={styles.fold}
              onPress={() => setDescOpen(true)}
              accessibilityRole="button"
              activeOpacity={0.85}
            >
              <View style={styles.flex}>
                <Text style={styles.foldTitle}>Description</Text>
                <Text style={styles.foldSub}>{words ? `${words} words` : "None yet"}</Text>
              </View>
              <Text style={styles.foldAction}>{words ? "Read or edit" : "Add"}</Text>
            </TouchableOpacity>
          )}
        </ScrollView>

        <View style={[styles.footer, keyboardVisible && styles.footerKeyboard]}>
          {!!missing && <Text style={styles.missing}>{missing}</Text>}
          <TouchableOpacity
            style={[styles.continueBtn, !canContinue && styles.continueBtnDisabled]}
            disabled={!canContinue}
            onPress={() => onContinue(fields)}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityState={{ disabled: !canContinue }}
          >
            <Text
              style={[
                styles.continueBtnText,
                !canContinue && styles.continueBtnTextDisabled,
              ]}
            >
              Continue
            </Text>
            {canContinue && <ChevronRight color={Colors.paper} size={18} />}
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );
}

function Field({
  label,
  required,
  value,
  onChangeText,
  style,
  ...inputProps
}: {
  label: string;
  required?: boolean;
  value: string;
  onChangeText: (v: string) => void;
  style?: object;
  placeholder?: string;
  autoCapitalize?: "words" | "none" | "sentences";
  multiline?: boolean;
}) {
  return (
    <View style={styles.field}>
      <View style={styles.fieldLabelRow}>
        <Text style={styles.fieldLabel}>{label}</Text>
        {required && <Text style={styles.requiredStar}>*</Text>}
      </View>
      <TextInput
        style={[styles.input, style]}
        value={value}
        onChangeText={onChangeText}
        placeholderTextColor={Colors.muted}
        accessibilityLabel={required ? `${label}, required` : label}
        {...inputProps}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.paper },
  flex: { flex: 1 },
  scrollContent: { paddingHorizontal: 24, paddingTop: 20, paddingBottom: 48 },
  // Serif-italic footnote — the house "honest aside" voice.
  helperText: {
    fontFamily: Fonts.serifItalic,
    fontSize: 13.5,
    color: Colors.muted,
    marginTop: 14,
    marginBottom: 22,
    lineHeight: 19,
  },
  field: { marginBottom: 20 },
  fieldLabelRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginBottom: 8,
  },
  // Sentence-case labels; caps are for eyebrows.
  fieldLabel: {
    fontSize: 13,
    fontFamily: Fonts.sansSemiBold,
    color: Colors.body,
  },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 10 },
  chip: {
    height: 36,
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
    borderRadius: 18,
    backgroundColor: Glass.group,
    paddingVertical: 13,
    paddingHorizontal: 15,
  },
  foldTitle: { fontFamily: Fonts.sansSemiBold, fontSize: 15, color: Colors.ink },
  foldSub: { fontFamily: Fonts.sans, fontSize: 12.5, color: Colors.muted, marginTop: 1 },
  foldAction: { fontFamily: Fonts.sansSemiBold, fontSize: 13.5, color: Colors.body },
  requiredStar: { fontSize: 13, color: Colors.danger, fontFamily: Fonts.sansBold },
  lockedInput: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  lockedText: { fontFamily: Fonts.sans, fontSize: 15, color: Colors.body },
  note: { fontFamily: Fonts.sans, fontSize: 12.5, color: Colors.muted, marginTop: 6, lineHeight: 17 },
  // The "wrong company" stop: a ruled box in ink, with one way out.
  notice: {
    borderWidth: 1,
    borderColor: Colors.ink,
    borderRadius: 14,
    padding: 16,
    marginTop: 18,
    gap: 6,
  },
  noticeTitle: {
    fontFamily: Fonts.serif,
    fontSize: 17,
    color: Colors.ink,
    lineHeight: 22,
  },
  noticeBody: { fontFamily: Fonts.sans, fontSize: 14, color: Colors.body, lineHeight: 20 },
  noticeAction: {
    alignSelf: "flex-start",
    marginTop: 8,
    backgroundColor: Colors.ink,
    borderRadius: 999,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  noticeActionText: {
    color: Colors.paper,
    fontSize: 14,
    fontFamily: Fonts.sansSemiBold,
  },
  // Letterpress rule-line inputs; the multiline description stays a
  // bounded area (an underline can't hold a paragraph).
  input: {
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
    paddingHorizontal: 2,
    paddingVertical: 11,
    fontFamily: Fonts.sans,
    fontSize: 15,
    color: Colors.ink,
  },
  descriptionInput: {
    minHeight: 110,
    textAlignVertical: "top",
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  footer: {
    paddingHorizontal: 24,
    paddingBottom: 24,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
  },
  missing: {
    fontFamily: Fonts.sansMedium,
    fontSize: 13,
    color: Colors.body,
    textAlign: "center",
    marginBottom: 10,
  },
  // The 24px bottom padding clears the home indicator when the keyboard is
  // down; once the keyboard is docked at the bottom, that same padding reads
  // as a dead gap between the button and the keyboard — drop it to a small
  // breathing margin instead.
  footerKeyboard: { paddingBottom: 12 },
  continueBtn: {
    flexDirection: "row",
    backgroundColor: Colors.ink,
    height: 54,
    borderRadius: 27,
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  continueBtnDisabled: { backgroundColor: Colors.border },
  continueBtnText: { color: Colors.paper, fontSize: 15.5, fontFamily: Fonts.sansBold },
  continueBtnTextDisabled: { color: Colors.faint },
});
