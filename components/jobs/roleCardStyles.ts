// roleCardStyles — the My Roles cards (Browse's JobCard and Sponsoring's
// SponsoredJobCard) in the Home cards' language (2026-12): white paper,
// 20pt corners, a hairline and a soft lift; the company in sentence case
// over a serif title; hairline tag pills; sentence-case footer actions,
// outlined — never ink-filled, so the screen's one ink shape stays the
// primary action. One sheet so the two cards can't drift apart again.

import { StyleSheet } from "react-native";
import { Colors, Fonts } from "@/constants/theme";

export const roleCard = StyleSheet.create({
  card: {
    backgroundColor: Colors.paper,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: 16,
    marginBottom: 12,
    shadowColor: Colors.ink,
    shadowOpacity: 0.05,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
    elevation: 1,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: 13,
    marginBottom: 12,
  },
  headerInfo: { flex: 1, minWidth: 0 },
  company: {
    fontFamily: Fonts.sansMedium,
    fontSize: 13,
    lineHeight: 17,
    color: Colors.muted,
    marginBottom: 2,
  },
  // The Home cards' headline voice.
  title: {
    fontFamily: Fonts.serif,
    fontSize: 21,
    lineHeight: 25,
    color: Colors.ink,
  },
  moreBtn: {
    padding: 6,
    marginTop: -6,
    marginRight: -6,
    alignSelf: "flex-start",
  },
  tagsRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    marginBottom: 12,
  },
  tag: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: Colors.paper,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 999,
  },
  tagText: { fontFamily: Fonts.sansMedium, fontSize: 12, color: Colors.body },
  footer: {
    flexDirection: "row",
    justifyContent: "space-between",
    alignItems: "center",
    gap: 12,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
    minHeight: 44,
  },
  link: {
    fontFamily: Fonts.sansSemiBold,
    fontSize: 13.5,
    color: Colors.ink,
    flexShrink: 1,
  },
  linkRow: { flexDirection: "row", alignItems: "center", gap: 3 },
  // Outlined pill — a row-level action or status, never the screen's ink.
  outlinePill: {
    borderWidth: 1.5,
    borderColor: Colors.ink,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 5,
  },
  outlinePillText: { fontFamily: Fonts.sansSemiBold, fontSize: 12.5, color: Colors.ink },
  quietText: {
    fontFamily: Fonts.sansMedium,
    fontSize: 13,
    color: Colors.muted,
    flexShrink: 1,
    textAlign: "right",
  },
});
