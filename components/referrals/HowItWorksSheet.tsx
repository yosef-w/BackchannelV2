// HowItWorksSheet — the Referrals tab's "How it works": four steps from
// interest to hired, from the reader's side, and what "Your move" means.
// Opened from the glass pill in the tab's header.

import { BlurView } from "expo-blur";
import React from "react";
import {
  Modal,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
  useWindowDimensions,
} from "react-native";
import { DismissibleSheet, SheetScrollView } from "@/components/ui/DismissibleSheet";
import { Colors, Fonts, Glass, Radii, Type } from "@/constants/theme";
import { sheetMaxHeight } from "@/lib/responsive";
import type { ReferralRole } from "./referralRows";

const STEPS: Record<ReferralRole, { title: string; body: string }[]> = {
  applicant: [
    {
      title: "Show interest",
      body: "Like a role, or say yes to a sponsor who likes you. Either way you're one tap from a match.",
    },
    {
      title: "Match and talk",
      body: "Once you match, you can message. A short hello is all it takes. We'll suggest one.",
    },
    {
      title: "Get referred",
      body: "Your sponsor sends the referral from your conversation. You'll see it here the moment it goes out.",
    },
    {
      title: "Keep them posted",
      body: "When things move, one tap lets your sponsor know where it stands.",
    },
  ],
  sponsor: [
    {
      title: "See who's interested",
      body: "People who want a referral at your company show up here, with why they fit your role.",
    },
    {
      title: "Connect and talk",
      body: "Connect to match and message. You only refer once you're sure.",
    },
    {
      title: "Refer in a tap",
      body: "When you'd vouch for them, send the referral from the conversation.",
    },
    {
      title: "Update as it moves",
      body: "One tap tells them where things stand, so nobody's left wondering.",
    },
  ],
};

export function HowItWorksSheet({
  visible,
  role,
  onClose,
}: {
  visible: boolean;
  role: ReferralRole;
  onClose: () => void;
}) {
  const { height: windowHeight } = useWindowDimensions();
  return (
    <Modal visible={visible} transparent animationType="none" onRequestClose={onClose}>
      <View style={styles.overlay}>
        <TouchableOpacity
          style={StyleSheet.absoluteFill}
          activeOpacity={1}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Close"
        >
          <BlurView intensity={60} style={StyleSheet.absoluteFill} tint="dark" />
        </TouchableOpacity>

        <DismissibleSheet
          scrollDismiss
          fitsScreen
          onDismiss={onClose}
          style={[styles.sheet, { maxHeight: sheetMaxHeight(windowHeight, 0.82) }]}
        >
          <SheetScrollView>
          <Text style={styles.title} accessibilityRole="header">
            How it <Text style={styles.titleEm}>works.</Text>
          </Text>

          <View style={styles.steps}>
            {STEPS[role].map((step, i) => (
              <View key={step.title} style={styles.step}>
                <View style={styles.num}>
                  <Text style={styles.numText}>{i + 1}</Text>
                </View>
                <View style={styles.stepText}>
                  <Text style={styles.stepTitle}>{step.title}</Text>
                  <Text style={styles.stepBody}>{step.body}</Text>
                </View>
              </View>
            ))}
          </View>

          <View style={styles.note}>
            <Text style={styles.noteTitle}>What &ldquo;Your move&rdquo; means</Text>
            <Text style={styles.noteBody}>
              Someone is waiting on you. The top card always shows the next one
              and the button finishes it. &ldquo;Not now&rdquo; moves it to the
              back until you open the app again.
            </Text>
          </View>
          </SheetScrollView>
        </DismissibleSheet>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: "flex-end" },
  sheet: {
    backgroundColor: Colors.paper,
    borderTopLeftRadius: Radii.xl,
    borderTopRightRadius: Radii.xl,
    paddingTop: 12,
    paddingHorizontal: 28,
    paddingBottom: 40,
  },
  title: { ...Type.heading, color: Colors.ink, marginTop: 4 },
  titleEm: { fontFamily: Fonts.serifItalic, color: Colors.muted },
  steps: { marginTop: 18, gap: 16 },
  step: { flexDirection: "row", gap: 14, alignItems: "flex-start" },
  num: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: Colors.ink,
    alignItems: "center",
    justifyContent: "center",
  },
  numText: { fontFamily: Fonts.serif, fontSize: 15, color: Colors.ink },
  stepText: { flex: 1 },
  stepTitle: { fontFamily: Fonts.sansSemiBold, fontSize: 15.5, color: Colors.ink },
  stepBody: {
    fontFamily: Fonts.sans,
    fontSize: 14,
    lineHeight: 20,
    color: Colors.body,
    marginTop: 2,
  },
  note: {
    marginTop: 22,
    backgroundColor: Glass.group,
    borderRadius: 16,
    padding: 16,
  },
  noteTitle: { fontFamily: Fonts.sansSemiBold, fontSize: 14, color: Colors.ink },
  noteBody: {
    fontFamily: Fonts.sans,
    fontSize: 13.5,
    lineHeight: 19,
    color: Colors.body,
    marginTop: 4,
  },
});
