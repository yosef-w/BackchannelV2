// RoleMenuSheet — the ••• on one of your roles (2026-12). Quiet actions
// first, the one that removes last and in red (it used to be the black
// button). Stopping is one tap on a reason; the role leaves with an Undo
// toast (JobsView holds the call for a few seconds).

import { ChevronRight } from "@/components/ui/icons";
import type { Job } from "@/types/jobs";
import React from "react";
import { ActivityIndicator, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import { CompanyLogo } from "@/components/ui/CompanyLogo";
import { PressableScale } from "@/components/ui/PressableScale";
import { AndroidInputFix, Colors, Fonts, Glass } from "@/constants/theme";
import { STOP_REASONS } from "./yourRoles";
import { RoleSheet } from "./RoleSheet";

export type RoleMenuMode = "root" | "stop" | "logo";

export function RoleMenuSheet({
  job,
  mode,
  onSetMode,
  onEdit,
  onStop,
  logoUrl,
  onSetLogoUrl,
  isSavingLogo,
  onSaveLogo,
  onClose,
}: {
  job: Job | null;
  mode: RoleMenuMode;
  onSetMode: (m: RoleMenuMode) => void;
  onEdit: () => void;
  onStop: (reason: string) => void;
  logoUrl: string;
  onSetLogoUrl: (v: string) => void;
  isSavingLogo: boolean;
  onSaveLogo: () => void;
  onClose: () => void;
}) {
  return (
    <RoleSheet visible={!!job} onClose={onClose}>
      {job && mode === "root" && (
        <>
          <Text style={styles.title} numberOfLines={3} accessibilityRole="header">
            {job.title}
          </Text>
          <View style={styles.group}>
            <MenuRow label="Edit details" sub="Title, place, pay, type and description" onPress={onEdit} />
            <MenuRow
              label="Replace logo"
              sub="If we picked the wrong one"
              onPress={() => onSetMode("logo")}
              rule
            />
            <MenuRow
              label="Stop sponsoring"
              sub="Takes your name off this role"
              onPress={() => onSetMode("stop")}
              danger
              rule
            />
          </View>
          <TouchableOpacity onPress={onClose} style={styles.quietBtn} accessibilityRole="button">
            <Text style={styles.quietText}>Cancel</Text>
          </TouchableOpacity>
        </>
      )}

      {job && mode === "stop" && (
        <>
          <Text style={styles.heading} accessibilityRole="header">
            Why are you stopping?
          </Text>
          <Text style={styles.sub}>
            One tap and it&apos;s done. It keeps roles honest for applicants,
            and you&apos;ll have a few seconds to undo.
          </Text>
          <View style={styles.reasons}>
            {STOP_REASONS.map((r) => (
              <PressableScale
                key={r.value}
                onPress={() => onStop(r.value)}
                pressedScale={0.98}
                style={styles.reason}
                accessibilityRole="button"
              >
                <Text style={styles.reasonText}>{r.label}</Text>
              </PressableScale>
            ))}
          </View>
          <TouchableOpacity onPress={onClose} style={styles.quietBtn} accessibilityRole="button">
            <Text style={styles.quietText}>Keep sponsoring</Text>
          </TouchableOpacity>
        </>
      )}

      {job && mode === "logo" && (
        <>
          <Text style={styles.heading} accessibilityRole="header">
            Replace the logo
          </Text>
          <Text style={styles.sub}>Paste a link to an image of your company&apos;s logo.</Text>
          <View style={styles.logoPreview}>
            <CompanyLogo
              logoUrl={logoUrl.trim() || job.image}
              name={job.company}
              size={68}
              borderRadius={20}
              initialFontSize={30}
            />
          </View>
          <TextInput
            style={styles.input}
            placeholder="https://…/logo.png"
            placeholderTextColor={Colors.faint}
            value={logoUrl}
            onChangeText={onSetLogoUrl}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            accessibilityLabel="Logo image link"
          />
          <PressableScale
            onPress={onSaveLogo}
            pressedScale={0.97}
            style={[styles.cta, (!logoUrl.trim() || isSavingLogo) && styles.ctaOff]}
            accessibilityRole="button"
          >
            {isSavingLogo ? (
              <ActivityIndicator color={Colors.paper} />
            ) : (
              <Text style={[styles.ctaText, !logoUrl.trim() && styles.ctaTextOff]}>Save logo</Text>
            )}
          </PressableScale>
          <TouchableOpacity onPress={() => onSetMode("root")} style={styles.quietBtn} accessibilityRole="button">
            <Text style={styles.quietText}>Back</Text>
          </TouchableOpacity>
        </>
      )}
    </RoleSheet>
  );
}

function MenuRow({
  label,
  sub,
  onPress,
  danger,
  rule,
}: {
  label: string;
  sub: string;
  onPress: () => void;
  danger?: boolean;
  rule?: boolean;
}) {
  return (
    <TouchableOpacity
      style={[styles.row, rule && styles.rowRule]}
      onPress={onPress}
      activeOpacity={0.7}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <View style={styles.rowText}>
        <Text style={[styles.rowLabel, danger && styles.danger]}>{label}</Text>
        <Text style={styles.rowSub}>{sub}</Text>
      </View>
      <ChevronRight size={16} color={Colors.faint} />
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  title: { fontFamily: Fonts.serif, fontSize: 22, lineHeight: 27, color: Colors.ink, textAlign: "center", marginTop: 4 },
  heading: { fontFamily: Fonts.serif, fontSize: 24, lineHeight: 29, color: Colors.ink, marginTop: 4 },
  sub: { fontFamily: Fonts.sans, fontSize: 13.5, lineHeight: 19, color: Colors.muted, marginTop: 6 },
  group: { marginTop: 16, borderRadius: 20, backgroundColor: Glass.group, paddingHorizontal: 16 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 14 },
  rowRule: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: Glass.hairline },
  rowText: { flex: 1, gap: 2 },
  rowLabel: { fontFamily: Fonts.sansSemiBold, fontSize: 15.5, color: Colors.ink },
  rowSub: { fontFamily: Fonts.sans, fontSize: 12.5, color: Colors.muted },
  danger: { color: Colors.danger },
  reasons: { marginTop: 14, gap: 8 },
  reason: {
    minHeight: 48,
    borderRadius: 24,
    backgroundColor: Glass.group,
    paddingHorizontal: 18,
    justifyContent: "center",
  },
  reasonText: { fontFamily: Fonts.sansSemiBold, fontSize: 15, color: Colors.ink },
  quietBtn: { alignSelf: "center", minHeight: 44, justifyContent: "center", marginTop: 8, paddingHorizontal: 16 },
  quietText: { fontFamily: Fonts.sansSemiBold, fontSize: 14.5, color: Colors.body },
  logoPreview: { alignItems: "center", marginVertical: 16 },
  input: {
    height: 48,
    borderBottomWidth: 1.5,
    borderBottomColor: Colors.border,
    fontFamily: Fonts.sansMedium,
    fontSize: 15,
    color: Colors.ink,
    paddingVertical: 0,
    ...AndroidInputFix,
  },
  cta: {
    marginTop: 16,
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
