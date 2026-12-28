// Full-screen Edit Resume editor. This is a presentational shell only —
// the actual list state (experiences/education/certs/languages) and the
// per-item edit/expand logic live in ProfileView and are shared with other
// parts of the profile, so they're passed in as render props rather than
// duplicated here. Achievements uses the same field-level tap-to-edit
// mechanism (editingField/tempValue/handleEditField/handleSaveField) as the
// Edit Profile screen, so that state is passed through too.

import { Briefcase, Edit, GraduationCap, Plus } from "@/components/ui/icons";
import React from "react";
import {
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import type {
  AutofillData,
  EducationEntry,
  ProfessionalExperience,
} from "@/stores/useUserProfileStore";
import { CharCounter } from "../ui/CharCounter";
import { EditorScreen } from "./EditorScreen";
import { SaveStatusPill } from "./SaveStatusPill";
import { useAutosaveStatus } from "./useAutosaveStatus";
import { Colors, Fonts } from "@/constants/theme";

interface Props {
  visible: boolean;
  onClose: () => void;
  /** The résumé upload/replace pipeline (dropzone, progress, success,
   * error states) — built and stateful in ProfileView, rendered at the
   * top of this editor. The hub's ledger row is the only other résumé
   * surface. */
  uploadSection?: React.ReactNode;
  professionalMissingCount: number;
  missingFieldLabels: string[];
  professionalExperiences: ProfessionalExperience[];
  educationEntries: EducationEntry[];
  certifications: AutofillData["certifications"];
  languages: AutofillData["languages"];
  achievements: string;
  editingField: string | null;
  tempValue: string;
  setTempValue: (value: string) => void;
  handleEditField: (field: string, currentValue: string) => void;
  handleSaveField: (field: string) => Promise<void>;
  renderExperienceCard: (experience: ProfessionalExperience) => React.ReactElement | null;
  renderEducationCard: (education: EducationEntry) => React.ReactElement | null;
  renderCertificationCard: (
    cert: AutofillData["certifications"][number],
    index: number,
  ) => React.ReactElement | null;
  renderLanguageCard: (
    lang: AutofillData["languages"][number],
    index: number,
  ) => React.ReactElement | null;
  handleAddExperience: () => void;
  handleAddEducation: () => void;
  handleAddCertification: () => void;
  handleAddLanguage: () => void;
}

export function ResumeScreen({
  visible,
  onClose,
  uploadSection,
  professionalMissingCount,
  missingFieldLabels,
  professionalExperiences,
  educationEntries,
  certifications,
  languages,
  achievements,
  editingField,
  tempValue,
  setTempValue,
  handleEditField,
  handleSaveField,
  renderExperienceCard,
  renderEducationCard,
  renderCertificationCard,
  renderLanguageCard,
  handleAddExperience,
  handleAddEducation,
  handleAddCertification,
  handleAddLanguage,
}: Props) {
  const { status, run } = useAutosaveStatus();
  return (
    <EditorScreen
      visible={visible}
      onClose={onClose}
      title="Edit résumé"
      headerRight={<SaveStatusPill status={status} />}
    >
      {professionalMissingCount > 0 && (
        <View style={styles.progressContainer}>
          <Text style={styles.progressText}>
            {professionalMissingCount} field
            {professionalMissingCount !== 1 ? "s" : ""} remaining:{" "}
            {missingFieldLabels.join(", ")}
          </Text>
          <View style={styles.progressBar}>
            <View
              style={[
                styles.progressFill,
                {
                  width: `${Math.max(0, 100 - (professionalMissingCount / 9) * 100)}%`,
                },
              ]}
            />
          </View>
        </View>
      )}

      {uploadSection}

      <Text style={styles.groupLabel}>PROFESSIONAL EXPERIENCE</Text>
      {professionalExperiences.length === 0 && (
        <View style={styles.emptyStateCard}>
          <Briefcase size={32} color={Colors.muted} />
          <Text style={styles.emptyStateText}>
            No work experience added yet.{"\n"}
            Add your professional experience here.
          </Text>
        </View>
      )}
      {professionalExperiences.map((exp, idx) => {
        const card = renderExperienceCard(exp);
        if (!card) return null;
        return React.cloneElement(card, { key: exp.id || `exp-${idx}` });
      })}
      <TouchableOpacity
        style={styles.addItemBtn}
        onPress={handleAddExperience}
        accessibilityRole="button"
      >
        <Plus color={Colors.ink} size={18} />
        <Text style={styles.addItemText}>Add work experience</Text>
      </TouchableOpacity>

      <Text style={styles.groupLabel}>EDUCATION</Text>
      {educationEntries.length === 0 && (
        <View style={styles.emptyStateCard}>
          <GraduationCap size={32} color={Colors.muted} />
          <Text style={styles.emptyStateText}>
            No education added yet.{"\n"}
            Add your degrees and schools here.
          </Text>
        </View>
      )}
      {educationEntries.map((entry, idx) => {
        const card = renderEducationCard(entry);
        if (!card) return null;
        return React.cloneElement(card, { key: entry.id || `edu-${idx}` });
      })}
      <TouchableOpacity
        style={styles.addItemBtn}
        onPress={handleAddEducation}
        accessibilityRole="button"
      >
        <Plus color={Colors.ink} size={18} />
        <Text style={styles.addItemText}>Add education</Text>
      </TouchableOpacity>

      <Text style={styles.groupLabel}>ADDITIONAL DETAILS</Text>

      <View style={styles.field}>
        <Text style={styles.fieldLabel}>CERTIFICATIONS & LICENSES</Text>
        {certifications.map((cert, index) => renderCertificationCard(cert, index))}
        <TouchableOpacity
        style={styles.addItemBtn}
        onPress={handleAddCertification}
        accessibilityRole="button"
      >
          <Plus color={Colors.ink} size={18} />
          <Text style={styles.addItemText}>Add certification</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.field}>
        <Text style={styles.fieldLabel}>LANGUAGES</Text>
        {languages.map((lang, index) => renderLanguageCard(lang, index))}
        <TouchableOpacity
        style={styles.addItemBtn}
        onPress={handleAddLanguage}
        accessibilityRole="button"
      >
          <Plus color={Colors.ink} size={18} />
          <Text style={styles.addItemText}>Add language</Text>
        </TouchableOpacity>
      </View>

      <View style={[styles.field, { marginBottom: 0 }]}>
        <Text style={styles.fieldLabel}>ACHIEVEMENTS & AWARDS</Text>
        {editingField === "achievements" ? (
          <View style={{ gap: 8 }}>
            <TextInput
              style={styles.bioInput}
              accessibilityLabel="Achievements and awards"
              value={tempValue}
              onChangeText={setTempValue}
              placeholder="Notable achievements, awards, publications, speaking engagements..."
              multiline
              maxLength={1000}
              autoCapitalize="sentences"
              autoFocus
              onBlur={() =>
                run(() => handleSaveField("achievements")).catch(() => {})
              }
            />
            <CharCounter count={tempValue.length} max={1000} />
          </View>
        ) : (
          <TouchableOpacity
            style={styles.fieldDisplay}
            accessibilityRole="button"
            accessibilityLabel={`Achievements and awards: ${achievements || "not set"}. Edit`}
            onPress={() => handleEditField("achievements", achievements)}
          >
            <Text style={styles.fieldText}>{achievements || "Not set"}</Text>
            <Edit color={Colors.body} size={16} />
          </TouchableOpacity>
        )}
      </View>
    </EditorScreen>
  );
}

