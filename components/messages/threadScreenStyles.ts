import { Platform, StyleSheet } from "react-native";
import { contentColumn } from "@/lib/responsive";
import { Colors, Fonts, Glass } from "@/constants/theme";

/**
 * Style cluster for ThreadScreen — 2026-08 Correspondence rebrand: the
 * chat sits on paper with hairline rules; your bubbles are ink, theirs
 * are the surface tint; the person's name goes serif (names are
 * headline-tier); day headers become caps eyebrows.
 *
 * 2026-12: the header buttons and the composer moved to the glass language
 * (theme Glass) — the tab bar's warm grey wash — and the composer became
 * one floating capsule (input + send inside it) instead of a bar welded
 * to the bottom edge.
 */
export const threadScreenStyles = StyleSheet.create({
  startersHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginBottom: 12,
  },
  startersHeaderText: {
    fontSize: 12,
    lineHeight: 16,
    fontFamily: Fonts.sansMedium,
    color: Colors.muted,
    letterSpacing: 2,
  },
  startersList: {
    width: "100%",
    gap: 8,
  },
  starterChip: {
    backgroundColor: Colors.paper,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 14,
    paddingVertical: 12,
    paddingHorizontal: 16,
  },
  starterChipText: {
    fontSize: 14,
    fontFamily: Fonts.sansSemiBold,
    color: Colors.ink,
    textAlign: "left",
  },

  closedNotice: {
    backgroundColor: Colors.offWhite,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
    paddingHorizontal: 24,
    paddingVertical: 18,
    alignItems: "center",
  },
  closedNoticeText: {
    fontSize: 13,
    fontFamily: Fonts.sansSemiBold,
    color: Colors.muted,
    textAlign: "center",
    lineHeight: 19,
  },
  referralNudge: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: Colors.paper,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 14,
    paddingVertical: 10,
    paddingHorizontal: 14,
    marginHorizontal: 16,
    marginBottom: 8,
  },
  referralNudgeIconCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: Colors.ink,
    alignItems: "center",
    justifyContent: "center",
  },
  referralNudgeTitle: {
    fontSize: 13,
    fontFamily: Fonts.sansBold,
    color: Colors.ink,
  },
  referralNudgeSubtitle: {
    fontFamily: Fonts.sans,
    fontSize: 11,
    color: Colors.muted,
    marginTop: 1,
  },
  chatContainer: { flex: 1, backgroundColor: Colors.paper },
  chatHeader: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  // Glass circle — the header's quiet button material (theme Glass).
  backButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    marginLeft: -4,
    backgroundColor: Glass.onPaper,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Glass.hairline,
    alignItems: "center",
    justifyContent: "center",
  },
  headerIdentity: {
    flexDirection: "row",
    alignItems: "center",
    flex: 1,
    marginLeft: 8,
  },
  // Square ID tile, matching the dossier language everywhere else.
  headerImage: { width: 40, height: 40, borderRadius: 12 },
  headerInfo: { marginLeft: 12, flex: 1, minWidth: 0 },
  // A person's name is headline-tier — serif.
  headerName: {
    fontFamily: Fonts.serif,
    fontSize: 18,
    color: Colors.ink,
    letterSpacing: -0.2,
  },
  headerRole: { fontFamily: Fonts.sans, fontSize: 12.5, color: Colors.muted, marginTop: 1 },
  // Glass pill — same material as the back and more buttons.
  headerReferBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: Glass.onPaper,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Glass.hairline,
    paddingHorizontal: 13,
    height: 38,
    borderRadius: 19,
  },
  headerReferText: { fontSize: 14, fontFamily: Fonts.sansSemiBold, color: Colors.ink },
  headerReferTextDone: { color: Colors.ink },
  messagesScroll: { flex: 1, paddingHorizontal: 20 },
  // Spacing between messages lives on each messageWrapper (via an inline
  // marginTop) rather than a container gap, so clustered messages from the
  // same sender can sit tight while cluster boundaries keep the full gap.
  // Capped + centered on wide screens (contentColumn, max 640pt) so the
  // existing 85%-of-container bubble width (messageWrapper below) reads as
  // reasonable line lengths on an iPad instead of 85% of the full window.
  // On a phone contentColumn's cap is wider than the screen, so nothing
  // changes there.
  messagesContent: { ...contentColumn, paddingTop: 20, paddingBottom: 28 },
  messageWrapper: { maxWidth: "85%" },
  msgLeft: { alignSelf: "flex-start" },
  msgRight: { alignSelf: "flex-end" },
  bubble: { paddingHorizontal: 16, paddingVertical: 12, borderRadius: 20 },
  bubbleMe: { backgroundColor: Colors.ink },
  bubbleThem: {
    backgroundColor: Colors.surface,
  },
  // Within a cluster, the corners facing the adjacent bubble tighten so the
  // run reads as one grouped exchange.
  bubbleClusterTopMe: { borderTopRightRadius: 6 },
  bubbleClusterTopThem: { borderTopLeftRadius: 6 },
  bubbleClusterBottomMe: { borderBottomRightRadius: 6 },
  bubbleClusterBottomThem: { borderBottomLeftRadius: 6 },
  txtMe: { color: Colors.paper, fontFamily: Fonts.sans, fontSize: 15, lineHeight: 21 },
  txtThem: { color: Colors.ink, fontFamily: Fonts.sans, fontSize: 15, lineHeight: 21 },
  msgTime: {
    fontSize: 11,
    color: Colors.muted,
    marginTop: 6,
    fontFamily: Fonts.sansMedium,
    alignSelf: "flex-end",
  },
  dayHeader: {
    alignItems: "center",
    paddingVertical: 16,
  },
  // The Eyebrow voice (home/sponsor/Eyebrow) — the section-label voice.
  dayHeaderText: {
    fontSize: 11,
    lineHeight: 15,
    fontFamily: Fonts.sansMedium,
    letterSpacing: 2,
    color: Colors.muted,
    textTransform: "uppercase",
  },
  // The floating composer: one glass capsule on the paper, lifted by a
  // soft shadow, with the send button inside it.
  inputArea: {
    paddingHorizontal: 12,
    paddingTop: 8,
    paddingBottom: 10,
    backgroundColor: Colors.paper,
  },
  composer: {
    flexDirection: "row",
    alignItems: "flex-end",
    backgroundColor: Glass.onPaper,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Glass.hairline,
    borderRadius: 26,
    paddingLeft: 6,
    paddingRight: 6,
    paddingVertical: 5,
    shadowColor: Colors.ink,
    shadowOpacity: 0.08,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
    elevation: 3,
  },
  textInput: {
    flex: 1,
    fontFamily: Fonts.sans,
    fontSize: 16,
    paddingHorizontal: 12,
    paddingTop: Platform.OS === "ios" ? 10 : 8,
    paddingBottom: Platform.OS === "ios" ? 10 : 8,
    minHeight: 42,
    maxHeight: 110,
    marginRight: 6,
    color: Colors.ink,
  },
  sendBtn: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: Colors.ink,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 1,
  },
  modalOverlay: { flex: 1, justifyContent: "flex-end" },

  headerActions: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  headerMoreBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: Glass.onPaper,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Glass.hairline,
    alignItems: "center",
    justifyContent: "center",
  },
});
