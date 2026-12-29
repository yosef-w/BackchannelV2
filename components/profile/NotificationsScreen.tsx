// Full-screen Notifications editor — replaces the old small centered
// SimpleModal. Toggles are grouped (Matches & Interest / Messages /
// Referrals) with a one-line description under each label, since bare
// labels previously carried all the
// explanatory weight on their own.

import * as Notifications from "expo-notifications";
import React from "react";
import {
  AppState,
  Linking,
  StyleSheet,
  Switch,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import {
  getCheckInNudgesEnabled,
  setCheckInNudgesEnabled,
} from "@/lib/checkInNudges";
import {
  getDeckRemindersEnabled,
  scheduleDailyDeckReminder,
  setDeckRemindersEnabled,
} from "@/lib/localNotifications";
import { useShell } from "@/components/shell/ShellContext";
import { useToastStore } from "@/stores/useToastStore";
import { useUserProfileStore } from "@/stores/useUserProfileStore";
import { EditorScreen } from "./EditorScreen";
import { SaveStatusPill } from "./SaveStatusPill";
import { useAutosaveStatus } from "./useAutosaveStatus";
import { Colors, Fonts } from "@/constants/theme";

const SWITCH_COLORS = {
  trackColor: { false: Colors.faint, true: Colors.ink },
  thumbColor: Colors.paper,
  ios_backgroundColor: Colors.faint,
} as const;

type NotifKey =
  | "match"
  | "message"
  | "referral"
  | "waitlist"
  | "job_like"
  | "profile_like"
  | "sponsor_request";

// Deck reminders and check-in nudges are both device-local schedules, not
// backend push types (see lib/localNotifications.ts and lib/checkInNudges.ts)
// — a distinct key space from NotifKey. AnyNotifKey lets the shared Row
// component render either kind; handleToggle below is what actually keeps
// their two very different persistence paths (backend PATCH vs. AsyncStorage)
// from crossing.
type LocalNotifKey = "deck_reminders" | "checkin_nudges";
type AnyNotifKey = NotifKey | LocalNotifKey;

interface Props {
  visible: boolean;
  onClose: () => void;
  userType: "applicant" | "sponsor";
}

// Module-level (NOT defined inside the screen component): an inline
// component is a new type every render, so React would unmount/remount
// every row — and its native Switch — on any state change, making all the
// toggles flash whenever one was touched or the save pill ticked over.
const Row = React.memo(function Row({
  notifKey,
  label,
  description,
  value,
  onToggle,
}: {
  notifKey: AnyNotifKey;
  label: string;
  description: string;
  value: boolean;
  onToggle: (key: AnyNotifKey, next: boolean) => void;
}) {
  return (
    <View style={styles.row}>
      <View style={{ flex: 1, marginRight: 12 }}>
        <Text style={styles.rowLabel}>{label}</Text>
        <Text style={styles.rowDescription}>{description}</Text>
      </View>
      <Switch
        value={value}
        onValueChange={(v) => onToggle(notifKey, v)}
        // The label lives in a sibling Text; without this VoiceOver reads
        // an unnamed "switch".
        accessibilityLabel={label}
        accessibilityHint={description}
        {...SWITCH_COLORS}
      />
    </View>
  );
});

export function NotificationsScreen({ visible, onClose, userType }: Props) {
  const notificationPreferences = useUserProfileStore(
    (s) => s.data.notificationPreferences || {},
  );
  const updateNotificationPreferences = useUserProfileStore(
    (s) => s.updateNotificationPreferences,
  );
  const showToast = useToastStore((s) => s.showToast);
  const { status, run } = useAutosaveStatus();

  // These toggles only control which push TYPES the backend will send —
  // they say nothing about whether the OS will actually deliver them.
  // usePushSetup.ts checks getPermissionsAsync() once, at registration
  // time, and never surfaces that status anywhere — so a user who denied
  // the permission (or later disabled it in iOS Settings) sees every
  // switch here happily "on" with zero indication that no push will ever
  // arrive regardless. Re-checked every time this screen opens, since
  // permission can change in system Settings while the app isn't running,
  // and again on every return to the app (from Settings, or from the
  // system's own permission dialog).
  const { requestPushPermission } = useShell();
  const [osPermission, setOsPermission] = React.useState<string | null>(null);
  const osPermissionRef = React.useRef<string | null>(null);
  React.useEffect(() => {
    if (!visible) return;
    const check = () =>
      Notifications.getPermissionsAsync()
        .then(({ status }) => {
          // Just turned on: register this device now, not next launch.
          if (status === "granted" && osPermissionRef.current === "denied") {
            requestPushPermission();
          }
          osPermissionRef.current = status;
          setOsPermission(status);
        })
        .catch(() => {});
    check();
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") check();
    });
    return () => sub.remove();
  }, [visible, requestPushPermission]);

  // Local-only preference — see lib/localNotifications.ts. Defaults to true
  // (its own default) until the read resolves, matching the reminders'
  // original always-on behavior so the switch never flashes "off" on open.
  const [deckRemindersEnabled, setDeckRemindersEnabledState] =
    React.useState(true);
  React.useEffect(() => {
    if (!visible) return;
    getDeckRemindersEnabled().then(setDeckRemindersEnabledState);
  }, [visible]);

  // Same idiom, same reason — see lib/checkInNudges.ts's own comment on
  // getCheckInNudgesEnabled for why this needed its own toggle rather than
  // riding on "referral" (which only gates the backend push for a formal
  // referral/status change, not this on-device recurring nudge).
  const [checkInNudgesEnabled, setCheckInNudgesEnabledState] =
    React.useState(true);
  React.useEffect(() => {
    if (!visible) return;
    getCheckInNudgesEnabled().then(setCheckInNudgesEnabledState);
  }, [visible]);

  // Backend gate lives in services/notifications.py:create_notification —
  // missing keys default to enabled, so `undefined` reads as `true`.
  const isEnabled = (key: AnyNotifKey) =>
    key === "deck_reminders"
      ? deckRemindersEnabled
      : key === "checkin_nudges"
        ? checkInNudgesEnabled
        : (notificationPreferences as Partial<Record<NotifKey, boolean>>)[key] !==
          false;

  // The store updates optimistically (and rolls back the key on failure),
  // so the switch stays enabled throughout — no dead time where the user
  // can't re-toggle while the request is in flight. The local deck-reminders
  // key takes a completely different path (AsyncStorage, not a backend
  // PATCH) — it can't fail the way a network request can, so it updates
  // state directly rather than routing through the save-status pill.
  const handleToggle = React.useCallback(
    (key: AnyNotifKey, next: boolean) => {
      if (key === "deck_reminders") {
        setDeckRemindersEnabledState(next);
        setDeckRemindersEnabled(next).then(() => {
          // Turning OFF cancels immediately inside setDeckRemindersEnabled.
          // Turning back ON needs its own (re-)schedule call — the daily
          // reminder otherwise only gets (re-)armed the next time push
          // registration runs, i.e. the next app launch.
          if (next) scheduleDailyDeckReminder(userType);
        });
        return;
      }
      if (key === "checkin_nudges") {
        setCheckInNudgesEnabledState(next);
        // Turning OFF cancels immediately inside setCheckInNudgesEnabled.
        // Turning back ON doesn't need an explicit re-arm here the way deck
        // reminders does — useCheckInReferrals' effect already recomputes +
        // reschedules this role's nudge any time the referral list changes
        // (every fetch, e.g. next app open or check-in sheet open), and
        // scheduleCheckInNudges re-checks this same preference before it
        // schedules anything.
        setCheckInNudgesEnabled(next);
        return;
      }
      run(async () => {
        try {
          await updateNotificationPreferences({ [key]: next });
        } catch {
          showToast(
            "Notification setting could not be saved. Please try again.",
            "error",
          );
          throw new Error("failed");
        }
      }).catch(() => {
        // Status pill + toast already reflect the failure.
      });
    },
    [run, updateNotificationPreferences, showToast, userType],
  );

  return (
    <EditorScreen
      visible={visible}
      onClose={onClose}
      title="Notifications"
      headerRight={<SaveStatusPill status={status} />}
    >
      {/* Never asked yet: iOS Settings has no Notifications row for the app
          until it asks, so ask here instead of sending them there. */}
      {osPermission === "undetermined" && (
        <TouchableOpacity
          style={styles.permissionBanner}
          onPress={requestPushPermission}
          activeOpacity={0.8}
          accessibilityRole="button"
        >
          <Text style={styles.permissionBannerText}>
            Notifications aren&apos;t on yet, so none of these will reach
            you.
          </Text>
          <Text style={styles.permissionBannerLink}>Turn on notifications</Text>
        </TouchableOpacity>
      )}
      {osPermission === "denied" && (
        <TouchableOpacity
          style={styles.permissionBanner}
          onPress={() => {
            Linking.openSettings().catch(() => {});
          }}
          activeOpacity={0.8}
          accessibilityRole="button"
        >
          <Text style={styles.permissionBannerText}>
            Notifications are turned off for this app in your phone&apos;s
            Settings. None of these will arrive until you turn them back
            on.
          </Text>
          <Text style={styles.permissionBannerLink}>Open Settings →</Text>
        </TouchableOpacity>
      )}

      <Text style={styles.groupLabel}>REMINDERS</Text>
      <View style={styles.group}>
        <Row
          notifKey="deck_reminders"
          label="Daily reminders"
          description={`A morning nudge when today's ${userType === "sponsor" ? "applicants" : "roles"} are ready, and an afternoon one if you haven't gone through them yet`}
          value={isEnabled("deck_reminders")}
          onToggle={handleToggle}
        />
        <Row
          notifKey="checkin_nudges"
          label="Referral check-in reminders"
          description="A reminder now and then to say where a referral stands"
          value={isEnabled("checkin_nudges")}
          onToggle={handleToggle}
        />
      </View>

      <Text style={styles.groupLabel}>MATCHES & INTEREST</Text>
      <View style={styles.group}>
        <Row
          notifKey="match"
          label="New matches"
          description="When you and someone else both connect"
          value={isEnabled("match")}
          onToggle={handleToggle}
        />
        {userType === "applicant" && (
          <Row
            notifKey="profile_like"
            label="Someone's interested in you"
            description="A sponsor liked your profile"
            value={isEnabled("profile_like")}
            onToggle={handleToggle}
          />
        )}
        {userType === "sponsor" && (
          <Row
            notifKey="job_like"
            label="Someone's interested in your role"
            description="An applicant liked a role you refer for"
            value={isEnabled("job_like")}
            onToggle={handleToggle}
          />
        )}
        {userType === "sponsor" && (
          <Row
            notifKey="sponsor_request"
            label="Someone asked you to refer them"
            description="An applicant sent you a request about a role"
            value={isEnabled("sponsor_request")}
            onToggle={handleToggle}
          />
        )}
      </View>

      <Text style={styles.groupLabel}>MESSAGES</Text>
      <View style={styles.group}>
        <Row
          notifKey="message"
          label="New messages"
          description="Someone sent you a message"
          value={isEnabled("message")}
          onToggle={handleToggle}
        />
      </View>

      <Text style={styles.groupLabel}>REFERRALS</Text>
      <View style={styles.group}>
        <Row
          notifKey="referral"
          label="Referral updates"
          description={
            userType === "sponsor"
              ? "Someone you referred updates their status"
              : "A sponsor formally refers you, or updates your status"
          }
          value={isEnabled("referral")}
          onToggle={handleToggle}
        />
        {userType === "applicant" && (
          <Row
            notifKey="waitlist"
            label="A role you wanted has a sponsor"
            description="Someone inside can now refer you for a role you asked about"
            value={isEnabled("waitlist")}
            onToggle={handleToggle}
          />
        )}
      </View>
    </EditorScreen>
  );
}

const styles = StyleSheet.create({
  permissionBanner: {
    backgroundColor: Colors.offWhite,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: 14,
    marginBottom: 20,
    gap: 6,
  },
  permissionBannerText: {
    fontFamily: Fonts.sans,
    fontSize: 13,
    lineHeight: 18,
    color: Colors.body,
  },
  permissionBannerLink: {
    fontSize: 13,
    fontFamily: Fonts.sansBold,
    color: Colors.ink,
  },
  groupLabel: {
    fontSize: 12,
    fontFamily: Fonts.sansBold,
    color: Colors.muted,
    letterSpacing: 0.8,
    marginBottom: 10,
    marginTop: 4,
  },
  // Flat hairline group — the Docket rebrand retired the recessed box;
  // rows sit on the paper between rules, same as HubSection.
  group: {
    borderTopWidth: 1,
    borderTopColor: Colors.border,
    marginBottom: 28,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  rowLabel: {
    fontSize: 15,
    fontFamily: Fonts.sansBold,
    color: Colors.ink,
  },
  rowDescription: {
    fontFamily: Fonts.sans,
    fontSize: 12,
    color: Colors.muted,
    marginTop: 2,
    lineHeight: 16,
  },
});
