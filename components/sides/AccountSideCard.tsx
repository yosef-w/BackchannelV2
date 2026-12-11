// AccountSideCard — the Account tab's "which side am I on" block
// (docs/DUAL_SIDES.md). Two states:
//
//   one side  — for a sponsor only, an invitation to add a job search.
//               Applicants see nothing: the dual role is a sponsor feature
//               (see lib/sides addableRole).
//   two sides — the app's one tab switcher (GlassSegmented) to move
//               between them.
//
// Presentational. The tabs shell exposes the switch and the add-a-side
// route through ShellContext; ProfileView just renders this.

import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { GlassSegmented } from "@/components/ui/GlassSegmented";
import { ChevronRight } from "@/components/ui/icons";
import { Colors, Fonts } from "@/constants/theme";
import { addableRole, holdsBoth, sideLabel, type Role } from "@/lib/sides";

interface AccountSideCardProps {
  roles: Role[];
  activeRole: Role;
  /** The sponsor side's company — names who can't see the job search. */
  company?: string | null;
  /** Whether adding a side can work right now (the backend supports it,
   * or this is a development preview). False hides the invitation. */
  canAdd: boolean;
  onSwitch: (role: Role) => void;
  onAdd: (role: "Applicant") => void;
}

export function AccountSideCard({
  roles,
  activeRole,
  company,
  canAdd,
  onSwitch,
  onAdd,
}: AccountSideCardProps) {
  if (holdsBoth(roles)) {
    return (
      <View style={styles.wrap}>
        <Text style={styles.eyebrow}>YOU&apos;RE USING BACKCHANNEL AS</Text>
        <GlassSegmented
          options={(["Sponsor", "Applicant"] as Role[]).map((role) => ({
            key: role,
            label: sideLabel(role),
          }))}
          value={activeRole}
          onChange={onSwitch}
        />
      </View>
    );
  }

  const missing = addableRole(roles);
  if (!missing || !canAdd) return null;
  const employer = (company || "").trim();
  const copy = {
    title: "Looking for your own next role?",
    body: `Add a job search to this account. ${
      employer ? `Nobody at ${employer}` : "Nobody at your company"
    } will see it.`,
    cta: "Set it up",
  };

  return (
    <Pressable
      onPress={() => onAdd(missing)}
      style={({ pressed }) => [styles.invite, pressed && styles.pressed]}
      accessibilityRole="button"
      accessibilityLabel={`${copy.title} ${copy.body}`}
      accessibilityHint={copy.cta}
    >
      <Text style={styles.inviteTitle}>{copy.title}</Text>
      <Text style={styles.inviteBody}>{copy.body}</Text>
      <View style={styles.inviteCta}>
        <Text style={styles.inviteCtaText}>{copy.cta}</Text>
        <ChevronRight size={16} color={Colors.ink} strokeWidth={2.2} />
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wrap: { marginTop: 20 },
  // The Eyebrow voice (home/sponsor/Eyebrow).
  eyebrow: {
    fontFamily: Fonts.sansMedium,
    fontSize: 12,
    lineHeight: 16,
    letterSpacing: 2,
    color: Colors.muted,
    marginBottom: 10,
  },

  invite: {
    marginTop: 20,
    borderRadius: 20,
    backgroundColor: Colors.surface,
    padding: 18,
  },
  pressed: { opacity: 0.7 },
  inviteTitle: {
    fontFamily: Fonts.serif,
    fontSize: 21,
    lineHeight: 26,
    color: Colors.ink,
  },
  inviteBody: {
    fontFamily: Fonts.sans,
    fontSize: 14,
    lineHeight: 20,
    color: Colors.body,
    marginTop: 6,
  },
  inviteCta: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    marginTop: 12,
    minHeight: 24,
  },
  inviteCtaText: {
    fontFamily: Fonts.sansBold,
    fontSize: 14,
    color: Colors.ink,
  },
});
