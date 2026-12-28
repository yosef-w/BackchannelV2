import { getRelativeTime } from "@/utils/relativeTime";
import { BlurView } from "expo-blur";
import React from "react";
import {
    StyleSheet,
    Text,
    TouchableOpacity,
 View } from "react-native";
import {
    DismissibleSheet,
    SheetScrollView,
} from "../ui/DismissibleSheet";
import {
    BarFooter,
    canvasSheet,
    EmptySeatCard,
    PosterHero,
    Timeline,
} from "./JobSheetKit";
import { WaitlistedJob } from "./matchesQueries";
import { modalStyles, useModalSizing } from "./sharedModalStyles";
import { Colors, Fonts } from "@/constants/theme";

interface WaitlistedJobModalProps {
  /** The waitlisted job whose detail is being viewed, or null when closed. */
  job: WaitlistedJob | null;
  onClose: () => void;
  isConnecting: boolean;
  /** A sponsor picked the role up: show interest in their posting. */
  onConnect: (job: WaitlistedJob) => void;
}

/**
 * Waitlisted-job detail sheet (applicant view) — Gallery layout. The
 * vertical timeline carries the status ("where am I in the wait?"), and
 * the insider seat renders as a soft dashed card until a sponsor picks
 * the role up, when the action bar becomes Connect. There's no "Nudge":
 * the server ignores a repeat request (nobody is notified again).
 */
export function WaitlistedJobModal({
  job,
  onClose,
  isConnecting,
  onConnect,
}: WaitlistedJobModalProps) {
  const sizing = useModalSizing();
  const sponsored = !!job?.is_now_sponsored;

  return (
    <View
      style={modalStyles.modalOverlay}
    >
      <TouchableOpacity
        style={StyleSheet.absoluteFill}
        activeOpacity={1}
        onPress={onClose}
      >
        <BlurView intensity={60} style={StyleSheet.absoluteFill} tint="dark" />
      </TouchableOpacity>

      <DismissibleSheet
        scrollDismiss
        onDismiss={onClose}
        style={[modalStyles.modalContent, canvasSheet, sizing.content]}
      >
        {job && (
          <>
            <SheetScrollView
              style={styles.scroll}
              contentContainerStyle={{ paddingBottom: 16 }}
            >
              <PosterHero
                logoUrl={job.organization_logo ?? undefined}
                logoName={job.organization}
                title={job.title}
                company={job.organization}
                location={job.location ?? undefined}
                remote={job.is_remote}
                onClose={onClose}
              />

              <Timeline
                steps={[
                  {
                    label: "Requested",
                    sub: getRelativeTime(job.waitlisted_at),
                    state: "done",
                  },
                  {
                    label: "Sponsor found",
                    sub: sponsored ? undefined : "Searching…",
                    state: sponsored ? "done" : "active",
                  },
                  {
                    label: "Match",
                    sub: sponsored ? "Once you both connect" : "After a sponsor joins",
                    state: sponsored ? "active" : "todo",
                  },
                ]}
              />

              {/* The seat your insider will fill — dashed while empty,
                  solid the moment someone picks the role up. */}
              {sponsored ? (
                <EmptySeatCard
                  filled
                  title="Someone picked this up"
                  body="A sponsor has taken on this role. Connect and they'll see you're interested."
                />
              ) : (
                <EmptySeatCard
                  title="No insider yet"
                  body="This seat is waiting for your way in. You'll get a notification the moment a sponsor picks up this role."
                />
              )}

              {!!job.outcomeMessage && !sponsored && (
                <Text style={styles.outcomeMessage}>{job.outcomeMessage}</Text>
              )}
            </SheetScrollView>

            {sponsored ? (
              <BarFooter
                button={{
                  label: "Connect",
                  onPress: () => onConnect(job),
                  loading: isConnecting,
                  spinnerOnLoading: true,
                }}
              />
            ) : (
              <BarFooter
                context={{
                  title: "We'll notify you",
                  sub: "The moment a sponsor steps up",
                  waiting: true,
                }}
              />
            )}
          </>
        )}
      </DismissibleSheet>
    </View>
  );
}

const styles = StyleSheet.create({
  // Shrinks below its content height when the sheet hits its maxHeight cap,
  // leaving room for the pinned action bar; scrolls the overflow.
  scroll: { flexShrink: 1 },
  outcomeMessage: {
    fontSize: 12,
    color: Colors.muted,
    lineHeight: 17,
    fontFamily: Fonts.sansMedium,
    marginBottom: 8,
    paddingHorizontal: 4,
  },
});
