// Full-screen Edit Profile editor — autosave on blur. Every field is always
// editable (no more tap-to-edit-then-checkmark), and each one saves itself
// the moment focus leaves it, mirroring NotificationsScreen/ResumeScreen's
// header "Saved" pill. Tags and work-preference checkboxes already saved
// themselves immediately before this redesign, so those interactions are
// unchanged — only the plain text/select fields gained the always-visible +
// onBlur-save treatment.
//
// Location is a single "City, State" field (Places `mode="city"`), matching
// onboarding (ApplicantQuestionnaire) exactly — the product only ever reads
// city for matching/display (see utils/profileCompletion.ts), so there's no
// separate street/zip/country UI here anymore.
//
// State/handlers that persist to the backend (handleSaveField, tag
// handlers) still live in ProfileView because they're shared with
// ResumeScreen's Achievements field — this screen only owns the local text
// values while the user is typing.

import { Check, Lock, MapPin, Plus, X } from "@/components/ui/icons";
import React, { useEffect, useState } from "react";
import {
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { GOOGLE_PLACES_API_KEY } from "@/constants/config";
import { TENURE_OPTIONS, WORK_PREFERENCE_OPTIONS } from "@/constants/profileOptions";
import { ALL_SKILLS } from "@/constants/skills";
import { AutocompleteInput } from "../ui/AutocompleteInput";
import { CharCounter } from "../ui/CharCounter";
import { PlacesAutocomplete } from "../ui/PlacesAutocomplete";
import { EditorScreen } from "./EditorScreen";
import { SaveStatusPill } from "./SaveStatusPill";
import { useAutosaveStatus } from "./useAutosaveStatus";
import { AndroidInputFix, Colors, Fonts } from "@/constants/theme";
import { hitSlopTo44 } from "@/lib/responsive";
import { FIELD_LIMITS } from "@/lib/validation";

interface Props {
  visible: boolean;
  onClose: () => void;
  userType: "applicant" | "sponsor";
  isFieldMissing: (field: string) => boolean;
  personalMissingCount: number;
  missingFieldLabels: string[];

  firstName: string;
  lastName: string;
  role: string;
  company: string;
  /** How long a sponsor has been there; one of TENURE_OPTIONS. */
  yearsAtCompany: string;
  workEmailVerified: boolean;
  email: string;
  workEmail: string;
  bio: string;
  location: string;
  expertise: string[];
  workPreferences: string[];
  desiredRoles: string[];

  onSaveField: (field: string, value: string) => Promise<void>;
  onSaveLocation: (location: string) => Promise<void>;
  onAddTag: (
    type: "expertise" | "workPreferences" | "desiredRoles",
    value?: string,
  ) => Promise<void>;
  onRemoveTag: (
    type: "expertise" | "workPreferences" | "desiredRoles",
    index: number,
  ) => Promise<void>;
  onToggleWorkPreference: (preference: string) => Promise<void>;
}

export function EditProfileScreen({
  visible,
  onClose,
  userType,
  isFieldMissing,
  personalMissingCount,
  missingFieldLabels,
  firstName,
  lastName,
  role,
  company,
  yearsAtCompany,
  workEmailVerified,
  email,
  workEmail,
  bio,
  location,
  expertise,
  workPreferences,
  desiredRoles,
  onSaveField,
  onSaveLocation,
  onAddTag,
  onRemoveTag,
  onToggleWorkPreference,
}: Props) {
  const { status, run } = useAutosaveStatus();
  const [local, setLocal] = useState({
    firstName,
    lastName,
    role,
    company,
    bio,
    location,
  });
  const [locationManual, setLocationManual] = useState(false);
  const [newTag, setNewTag] = useState("");
  const [newRoleTag, setNewRoleTag] = useState("");

  // Re-sync local text state whenever the screen opens, so it reflects the
  // latest store values rather than whatever was left over from last time.
  useEffect(() => {
    if (visible) {
      setLocal({
        firstName,
        lastName,
        role,
        company,
        bio,
        location,
      });
      setLocationManual(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const saved = { firstName, lastName, role, company, bio, location };
  const set = (key: keyof typeof local) => (value: string) =>
    setLocal((prev) => ({ ...prev, [key]: value }));

  const saveOnBlur = (field: string, key: keyof typeof local) => () => {
    const value = local[key];
    // Just passing through: nothing changed, so nothing to save or announce.
    if (value.trim() === saved[key].trim()) return;
    // run() re-throws on failure (its own contract, so it can distinguish
    // "saved" from "error" for the header's SaveStatusPill) — nothing
    // further needs to happen with that rejection here: onSaveField
    // already showed its own toast, and the pill already reflects the
    // failure via run()'s own state. Left uncaught, this surfaced as an
    // unhandled promise rejection on every validation failure or save
    // error once onSaveField started actually throwing for those cases.
    run(() => onSaveField(field, value)).catch(() => {});
  };

  // An emptied field goes back to the saved city (the save explains why);
  // anything typed stays put on a failure, ready to try again.
  // Resolves false on a failure so the field knows to try again.
  const saveLocation = (value: string): Promise<boolean> => {
    set("location")(value);
    return run(() => onSaveLocation(value)).then(
      () => true,
      () => {
        if (value.trim()) return false;
        set("location")(location);
        return true;
      },
    );
  };

  return (
    <EditorScreen
      visible={visible}
      onClose={onClose}
      title="Edit profile"
      headerRight={<SaveStatusPill status={status} />}
    >
      {personalMissingCount > 0 && (
        <View style={styles.progressContainer}>
          <Text style={styles.progressText}>
            {personalMissingCount} field
            {personalMissingCount !== 1 ? "s" : ""} remaining:{" "}
            {missingFieldLabels.join(", ")}
          </Text>
          <View style={styles.progressBar}>
            <View
              style={[
                styles.progressFill,
                {
                  width: `${Math.max(0, 100 - (personalMissingCount / 15) * 100)}%`,
                },
              ]}
            />
          </View>
        </View>
      )}

      <Text style={styles.groupLabel}>BASIC INFORMATION</Text>

      <Field
        label="FIRST NAME"
        required={isFieldMissing("firstName")}
        value={local.firstName}
        onChangeText={set("firstName")}
        onBlur={saveOnBlur("firstName", "firstName")}
        maxLength={FIELD_LIMITS.name}
        autoCapitalize="words"
      />
      <Field
        label="LAST NAME"
        required={isFieldMissing("lastName")}
        value={local.lastName}
        onChangeText={set("lastName")}
        onBlur={saveOnBlur("lastName", "lastName")}
        maxLength={FIELD_LIMITS.name}
        autoCapitalize="words"
      />
      <Field
        label="ROLE"
        required={isFieldMissing("role")}
        value={local.role}
        onChangeText={set("role")}
        onBlur={saveOnBlur("role", "role")}
        maxLength={FIELD_LIMITS.role}
        autoCapitalize="words"
      />

      {userType === "sponsor" &&
        (workEmailVerified ? (
          <LockedField
            label="COMPANY"
            value={company}
            note="Locked to your verified work email. Contact support to change your company."
          />
        ) : (
          <Field
            label="COMPANY"
            required={!company}
            value={local.company}
            onChangeText={set("company")}
            onBlur={saveOnBlur("company", "company")}
            maxLength={FIELD_LIMITS.company}
            autoCapitalize="words"
          />
        ))}

      {userType === "sponsor" && !!company && (
        <View style={styles.field}>
          <View style={styles.fieldLabelRow}>
            <Text style={styles.fieldLabel}>TIME AT THIS COMPANY</Text>
          </View>
          <View style={styles.optionRow}>
            {TENURE_OPTIONS.map((option) => {
              const selected = yearsAtCompany === option;
              return (
                <TouchableOpacity
                  key={option}
                  style={[styles.option, selected && styles.optionOn]}
                  onPress={() => {
                    if (selected) return;
                    run(() => onSaveField("yearsAtCompany", option)).catch(
                      () => {},
                    );
                  }}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: selected }}
                >
                  <Text
                    style={[styles.optionText, selected && styles.optionTextOn]}
                  >
                    {option}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>
      )}

      <LockedField
        label="EMAIL"
        value={email}
        note="The email you log in with. Change it from Privacy & security."
      />

      {userType === "sponsor" && (
        <LockedField
          label="WORK EMAIL"
          value={workEmail || "Not set"}
          note="Your corporate email. It helps verify your employer and can't be changed here. Contact support to update it."
        />
      )}

      <View style={styles.field}>
        <View style={styles.fieldLabelRow}>
          <Text style={styles.fieldLabel}>BIO</Text>
          {isFieldMissing("bio") && <Text style={styles.requiredStar}>*</Text>}
        </View>
        <TextInput
          style={[styles.input, styles.bioInput]}
          accessibilityLabel="Bio"
          value={local.bio}
          onChangeText={set("bio")}
          onBlur={saveOnBlur("bio", "bio")}
          multiline
          maxLength={1000}
          autoCapitalize="sentences"
        />
        <CharCounter count={local.bio.length} max={1000} />
      </View>

      {/* Just the city — matches onboarding, which only ever collects a
          "City, State" location (no street/zip/country; the product never
          reads those, per utils/profileCompletion.ts). */}
      <View style={styles.field}>
        <View style={styles.fieldLabelRow}>
          <Text style={styles.fieldLabel}>LOCATION</Text>
          {isFieldMissing("city") && (
            <Text style={styles.requiredStar}>*</Text>
          )}
        </View>
        {GOOGLE_PLACES_API_KEY && !locationManual ? (
          <PlacesAutocomplete
            mode="city"
            inputStyle={styles.input}
            // The saved value, not `local`: this field reads it once, on the
            // same render the screen opens, before `local` has caught up.
            initialValue={location}
            placeholder="e.g., San Francisco"
            onSelect={(addr) => {
              const combined = [addr.city, addr.state]
                .filter(Boolean)
                .join(", ");
              return saveLocation(combined || addr.city);
            }}
            onCommitText={saveLocation}
            onSwitchToManual={() => setLocationManual(true)}
          />
        ) : (
          <View style={styles.locationInputWrap}>
            <MapPin color={Colors.faint} size={18} />
            <TextInput
              style={styles.locationInput}
              accessibilityLabel="Location"
              placeholder="e.g., San Francisco, CA"
              placeholderTextColor={Colors.muted}
              value={local.location}
              onChangeText={set("location")}
              onBlur={() => {
                if (local.location.trim() !== location.trim()) {
                  saveLocation(local.location);
                }
              }}
              autoCapitalize="words"
            />
          </View>
        )}
      </View>

      <View style={styles.field}>
        <View style={styles.fieldLabelRow}>
          <Text style={styles.fieldLabel}>
            {userType === "applicant"
              ? "SKILLS & INTERESTS"
              : "I CAN HELP WITH"}
          </Text>
          {isFieldMissing("skills") && (
            <Text style={styles.requiredStar}>*</Text>
          )}
        </View>
        <View style={styles.tagsContainer}>
          {expertise.map((tag, index) => (
            <View key={index} style={styles.tag}>
              <Text style={styles.tagText}>{tag}</Text>
              <TouchableOpacity
                onPress={() => onRemoveTag("expertise", index)}
                hitSlop={hitSlopTo44(14, 14)}
                accessibilityRole="button"
                accessibilityLabel={`Remove ${tag}`}
              >
                <X color={Colors.ink} size={14} />
              </TouchableOpacity>
            </View>
          ))}
        </View>
        <View style={styles.addTagRow}>
          <AutocompleteInput
            value={newTag}
            onChangeText={setNewTag}
            onSelect={(v) => {
              onAddTag("expertise", v);
              setNewTag("");
            }}
            suggestions={ALL_SKILLS}
            placeholder="Add new..."
            style={styles.tagInput}
          />
          <TouchableOpacity
            style={styles.addTagBtn}
            onPress={() => {
              onAddTag("expertise", newTag);
              setNewTag("");
            }}
            hitSlop={hitSlopTo44(32, 32)}
            accessibilityRole="button"
            accessibilityLabel="Add tag"
          >
            <Plus color={Colors.paper} size={18} />
          </TouchableOpacity>
        </View>
      </View>

      {userType === "applicant" && (
        <>
          <View style={styles.field}>
            <Text style={styles.fieldLabel}>WORK PREFERENCES</Text>
            <View style={{ gap: 8, marginTop: 4 }}>
              {/* Plus anything saved that isn't offered (any more), so it can
                  still be taken off. */}
              {[
                ...new Set<string>([
                  ...WORK_PREFERENCE_OPTIONS,
                  ...workPreferences,
                ]),
              ].map((preference) => {
                const selected = workPreferences.includes(preference);
                return (
                  <TouchableOpacity
                    key={preference}
                    style={styles.checkboxRow}
                    onPress={() => onToggleWorkPreference(preference)}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: selected }}
                    hitSlop={hitSlopTo44(300, 22)}
                  >
                    <View
                      style={[styles.checkbox, selected && styles.checkboxOn]}
                    >
                      {selected && (
                        <Check color={Colors.paper} size={16} strokeWidth={3} />
                      )}
                    </View>
                    <Text style={styles.checkboxLabel}>{preference}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>

          <View style={[styles.field, { marginBottom: 0 }]}>
            <Text style={styles.fieldLabel}>DESIRED ROLES (Max 3)</Text>
            <View style={styles.tagsContainer}>
              {desiredRoles.map((tag, index) => (
                <View key={index} style={styles.tag}>
                  <Text style={styles.tagText}>{tag}</Text>
                  <TouchableOpacity
                    onPress={() => onRemoveTag("desiredRoles", index)}
                    hitSlop={hitSlopTo44(14, 14)}
                    accessibilityRole="button"
                    accessibilityLabel={`Remove ${tag}`}
                  >
                    <X color={Colors.ink} size={14} />
                  </TouchableOpacity>
                </View>
              ))}
            </View>
            {desiredRoles.length < 3 && (
              <View style={styles.addTagRow}>
                <TextInput
                  style={styles.tagInput}
                  accessibilityLabel="Add a desired role"
                  maxLength={FIELD_LIMITS.role}
                  placeholder="Add role..."
                  value={newRoleTag}
                  autoCapitalize="words"
                  onChangeText={setNewRoleTag}
                  onSubmitEditing={() => {
                    onAddTag("desiredRoles", newRoleTag);
                    setNewRoleTag("");
                  }}
                />
                <TouchableOpacity
                  style={styles.addTagBtn}
                  onPress={() => {
                    onAddTag("desiredRoles", newRoleTag);
                    setNewRoleTag("");
                  }}
                  hitSlop={hitSlopTo44(32, 32)}
                  accessibilityRole="button"
                  accessibilityLabel="Add tag"
                >
                  <Plus color={Colors.paper} size={18} />
                </TouchableOpacity>
              </View>
            )}
          </View>
        </>
      )}
    </EditorScreen>
  );
}

function Field({
  label,
  required,
  value,
  onChangeText,
  onBlur,
  ...inputProps
}: {
  label: string;
  required?: boolean;
  value: string;
  onChangeText: (v: string) => void;
  onBlur: () => void;
  keyboardType?: "phone-pad" | "numeric" | "default";
  autoCapitalize?: "words" | "none" | "sentences";
  maxLength?: number;
}) {
  return (
    <View style={styles.field}>
      <View style={styles.fieldLabelRow}>
        <Text style={styles.fieldLabel}>{label}</Text>
        {required && <Text style={styles.requiredStar}>*</Text>}
      </View>
      <TextInput
        style={styles.input}
        accessibilityLabel={label.charAt(0) + label.slice(1).toLowerCase()}
        value={value}
        onChangeText={onChangeText}
        onBlur={onBlur}
        {...inputProps}
      />
    </View>
  );
}

function LockedField({
  label,
  value,
  note,
}: {
  label: string;
  value: string;
  note: string;
}) {
  return (
    <View style={styles.field}>
      <View style={styles.fieldLabelRow}>
        <Text style={styles.fieldLabel}>{label}</Text>
      </View>
      <View style={[styles.input, styles.lockedInput]}>
        <Text style={styles.lockedText}>{value}</Text>
        <Lock color={Colors.muted} size={16} />
      </View>
      <Text style={styles.note}>{note}</Text>
    </View>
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
  field: { marginBottom: 20 },
  fieldLabelRow: { flexDirection: "row", alignItems: "center", gap: 4, marginBottom: 8 },
  fieldLabel: { fontSize: 12, fontFamily: Fonts.sansBold, color: Colors.muted, letterSpacing: 0.6 },
  requiredStar: { fontSize: 13, color: Colors.danger, fontFamily: Fonts.sansBold },
  input: {
    backgroundColor: Colors.offWhite,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontFamily: Fonts.sans,
    fontSize: 15,
    color: Colors.ink,
  },
  bioInput: { minHeight: 100, textAlignVertical: "top" },
  locationInputWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: Colors.offWhite,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingHorizontal: 14,
  },
  locationInput: {
    flex: 1,
    fontSize: 15,
    color: Colors.ink,
    paddingVertical: 12,
    ...AndroidInputFix,
  },
  lockedInput: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    opacity: 0.6,
  },
  lockedText: { fontFamily: Fonts.sans, fontSize: 15, color: Colors.ink },
  note: { fontFamily: Fonts.sans, fontSize: 12, color: Colors.muted, marginTop: 4, fontStyle: "italic" },
  tagsContainer: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 10 },
  tag: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: Colors.border,
    borderRadius: 20,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  tagText: { fontSize: 13, fontFamily: Fonts.sansSemiBold, color: Colors.ink },
  addTagRow: { flexDirection: "row", gap: 8 },
  tagInput: {
    flex: 1,
    backgroundColor: Colors.offWhite,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontFamily: Fonts.sans,
    fontSize: 14,
    color: Colors.ink,
  },
  addTagBtn: {
    width: 40,
    height: 40,
    borderRadius: 12,
    backgroundColor: Colors.ink,
    alignItems: "center",
    justifyContent: "center",
  },
  optionRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  option: {
    minHeight: 44,
    justifyContent: "center",
    paddingHorizontal: 16,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.offWhite,
  },
  optionOn: { backgroundColor: Colors.ink, borderColor: Colors.ink },
  optionText: { fontSize: 14, fontFamily: Fonts.sansSemiBold, color: Colors.ink },
  optionTextOn: { color: Colors.paper },
  checkboxRow: { flexDirection: "row", alignItems: "center", gap: 10 },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: Colors.borderStrong,
    alignItems: "center",
    justifyContent: "center",
  },
  checkboxOn: { backgroundColor: Colors.ink, borderColor: Colors.ink },
  checkboxLabel: { fontSize: 14, fontFamily: Fonts.sansSemiBold, color: Colors.ink },
});