const styles = StyleSheet.create({
  progressContainer: { marginBottom: 24 },
  progressText: { fontFamily: Fonts.sans, fontSize: 12, color: Colors.muted, marginBottom: 8, lineHeight: 17 },
  // Hairline, matching the site's .nav-bar/.sec-bar 2px progress language.
  progressBar: { height: 2, backgroundColor: Colors.border, borderRadius: 1, overflow: "hidden" },
  progressFill: { height: "100%", backgroundColor: Colors.ink, borderRadius: 2 },
  groupLabel: {
    fontSize: 12,
    fontFamily: Fonts.sansBold,
    color: Colors.muted,
    letterSpacing: 0.8,
    marginBottom: 10,
    marginTop: 20,
  },
  emptyStateCard: {
    backgroundColor: Colors.offWhite,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingVertical: 28,
    alignItems: "center",
    gap: 10,
    marginBottom: 12,
  },
  emptyStateText: {
    fontFamily: Fonts.sans,
    fontSize: 13,
    color: Colors.muted,
    textAlign: "center",
    lineHeight: 18,
  },
  addItemBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    borderWidth: 1,
    borderColor: Colors.ink,
    borderStyle: "dashed",
    borderRadius: 12,
    paddingVertical: 12,
    marginBottom: 12,
  },
  addItemText: { fontSize: 14, fontFamily: Fonts.sansBold, color: Colors.ink },
  field: { marginBottom: 24 },
  fieldLabel: {
    fontSize: 12,
    fontFamily: Fonts.sansBold,
    color: Colors.muted,
    letterSpacing: 0.6,
    marginBottom: 10,
  },
  fieldDisplay: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    backgroundColor: Colors.offWhite,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 12,
  },
  fieldText: { flex: 1, fontFamily: Fonts.sans, fontSize: 14, color: Colors.ink, lineHeight: 20 },
  bioInput: {
    backgroundColor: Colors.offWhite,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontFamily: Fonts.sans,
    fontSize: 14,
    color: Colors.ink,
    minHeight: 100,
    textAlignVertical: "top",
  },
});
