// SponsorDivider — between the people who asked and the people we suggest
// (2026-12; deckOrder.ts, docs/HOME_DECK.md). The sponsor's time is the
// scarce thing: once everyone who asked has been seen, say so, and offer
// the two honest next steps — another role where people are waiting, or
// the people we think fit this one. Shown in place of a card; the deck
// index doesn't move for it.

import React from "react";
import { StyleSheet, Text } from "react-native";
import Animated, { FadeInUp } from "react-native-reanimated";
import { ConfirmPop } from "@/components/cinema/ConfirmPop";
import { QuietAction } from "@/components/matches/JobSheetKit";
import { PressableScale } from "@/components/ui/PressableScale";
import { ChevronRight } from "@/components/ui/icons";
import { Colors, Fonts } from "@/constants/theme";

export function SponsorDivider({
  roleTitle,
  suggested,
  switchTo,
  onSwitch,
  onSeeMore,
}: {
  roleTitle: string;
  /** How many suggested people follow. */
  suggested: number;
  /** Another role with people waiting, or null. */
  switchTo: { title: string; waiting: number } | null;
  onSwitch?: () => void;
  onSeeMore: () => void;
}) {
  const more = `See ${suggested} more we think fit`;
  return (
    <Animated.View entering={FadeInUp} style={styles.wrap}>
      <ConfirmPop size={56} haptic={null} />
      <Text style={styles.eyebrow}>EVERYONE WHO ASKED</Text>
      <Text style={styles.title}>
        That&apos;s everyone who asked for <Text style={styles.titleEm}>{roleTitle}.</Text>
      </Text>
      <Text style={styles.sub}>
        {switchTo
          ? `${switchTo.waiting} ${switchTo.waiting === 1 ? "person is" : "people are"} waiting on ${switchTo.title}.`
          : "The rest are people we think fit. They haven't asked yet. Connecting invites them."}
      </Text>
      {switchTo && onSwitch ? (
        <>
          <PressableScale
            pressedScale={0.97}
            onPress={onSwitch}
            style={styles.primary}
            accessibilityRole="button"
            accessibilityLabel={`Switch to ${switchTo.title}`}
          >
            <Text style={styles.primaryText} numberOfLines={1}>
              Switch to {switchTo.title}
            </Text>
            <ChevronRight color={Colors.paper} size={18} strokeWidth={2.5} />
          </PressableScale>
          {suggested > 0 ? <QuietAction label={more} onPress={onSeeMore} /> : null}
        </>
      ) : (
        <PressableScale
          pressedScale={0.97}
          onPress={onSeeMore}
          style={styles.primary}
          accessibilityRole="button"
          accessibilityLabel={more}
        >
          <Text style={styles.primaryText}>{more}</Text>
          <ChevronRight color={Colors.paper} size={18} strokeWidth={2.5} />
        </PressableScale>
      )}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  wrap: { alignItems: "center", paddingHorizontal: 28, gap: 10 },
  eyebrow: {
    marginTop: 8,
    fontFamily: Fonts.sansSemiBold,
    fontSize: 11,
    letterSpacing: 1.5,
    color: Colors.muted,
  },
  title: {
    fontFamily: Fonts.serif,
    fontSize: 28,
    lineHeight: 34,
    color: Colors.ink,
    textAlign: "center",
  },
  titleEm: { fontFamily: Fonts.serifItalic },
  sub: {
    fontFamily: Fonts.sans,
    fontSize: 15,
    lineHeight: 21,
    color: Colors.body,
    textAlign: "center",
    marginBottom: 8,
  },
  primary: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    minHeight: 50,
    paddingHorizontal: 22,
    borderRadius: 25,
    backgroundColor: Colors.ink,
    maxWidth: "100%",
  },
  primaryText: { fontFamily: Fonts.sansSemiBold, fontSize: 16, color: Colors.paper },
});
