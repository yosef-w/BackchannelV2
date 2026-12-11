// ReviewInterestSheet — who wants your referral for this role, with
// Connect right on each row (2026-12). Replaces the "Top Applicants" list →
// profile sheet → "Match with…" → celebration chain. Tap a face for the
// full card. The same people are queued in Referrals; connecting here
// clears them there too (JobsView invalidates the shared cache).

import { ChevronRight } from "@/components/ui/icons";
import type { Job } from "@/types/jobs";
import React from "react";
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { Avatar } from "@/components/ui/Avatar";
import { PressableScale } from "@/components/ui/PressableScale";
import { SheetScrollView } from "@/components/ui/DismissibleSheet";
import { Colors, Fonts } from "@/constants/theme";
import type { Applicant } from "../jobTransforms";
import { RoleSheet } from "./RoleSheet";

export function ReviewInterestSheet({
  job,
  applicants,
  isLoading,
  error,
  connectingId,
  connectedIds,
  onConnect,
  onOpenPerson,
  onSayHi,
  onRetry,
  onClose,
}: {
  job: Job | null;
  applicants: Applicant[];
  isLoading: boolean;
  error: string | null;
  connectingId: string | null;
  /** Connected during this visit (the list itself still says ACTIVE). */
  connectedIds: Record<string, true>;
  onConnect: (a: Applicant) => void;
  onOpenPerson: (a: Applicant) => void;
  onSayHi: (a: Applicant) => void;
  onRetry: () => void;
  onClose: () => void;
}) {
  const isDone = (a: Applicant) => a.status === "MATCHED" || !!connectedIds[a.id];
  // Waiting first, then the ones you've already connected with.
  const ordered = [...applicants.filter((a) => !isDone(a)), ...applicants.filter(isDone)];
  const waiting = ordered.filter((a) => !isDone(a)).length;

  return (
    <RoleSheet visible={!!job} onClose={onClose} heightFraction={0.8} scrollDismiss fixedHeight avoidKeyboard={false}>
      {job && (
        <>
          <Text style={styles.eyebrow}>WANTS YOUR REFERRAL</Text>
          <Text style={styles.title} accessibilityRole="header" numberOfLines={3}>
            {job.title}
          </Text>
          {!isLoading && !error && (
            <Text style={styles.sub}>
              {applicants.length === 0
                ? "No one yet."
                : waiting === 0
                  ? "All caught up."
                  : `${waiting} waiting · ${applicants.length} asked in all`}
            </Text>
          )}
          <SheetScrollView style={styles.list} showsVerticalScrollIndicator={false}>
            {isLoading ? (
              <View style={styles.center}>
                <ActivityIndicator color={Colors.ink} />
              </View>
            ) : error ? (
              <View style={styles.center}>
                <Text style={styles.errText}>Couldn&apos;t load who asked.</Text>
                <TouchableOpacity onPress={onRetry} accessibilityRole="button">
                  <Text style={styles.retry}>Try again</Text>
                </TouchableOpacity>
              </View>
            ) : (
              ordered.map((a) => {
                const done = isDone(a);
                const busy = connectingId === a.id;
                const line = [a.role, a.company].filter(Boolean).join(" · ");
                return (
                  <View key={a.id} style={styles.row}>
                    <TouchableOpacity
                      style={styles.person}
                      onPress={() => onOpenPerson(a)}
                      activeOpacity={0.7}
                      accessibilityRole="button"
                      accessibilityLabel={`${a.name}${line ? `, ${line}` : ""}`}
                      accessibilityHint="Opens their full card"
                    >
                      <Avatar photoUrl={a.image || null} name={a.name} size={46} borderRadius={23} />
                      <View style={styles.personText}>
                        <Text style={styles.name} numberOfLines={1}>
                          {a.name}
                        </Text>
                        {!!line && (
                          <Text style={styles.line} numberOfLines={1}>
                            {line}
                          </Text>
                        )}
                      </View>
                    </TouchableOpacity>
                    {done ? (
                      <TouchableOpacity
                        onPress={() => onSayHi(a)}
                        style={styles.sayHi}
                        accessibilityRole="button"
                        accessibilityLabel={`Connected with ${a.name}. Say hi`}
                      >
                        <Text style={styles.sayHiText}>Say hi</Text>
                        <ChevronRight size={14} color={Colors.go} strokeWidth={2.4} />
                      </TouchableOpacity>
                    ) : (
                      <PressableScale
                        onPress={() => !busy && onConnect(a)}
                        pressedScale={0.95}
                        style={styles.connect}
                        accessibilityRole="button"
                        accessibilityLabel={`Connect with ${a.name}`}
                      >
                        {busy ? (
                          <ActivityIndicator size="small" color={Colors.paper} />
                        ) : (
                          <Text style={styles.connectText}>Connect</Text>
                        )}
                      </PressableScale>
                    )}
                  </View>
                );
              })
            )}
            {!isLoading && !error && applicants.length > 0 && (
              <Text style={styles.foot}>
                Connecting starts a conversation in Referrals. You only refer
                once you&apos;ve talked and you&apos;re sure.
              </Text>
            )}
          </SheetScrollView>
        </>
      )}
    </RoleSheet>
  );
}

const styles = StyleSheet.create({
  eyebrow: { fontFamily: Fonts.sansMedium, fontSize: 12, letterSpacing: 2, color: Colors.muted, marginTop: 4 },
  title: { fontFamily: Fonts.serif, fontSize: 23, lineHeight: 28, color: Colors.ink, marginTop: 8 },
  sub: { fontFamily: Fonts.sans, fontSize: 13.5, color: Colors.muted, marginTop: 4 },
  list: { flex: 1, marginTop: 8 },
  center: { paddingVertical: 32, alignItems: "center", gap: 10 },
  errText: { fontFamily: Fonts.sansMedium, fontSize: 14, color: Colors.body },
  retry: { fontFamily: Fonts.sansSemiBold, fontSize: 14, color: Colors.ink },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: Colors.border,
  },
  person: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 12 },
  personText: { flex: 1, minWidth: 0, gap: 2 },
  name: { fontFamily: Fonts.sansSemiBold, fontSize: 15.5, color: Colors.ink },
  line: { fontFamily: Fonts.sans, fontSize: 13, color: Colors.body },
  connect: {
    minWidth: 92,
    minHeight: 38,
    paddingHorizontal: 16,
    borderRadius: 19,
    backgroundColor: Colors.ink,
    alignItems: "center",
    justifyContent: "center",
  },
  connectText: { fontFamily: Fonts.sansSemiBold, fontSize: 14, color: Colors.paper },
  sayHi: { flexDirection: "row", alignItems: "center", gap: 2, minHeight: 38, paddingHorizontal: 4 },
  sayHiText: { fontFamily: Fonts.sansSemiBold, fontSize: 14, color: Colors.go },
  foot: { fontFamily: Fonts.sans, fontSize: 12.5, lineHeight: 18, color: Colors.muted, paddingTop: 12 },
});
