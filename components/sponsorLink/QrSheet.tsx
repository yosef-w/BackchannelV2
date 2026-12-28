// QrSheet — the referral link as a big QR code, for in-person moments
// (meetups, a slide, a career fair table). The code is drawn on-device
// (./QrCode), so it works offline and needs no image from the server. It
// carries ?s=qr so scans are counted apart from shares.

import React, { useEffect } from "react";
import { Modal, ScrollView, StyleSheet, Text, View, useWindowDimensions } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Share as ShareIcon, X } from "@/components/ui/icons";
import { PressableScale } from "@/components/ui/PressableScale";
import { Colors, Fonts } from "@/constants/theme";
import { trackLinkQrShown } from "@/lib/analytics/mixpanel";
import { withSource } from "@/lib/sponsorLinks";
import { hitSlopTo44 } from "@/lib/responsive";
import { InkButton, linkText } from "./parts";
import { QrCode } from "./QrCode";
import { displayUrl, shareLink } from "./shareLink";

export function QrSheet({
  visible,
  onClose,
  url,
  publicName,
  company,
  from,
}: {
  visible: boolean;
  onClose: () => void;
  url: string;
  publicName: string;
  company: string | null;
  /** Where it was opened from, for analytics. */
  from: "card" | "settings";
}) {
  const { width, height } = useWindowDimensions();
  // Big enough to scan from across a table, never wider than the column
  // and never so tall the Share button falls off an SE.
  const size = Math.round(Math.min(width - 96, height * 0.42, 340));

  useEffect(() => {
    if (visible) trackLinkQrShown({ surface: from });
  }, [visible, from]);

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={onClose}
    >
      <SafeAreaView style={styles.safe} edges={["top", "bottom", "left", "right"]}>
        <View style={styles.top}>
          <PressableScale
            onPress={onClose}
            style={styles.close}
            hitSlop={hitSlopTo44(40, 40)}
            accessibilityRole="button"
            accessibilityLabel="Close"
          >
            <X color={Colors.ink} size={22} strokeWidth={2.2} />
          </PressableScale>
        </View>
        <ScrollView
          contentContainerStyle={styles.content}
          showsVerticalScrollIndicator={false}
        >
          <Text style={styles.title} accessibilityRole="header">
            Scan to ask <Text style={linkText.em}>for a referral.</Text>
          </Text>
          <Text style={[linkText.body, styles.sub]}>
            Hold this up at a meetup or put it on a slide.
          </Text>

          <View style={styles.card}>
            <QrCode
              value={withSource(url, "qr")}
              size={size}
              accessibilityLabel={`QR code for your referral link, ${displayUrl(url)}`}
            />
            <Text style={styles.who} numberOfLines={2}>
              {[publicName, company].filter(Boolean).join(" · ")}
            </Text>
            <Text style={styles.url} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
              {displayUrl(url)}
            </Text>
          </View>

          <InkButton
            label="Share link"
            icon={<ShareIcon color={Colors.paper} size={18} strokeWidth={2} />}
            onPress={() => shareLink(url, company, "qr_sheet")}
            style={styles.share}
          />
          <Text style={[linkText.note, styles.tip]}>
            Tip: turn your screen brightness up so it scans from farther away.
          </Text>
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.paper },
  top: { flexDirection: "row", justifyContent: "flex-end", paddingHorizontal: 12, paddingTop: 8 },
  close: { width: 44, height: 44, alignItems: "center", justifyContent: "center" },
  content: { paddingHorizontal: 24, paddingBottom: 32, alignItems: "center" },
  title: {
    fontFamily: Fonts.serif,
    fontSize: 30,
    lineHeight: 34,
    letterSpacing: -0.4,
    color: Colors.ink,
    textAlign: "center",
    marginTop: 4,
  },
  sub: { textAlign: "center", marginTop: 8 },
  card: {
    marginTop: 24,
    padding: 20,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.paper,
    alignItems: "center",
    alignSelf: "stretch",
    shadowColor: Colors.ink,
    shadowOpacity: 0.06,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 6 },
  },
  who: {
    marginTop: 14,
    fontFamily: Fonts.sansSemiBold,
    fontSize: 15,
    color: Colors.ink,
    textAlign: "center",
  },
  url: { marginTop: 2, fontFamily: Fonts.sans, fontSize: 14, color: Colors.muted },
  share: { alignSelf: "stretch", marginTop: 24 },
  tip: { textAlign: "center", marginTop: 12 },
});
