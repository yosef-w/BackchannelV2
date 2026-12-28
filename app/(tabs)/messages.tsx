import { MatchesView } from "@/components/MatchesView";
import { MessagesView } from "@/components/MessagesView";
import { useShell } from "@/components/shell/ShellContext";
import { REFERRALS_TAB_ENABLED } from "@/constants/config";
import { useRouter } from "expo-router";
import { useIsFocused } from "expo-router/react-navigation";
import React from "react";

export default function MessagesTab() {
  const shell = useShell();
  const router = useRouter();
  // Unmount on blur — matches MainApp's conditional-render semantics. Note
  // the public-profile overlay does NOT blur this tab (it's an overlay in
  // the shell, not a navigation), so MessagesView stays mounted underneath
  // it — preserving the reanimated ghost-overlay fix from MainApp.
  const isFocused = useIsFocused();
  if (!isFocused) return null;

  return (
    <MessagesView
      userType={shell.userType}
      onThreadActiveChange={shell.setThreadActive}
      onShowPublicProfile={shell.showPublicProfile}
      selectedConversationId={shell.selectedConversationId}
      onConversationChange={shell.setSelectedConversationId}
      pendingJobId={shell.pendingMessageJobId}
      pendingUserId={shell.pendingMessageUserId}
      onPendingJobConsumed={shell.consumePendingJob}
      pendingConversationId={shell.pendingMessageConversationId}
      onPendingConversationConsumed={shell.consumePendingConversation}
      onFirstMessageSent={shell.requestPushPermission}
      onConversationRead={shell.onConversationRead}
      // ── Referrals tab (REFERRALS_TAB_ENABLED) ──────────────────────────
      // This tab becomes Referrals: MessagesView keeps every conversation
      // concern, and MatchesView renders the merged list (with all of its
      // sheets and actions) in place of the inbox list.
      showReferralStatus={REFERRALS_TAB_ENABLED}
      onOpenCheckIn={shell.openCheckIn}
      renderList={
        REFERRALS_TAB_ENABLED
          ? (ctx) => (
              <MatchesView
                variant="referrals"
                userType={shell.userType}
                // A sheet's "Message" lands in the thread right here — the
                // pending-job handoff finds (or fetches) it.
                onNavigateToMessages={shell.navigateToMessages}
                onOpenCheckIn={() => shell.openCheckIn()}
                referralsList={{
                  conversations: ctx.conversations,
                  conversationsLoading: ctx.conversationsLoading,
                  conversationsError: ctx.conversationsError,
                  selectedConversationId: ctx.selectedConversationId,
                  onOpenConversation: ctx.onSelect,
                  onUpdateStatus: shell.openCheckIn,
                  onRefreshConversations: ctx.refresh,
                  hasMore: ctx.hasMore,
                  loadingMore: ctx.loadingMore,
                  onLoadMore: ctx.loadMore,
                  onEmptyAction: () => router.navigate("/(tabs)/home"),
                }}
              />
            )
          : undefined
      }
    />
  );
}
