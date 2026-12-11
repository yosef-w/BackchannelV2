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
import { useResponsive } from "@/lib/responsive";
import { Colors, Fonts } from "@/constants/theme";
import type { ListingCompanyCheck } from "./listingCompany";

/** Below this width (iPhone SE and similar), a placeholder like "Full-time"
 * no longer fits comfortably in a half-row field once the row's 12px gap
 * and the field's own padding are subtracted — stack Salary/Type instead
 * of squeezing them side by side. The current iPhone SE is 375pt wide in
 * portrait — this needs to clear that, not sit just under it. */
const NARROW_STACK_WIDTH = 400;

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
  onContinue: (fields: EditableJobFields) => void;
  onBack: () => void;
  onClose: () => void;
}

/**
 * Step 3 — the auto-filled (or blank) listing, fully editable before the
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
  onContinue,
  onBack,
  onClose,
}: CreateJobReviewScreenProps) {
  const [fields, setFields] = useState(initial);
  const keyboardVisible = useKeyboardVisible();
  const { width } = useResponsive();
  const stackSalaryType = width < NARROW_STACK_WIDTH;

  // Re-seed local edit state whenever a fresh scrape result arrives.
  useEffect(() => {
    if (visible) setFields(initial);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, initial.title, initial.company]);

  if (!visible) return null;

  const set = (key: keyof EditableJobFields) => (value: string) =>
    setFields((prev) => ({ ...prev, [key]: value }));

  const blocked = companyCheck.status !== "ok";
  const canContinue =
    !blocked && fields.title.trim().length > 0 && fields.company.trim().length > 0;
  const company = fields.company.trim();

  return (
    <View style={styles.screen}>
      <CreateJobStepHeader
        title="Review the Listing"
        step={3}
        totalSteps={4}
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
                <Text style={styles.noticeActionText}>PASTE A DIFFERENT LINK</Text>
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
            label="JOB TITLE"
            required
            value={fields.title}
            onChangeText={set("title")}
            autoCapitalize="words"
          />
          {/* Locked: a listing is always for the sponsor's own company. */}
          {company ? (
            <View style={styles.field}>
              <View style={styles.fieldLabelRow}>
                <Text style={styles.fieldLabel}>COMPANY</Text>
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
            label="LOCATION"
            value={fields.location}
            onChangeText={set("location")}
            placeholder="e.g. New York, NY or Remote"
            autoCapitalize="words"
          />
          {stackSalaryType ? (
            <>
              <Field
                label="SALARY"
                value={fields.salary}
                onChangeText={set("salary")}
                placeholder="e.g. $120k - $150k"
              />
              <Field
                label="TYPE"
                value={fields.type}
                onChangeText={set("type")}
                placeholder="Full-time"
                autoCapitalize="words"
              />
            </>
          ) : (
            <View style={styles.row}>
              <View style={styles.rowField}>
                <Field
                  label="SALARY"
                  value={fields.salary}
                  onChangeText={set("salary")}
                  placeholder="e.g. $120k - $150k"
                />
              </View>
              <View style={styles.rowField}>
                <Field
                  label="TYPE"
                  value={fields.type}
                  onChangeText={set("type")}
                  placeholder="Full-time"
                  autoCapitalize="words"
                />
              </View>
            </View>
          )}
          <Field
            label="DESCRIPTION"
            value={fields.description}
            onChangeText={set("description")}
            placeholder="What does this role involve?"
            multiline
            style={styles.descriptionInput}
          />
        </ScrollView>

        <View style={[styles.footer, keyboardVisible && styles.footerKeyboard]}>
          <TouchableOpacity
            style={[styles.continueBtn, !canContinue && styles.continueBtnDisabled]}
            disabled={!canContinue}
            onPress={() => onContinue(fields)}
            activeOpacity={0.85}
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
  row: { flexDirection: "row", gap: 12 },
  rowField: { flex: 1 },
  field: { marginBottom: 20 },
  fieldLabelRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginBottom: 8,
  },
  fieldLabel: {
    fontSize: 11,
    fontFamily: Fonts.sansBold,
    color: Colors.muted,
    letterSpacing: 1,
  },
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
    fontSize: 12,
    fontFamily: Fonts.sansBold,
    letterSpacing: 0.8,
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
