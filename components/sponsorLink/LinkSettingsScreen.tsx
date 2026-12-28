// LinkSettingsScreen — everything about the sponsor's referral link, pushed
// from the Account card (route: /sponsor-link).
//
//   handle           live availability (debounced), inline reason + a
//                    tappable suggestion; saved only once it's available
//   accepting        active ↔ paused (the page stays up either way)
//   open requests    1–50 stepper; taps batch into one save
//   roles            which of their roles show on the link
//   intro            up to 280 characters, saved when the field is left
//   on your page     name format, photo, Google indexing
//   turn off         the page 404s until they turn it back on
//
// Every switch is optimistic: it moves at once and snaps back with a toast
// if the server says no (useLinkEditor).

import { router } from "expo-router";
import * as Haptics from "expo-haptics";
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  View,
} from "react-native";
import { SaveStatusPill } from "@/components/profile/SaveStatusPill";
import { useAutosaveStatus } from "@/components/profile/useAutosaveStatus";
import { CharCounter } from "@/components/ui/CharCounter";
import { Check, ChevronRight, ExternalLink, Minus, Plus, QrCode } from "@/components/ui/icons";
import { KeyboardAwareScrollView } from "@/components/ui/keyboard";
import { PressableScale } from "@/components/ui/PressableScale";
import { AndroidInputFix, Colors, Fonts, Glass } from "@/constants/theme";
import { openExternalUrl } from "@/lib/openExternalUrl";
import { formColumn, FontScale } from "@/lib/responsive";
import { HANDLE_MAX, isNotFound, type SponsorLink } from "@/lib/sponsorLinks";
import { useToastStore } from "@/stores/useToastStore";
import { useUserProfileStore } from "@/stores/useUserProfileStore";
import { InkButton, LinkScreenShell, OutlineButton, linkText } from "./parts";
import { QrSheet } from "./QrSheet";
import { urlPrefix, webViewUrl } from "./shareLink";
import { cleanHandleInput, useHandleCheck, type HandleCheck } from "./useHandleCheck";
import { linkErrorMessage, useLinkEditor, useMySponsorLink } from "./useSponsorLink";

export const INTRO_MAX = 280;
export const MAX_OPEN_MIN = 1;
export const MAX_OPEN_MAX = 50;
/** The 36pt suggestion / retry chips reach a 44pt target. */
const CHIP_SLOP = { top: 4, bottom: 4, left: 4, right: 4 };
/** Stepper taps within this window go out as one save. */
const STEPPER_COMMIT_MS = 600;

const SWITCH_COLORS = {
  trackColor: { false: Colors.faint, true: Colors.ink },
  thumbColor: Colors.paper,
  ios_backgroundColor: Colors.faint,
} as const;

export function LinkSettingsScreen() {
  const query = useMySponsorLink(true);
  const link = query.data?.link ?? null;
  const autosave = useAutosaveStatus();

  let body: React.ReactNode;
  if (link) {
    body = <SettingsBody link={link} autosave={autosave} />;
  } else if (query.isPending) {
    body = (
      <View style={styles.centerFill}>
        <ActivityIndicator color={Colors.ink} accessibilityLabel="Loading your link" />
      </View>
    );
  } else if (query.data?.unavailable || isNotFound(query.error)) {
    // The feature is off on the server (GET 404'd).
    body = (
      <View style={styles.centerFill}>
        <Text style={[linkText.headline, styles.centerText]}>
          Not available <Text style={linkText.em}>right now.</Text>
        </Text>
        <Text style={[linkText.body, styles.centerText, styles.gap8]}>
          Your referral link isn&apos;t available right now. Check back soon.
        </Text>
        <OutlineButton label="Back to Account" onPress={() => router.back()} style={styles.gap16} />
      </View>
    );
  } else if (query.error) {
    body = (
      <View style={styles.centerFill}>
        <Text style={[linkText.headline, styles.centerText]}>
          Couldn&apos;t load <Text style={linkText.em}>your link.</Text>
        </Text>
        <Text style={[linkText.body, styles.centerText, styles.gap8]}>
          {linkErrorMessage(query.error)}
        </Text>
        <OutlineButton
          label="Try again"
          onPress={() => query.refetch()}
          busy={query.isFetching}
          style={styles.gap16}
        />
      </View>
    );
  } else {
    // No link yet (it's made from the Account card).
    body = (
      <View style={styles.centerFill}>
        <Text style={[linkText.headline, styles.centerText]}>
          Nothing to set up <Text style={linkText.em}>yet.</Text>
        </Text>
        <Text style={[linkText.body, styles.centerText, styles.gap8]}>
          Turn on your referral link from your Account tab first.
        </Text>
        <OutlineButton label="Back to Account" onPress={() => router.back()} style={styles.gap16} />
      </View>
    );
  }

  return (
    <LinkScreenShell title="Referral link" right={<SaveStatusPill status={autosave.status} />}>
      {body}
    </LinkScreenShell>
  );
}

type Autosave = ReturnType<typeof useAutosaveStatus>;

function SettingsBody({ link, autosave }: { link: SponsorLink; autosave: Autosave }) {
  const { patch, setRole } = useLinkEditor();
  const company = useUserProfileStore((s) => s.data?.professional?.company?.trim() || null);
  const first = useUserProfileStore((s) => s.data?.personal?.firstName?.trim() || "");
  const last = useUserProfileStore((s) => s.data?.personal?.lastName?.trim() || "");
  const [qrOpen, setQrOpen] = useState(false);

  /** Run a patch through the header's Saving/Saved pill. Stable identity
   * (reads the latest patch through a ref) so the fields' unmount flushes
   * run once, on unmount, not on every render. */
  const runRef = useRef({ run: autosave.run, patch });
  useLayoutEffect(() => {
    runRef.current = { run: autosave.run, patch };
  }, [autosave.run, patch]);
  const save = useCallback(
    (fields: Parameters<typeof patch>[0], field: string) =>
      runRef.current
        .run(async () => {
          const ok = await runRef.current.patch(fields, { field });
          if (!ok) throw new Error("not saved");
        })
        .then(() => true)
        .catch(() => false),
    [],
  );

  const off = link.status === "off";
  const firstInitial = [first, last ? `${last.charAt(0).toUpperCase()}.` : ""].filter(Boolean).join(" ");
  const full = [first, last].filter(Boolean).join(" ");

  const confirmOff = () => {
    Alert.alert(
      "Turn off your link?",
      "Anyone who opens it will see a page that isn't there. Your handle stays yours, and you can turn it back on anytime.",
      [
        { text: "Cancel", style: "cancel" },
        { text: "Turn off", style: "destructive", onPress: () => save({ status: "off" }, "status") },
      ],
    );
  };

  return (
    <KeyboardAwareScrollView
      bottomOffset={24}
      contentContainerStyle={styles.scroll}
      keyboardShouldPersistTaps="handled"
      showsVerticalScrollIndicator={false}
    >
      <View style={formColumn}>
        <HandleField link={link} autosave={autosave} />

        <Section title="Requests">
          <Group>
            <SwitchRow
              label="Accepting requests"
              detail={
                off
                  ? "Your link is off. Turn it back on below."
                  : "Pause anytime. Your page stays up."
              }
              value={link.status === "active"}
              disabled={off}
              onChange={(v) => save({ status: v ? "active" : "paused" }, "status")}
            />
            <MaxOpenStepper link={link} save={save} />
          </Group>
        </Section>

        <Section
          title="Roles on your link"
          note={`Only roles you sponsor${company ? ` at ${company}` : ""} can be on your link.`}
        >
          {link.roles.length ? (
            <Group>
              {link.roles.map((r) => (
                <SwitchRow
                  key={r.job_id}
                  label={r.title}
                  detail={[company, r.location].filter(Boolean).join(" · ") || null}
                  value={r.show_on_link}
                  onChange={(v) => {
                    autosave
                      .run(async () => {
                        if (!(await setRole(r.job_id, v))) throw new Error("not saved");
                      })
                      .catch(() => {});
                  }}
                />
              ))}
            </Group>
          ) : (
            <PressableScale
              pressedScale={0.985}
              style={[styles.group, styles.emptyRoles]}
              onPress={() => router.navigate("/(tabs)/jobs")}
              accessibilityRole="button"
              accessibilityLabel="No roles yet. Add one in My Roles."
            >
              <Text style={[linkText.body, styles.flex]}>
                No roles yet. Add one in My Roles and it shows up here.
              </Text>
              <ChevronRight color={Colors.faint} size={16} />
            </PressableScale>
          )}
        </Section>

        <IntroField link={link} save={save} />

        <Section title="On your page">
          <Group>
            <RadioRow
              label="Show my name as"
              options={[
                { value: "first_initial", text: firstInitial || "First name and initial" },
                { value: "full", text: full || "Full name" },
              ]}
              value={link.name_display}
              onChange={(v) => save({ name_display: v as SponsorLink["name_display"] }, "name_display")}
            />
            <SwitchRow
              label="Show my photo"
              value={link.show_photo}
              onChange={(v) => save({ show_photo: v }, "show_photo")}
            />
            <SwitchRow
              label="Let Google find my page"
              detail="Off by default. Your link still works for anyone who has it."
              value={link.indexable}
              onChange={(v) => save({ indexable: v }, "indexable")}
            />
          </Group>
        </Section>

        <Section title="Your page">
          <Group>
            <NavRow
              icon={<ExternalLink color={Colors.ink} size={18} strokeWidth={1.9} />}
              label="See your page"
              detail="Opens it the way visitors see it"
              onPress={() => openExternalUrl(webViewUrl(link.url))}
            />
            <NavRow
              icon={<QrCode color={Colors.ink} size={18} strokeWidth={1.9} />}
              label="Show QR code"
              detail="For meetups and slides"
              onPress={() => setQrOpen(true)}
            />
          </Group>
        </Section>

        <View style={styles.offWrap}>
          {off ? (
            <InkButton label="Turn my link back on" onPress={() => save({ status: "active" }, "status")} />
          ) : (
            <PressableScale
              pressedScale={0.97}
              onPress={confirmOff}
              style={styles.offBtn}
              accessibilityRole="button"
              accessibilityLabel="Turn off my link"
            >
              <Text style={styles.offText} maxFontSizeMultiplier={FontScale.label}>
                Turn off my link
              </Text>
            </PressableScale>
          )}
          <Text style={[linkText.note, styles.centerText, styles.gap8]}>
            {off
              ? "While it's off, your page shows as not found."
              : "Turning it off hides your page. Nothing is deleted."}
          </Text>
        </View>
      </View>
      <QrSheet
        visible={qrOpen}
        onClose={() => setQrOpen(false)}
        url={link.url}
        publicName={link.public_name}
        company={company}
        from="settings"
      />
    </KeyboardAwareScrollView>
  );
}

// ── Handle ─────────────────────────────────────────────────────────────

export function handleStatusCopy(check: HandleCheck): { text: string; tone: "muted" | "go" | "danger" } | null {
  switch (check.kind) {
    case "checking":
      return { text: "Checking…", tone: "muted" };
    case "available":
      return { text: "Available", tone: "go" };
    case "invalid":
      return { text: check.message, tone: "danger" };
    case "unavailable":
      return { text: check.message, tone: "danger" };
    case "error":
      return { text: "Couldn't check that right now.", tone: "muted" };
    default:
      return null;
  }
}

function HandleField({ link, autosave }: { link: SponsorLink; autosave: Autosave }) {
  const { patch } = useLinkEditor();
  const showToast = useToastStore((s) => s.showToast);
  const [draft, setDraft] = useState(link.handle);
  const [saving, setSaving] = useState(false);
  const { check, retry } = useHandleCheck(draft, link.handle);
  const status = handleStatusCopy(check);
  const dirty = draft !== link.handle;
  const canSave = dirty && check.kind === "available" && !saving;

  // A save elsewhere (another device) moves the handle: follow it unless
  // they're mid-edit.
  const lastServer = useRef(link.handle);
  useEffect(() => {
    if (lastServer.current !== link.handle) {
      if (draft === lastServer.current) setDraft(link.handle);
      lastServer.current = link.handle;
    }
  }, [link.handle, draft]);

  const submit = async () => {
    if (!canSave) return;
    setSaving(true);
    const next = draft;
    let ok = false;
    await autosave
      .run(async () => {
        ok = await patch({ handle: next }, { field: "handle", optimistic: false });
        if (!ok) throw new Error("not saved");
      })
      .catch(() => {});
    setSaving(false);
    if (ok) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      showToast("Saved. Your old link forwards here for 30 days.", "success");
    } else {
      // Most likely taken in the meantime — re-check so the reason shows.
      retry();
    }
  };

  return (
    <View>
      <Text style={linkText.eyebrow} accessibilityRole="header">
        Your handle
      </Text>
      <View style={[styles.handleBox, check.kind === "invalid" || check.kind === "unavailable" ? styles.handleBoxBad : null]}>
        <Text style={styles.handlePrefix} maxFontSizeMultiplier={FontScale.label} numberOfLines={1}>
          {urlPrefix(link.url, link.handle)}
        </Text>
        <TextInput
          value={draft}
          onChangeText={(t) => setDraft(cleanHandleInput(t))}
          style={styles.handleInput}
          autoCapitalize="none"
          autoCorrect={false}
          spellCheck={false}
          autoComplete="off"
          keyboardType="ascii-capable"
          textContentType="none"
          returnKeyType="done"
          maxLength={HANDLE_MAX}
          onSubmitEditing={submit}
          accessibilityLabel="Your handle"
          accessibilityHint="Letters, numbers and dashes"
          maxFontSizeMultiplier={FontScale.label}
        />
      </View>
      <View style={styles.handleStatusRow} accessibilityLiveRegion="polite">
        {status ? (
          <View style={styles.handleStatus} accessible accessibilityLabel={status.text}>
            {check.kind === "available" ? <Check color={Colors.go} size={15} strokeWidth={2.6} /> : null}
            <Text
              style={[
                styles.statusText,
                status.tone === "go" && styles.statusGo,
                status.tone === "danger" && styles.statusDanger,
              ]}
            >
              {status.text}
            </Text>
          </View>
        ) : null}
        {check.kind === "unavailable" && check.suggestion ? (
          <PressableScale
            pressedScale={0.96}
            style={styles.suggestion}
            hitSlop={CHIP_SLOP}
            onPress={() => setDraft(check.suggestion as string)}
            accessibilityRole="button"
            accessibilityLabel={`Use ${check.suggestion} instead`}
          >
            <Text style={styles.suggestionText}>Try {check.suggestion}</Text>
          </PressableScale>
        ) : null}
        {check.kind === "error" ? (
          <PressableScale
            pressedScale={0.96}
            style={styles.suggestion}
            hitSlop={CHIP_SLOP}
            onPress={retry}
            accessibilityRole="button"
            accessibilityLabel="Check again"
          >
            <Text style={styles.suggestionText}>Try again</Text>
          </PressableScale>
        ) : null}
      </View>
      <Text style={[linkText.note, styles.gap4]}>
        Letters, numbers and dashes. If you change it, your old link keeps working for 30 days.
      </Text>
      {dirty ? (
        <View style={styles.handleActions}>
          <OutlineButton label="Cancel" onPress={() => setDraft(link.handle)} style={styles.flex} />
          <InkButton
            label="Save handle"
            onPress={submit}
            busy={saving}
            disabled={!canSave}
            style={styles.flex}
          />
        </View>
      ) : null}
    </View>
  );
}

// ── Open requests stepper ──────────────────────────────────────────────

function MaxOpenStepper({
  link,
  save,
}: {
  link: SponsorLink;
  save: (fields: { max_open: number }, field: string) => Promise<boolean>;
}) {
  const [pending, setPending] = useState<number | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef<number | null>(null);
  const shown = pending ?? link.max_open;

  const commit = useCallback(async () => {
    timer.current = null;
    const v = latest.current;
    if (v === null) return;
    latest.current = null;
    await save({ max_open: v }, "max_open");
    // Success adopts the server's value; failure rolled the cache back.
    if (latest.current === null) setPending(null);
  }, [save]);

  // Leaving the screen mid-batch still saves the last value.
  useEffect(
    () => () => {
      if (timer.current) {
        clearTimeout(timer.current);
        commit();
      }
    },
    [commit],
  );

  const step = (delta: number) => {
    const next = Math.min(MAX_OPEN_MAX, Math.max(MAX_OPEN_MIN, shown + delta));
    if (next === shown) return;
    Haptics.selectionAsync().catch(() => {});
    setPending(next);
    latest.current = next === link.max_open ? null : next;
    if (timer.current) clearTimeout(timer.current);
    if (latest.current === null) {
      timer.current = null;
      setPending(null);
      return;
    }
    timer.current = setTimeout(commit, STEPPER_COMMIT_MS);
  };

  const over = link.open_count > shown;
  return (
    <View style={styles.row}>
      <View style={styles.flex}>
        <Text style={styles.rowLabel}>Open requests at a time</Text>
        <Text style={[linkText.note, styles.gap2]}>
          {over
            ? `You have ${link.open_count} open now. New requests wait until you're under ${shown}.`
            : "When you're full, new visitors see you're at capacity."}
        </Text>
      </View>
      <View
        style={styles.stepper}
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel="Open requests at a time"
        accessibilityValue={{ min: MAX_OPEN_MIN, max: MAX_OPEN_MAX, now: shown, text: String(shown) }}
        accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
        onAccessibilityAction={(e) => step(e.nativeEvent.actionName === "increment" ? 1 : -1)}
      >
        <PressableScale
          pressedScale={0.9}
          style={[styles.stepBtn, shown <= MAX_OPEN_MIN && styles.stepOff]}
          onPress={() => step(-1)}
          disabled={shown <= MAX_OPEN_MIN}
          accessibilityRole="button"
          accessibilityLabel="Fewer"
          testID="max-open-minus"
        >
          <Minus color={Colors.ink} size={18} strokeWidth={2.2} />
        </PressableScale>
        <Text style={styles.stepValue} maxFontSizeMultiplier={FontScale.label} testID="max-open-value">
          {shown}
        </Text>
        <PressableScale
          pressedScale={0.9}
          style={[styles.stepBtn, shown >= MAX_OPEN_MAX && styles.stepOff]}
          onPress={() => step(1)}
          disabled={shown >= MAX_OPEN_MAX}
          accessibilityRole="button"
          accessibilityLabel="More"
          testID="max-open-plus"
        >
          <Plus color={Colors.ink} size={18} strokeWidth={2.2} />
        </PressableScale>
      </View>
    </View>
  );
}

// ── Intro ──────────────────────────────────────────────────────────────

function IntroField({
  link,
  save,
}: {
  link: SponsorLink;
  save: (fields: { intro: string | null }, field: string) => Promise<boolean>;
}) {
  const saved = link.intro ?? "";
  const [draft, setDraft] = useState(saved);
  const draftRef = useRef(draft);
  const savedRef = useRef(saved);
  useLayoutEffect(() => {
    draftRef.current = draft;
    savedRef.current = saved;
  }, [draft, saved]);

  const flush = useCallback(() => {
    const next = draftRef.current.trim();
    if (next === savedRef.current.trim()) return;
    save({ intro: next ? next : null }, "intro");
  }, [save]);

  // Leaving the screen with the keyboard up still saves what they wrote.
  useEffect(() => () => flush(), [flush]);

  return (
    <Section title="Intro" note="Optional. A line about who you like to refer.">
      <TextInput
        value={draft}
        onChangeText={setDraft}
        onBlur={flush}
        multiline
        maxLength={INTRO_MAX}
        placeholder="Happy to refer designers who love craft. Tell me what you'd want to work on."
        placeholderTextColor={Colors.muted}
        style={styles.intro}
        accessibilityLabel="Intro"
        accessibilityHint={`Up to ${INTRO_MAX} characters. Saved when you leave the field.`}
        textAlignVertical="top"
      />
      <CharCounter count={draft.length} max={INTRO_MAX} style={styles.gap4} />
    </Section>
  );
}

// ── Rows ───────────────────────────────────────────────────────────────

function Section({
  title,
  note,
  children,
}: {
  title: string;
  note?: string;
  children: React.ReactNode;
}) {
  return (
    <View style={styles.section}>
      <Text style={linkText.eyebrow} accessibilityRole="header">
        {title}
      </Text>
      {note ? <Text style={[linkText.note, styles.gap4]}>{note}</Text> : null}
      <View style={styles.gap10}>{children}</View>
    </View>
  );
}

function Group({ children }: { children: React.ReactNode }) {
  const rows = React.Children.toArray(children).filter(Boolean);
  return (
    <View style={styles.group}>
      {rows.map((row, i) => (
        <React.Fragment key={i}>
          {i > 0 ? <View style={styles.rule} /> : null}
          {row}
        </React.Fragment>
      ))}
    </View>
  );
}

function SwitchRow({
  label,
  detail,
  value,
  onChange,
  disabled,
}: {
  label: string;
  detail?: string | null;
  value: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <View style={styles.row}>
      <View style={styles.flex}>
        <Text style={styles.rowLabel}>{label}</Text>
        {detail ? <Text style={[linkText.note, styles.gap2]}>{detail}</Text> : null}
      </View>
      <Switch
        value={value}
        onValueChange={onChange}
        disabled={disabled}
        accessibilityLabel={label}
        accessibilityHint={detail ?? undefined}
        {...SWITCH_COLORS}
      />
    </View>
  );
}

function RadioRow({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: { value: string; text: string }[];
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <View style={styles.radioWrap} accessibilityRole="radiogroup" accessibilityLabel={label}>
      <Text style={styles.rowLabel}>{label}</Text>
      <View style={styles.radioRow}>
        {options.map((o) => {
          const on = o.value === value;
          return (
            <PressableScale
              key={o.value}
              pressedScale={0.97}
              style={[styles.radio, on && styles.radioOn]}
              onPress={() => {
                if (!on) onChange(o.value);
              }}
              accessibilityRole="radio"
              accessibilityState={{ checked: on }}
              accessibilityLabel={o.text}
            >
              <Text style={[styles.radioText, on && styles.radioTextOn]} numberOfLines={1}>
                {o.text}
              </Text>
            </PressableScale>
          );
        })}
      </View>
    </View>
  );
}

function NavRow({
  icon,
  label,
  detail,
  onPress,
}: {
  icon: React.ReactNode;
  label: string;
  detail: string;
  onPress: () => void;
}) {
  return (
    <PressableScale
      pressedScale={0.985}
      style={styles.row}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={detail}
    >
      <View style={styles.navIcon}>{icon}</View>
      <View style={styles.flex}>
        <Text style={styles.rowLabel}>{label}</Text>
        <Text style={[linkText.note, styles.gap2]}>{detail}</Text>
      </View>
      <ChevronRight color={Colors.faint} size={16} />
    </PressableScale>
  );
}

const styles = StyleSheet.create({
  scroll: { paddingHorizontal: 20, paddingTop: 22, paddingBottom: 56 },
  flex: { flex: 1, minWidth: 0 },
  centerFill: { flex: 1, alignItems: "center", justifyContent: "center", padding: 32 },
  centerText: { textAlign: "center" },
  gap2: { marginTop: 2 },
  gap4: { marginTop: 4 },
  gap8: { marginTop: 8 },
  gap10: { marginTop: 10 },
  gap16: { marginTop: 16 },
  section: { marginTop: 28 },
  group: { backgroundColor: Glass.group, borderRadius: 20, paddingHorizontal: 16 },
  rule: { height: StyleSheet.hairlineWidth, backgroundColor: Colors.borderStrong },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingVertical: 12,
    minHeight: 60,
  },
  rowLabel: { fontFamily: Fonts.sansSemiBold, fontSize: 15, color: Colors.ink },
  emptyRoles: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 16 },
  handleBox: {
    marginTop: 10,
    flexDirection: "row",
    alignItems: "center",
    minHeight: 52,
    paddingHorizontal: 14,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: Colors.border,
    backgroundColor: Colors.offWhite,
  },
  handleBoxBad: { borderColor: Colors.danger },
  handlePrefix: { fontFamily: Fonts.sans, fontSize: 16, color: Colors.muted, flexShrink: 1 },
  handleInput: {
    flex: 1,
    minWidth: 80,
    fontFamily: Fonts.sansSemiBold,
    fontSize: 16,
    color: Colors.ink,
    paddingVertical: 12,
    ...AndroidInputFix,
  },
  handleStatusRow: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 10,
    minHeight: 28,
    marginTop: 6,
  },
  handleStatus: { flexDirection: "row", alignItems: "center", gap: 5, flexShrink: 1 },
  statusText: { fontFamily: Fonts.sansMedium, fontSize: 13.5, color: Colors.muted },
  statusGo: { color: Colors.go },
  statusDanger: { color: Colors.danger },
  suggestion: {
    minHeight: 36,
    paddingHorizontal: 12,
    borderRadius: 18,
    justifyContent: "center",
    borderWidth: 1,
    borderColor: Colors.ink,
  },
  suggestionText: { fontFamily: Fonts.sansSemiBold, fontSize: 13.5, color: Colors.ink },
  handleActions: { flexDirection: "row", gap: 10, marginTop: 14 },
  stepper: { flexDirection: "row", alignItems: "center", gap: 4 },
  stepBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: Colors.paper,
    borderWidth: 1,
    borderColor: Colors.border,
    alignItems: "center",
    justifyContent: "center",
  },
  stepOff: { opacity: 0.35 },
  stepValue: {
    minWidth: 36,
    textAlign: "center",
    fontFamily: Fonts.serif,
    fontSize: 22,
    color: Colors.ink,
  },
  intro: {
    minHeight: 110,
    padding: 14,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: Colors.border,
    backgroundColor: Colors.offWhite,
    fontFamily: Fonts.sans,
    fontSize: 15,
    lineHeight: 21,
    color: Colors.ink,
  },
  radioWrap: { paddingVertical: 14 },
  radioRow: { flexDirection: "row", gap: 8, marginTop: 10, flexWrap: "wrap" },
  radio: {
    flexGrow: 1,
    flexBasis: 120,
    minHeight: 44,
    paddingHorizontal: 14,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    backgroundColor: Colors.paper,
    alignItems: "center",
    justifyContent: "center",
  },
  radioOn: { backgroundColor: Colors.ink, borderColor: Colors.ink },
  radioText: { fontFamily: Fonts.sansSemiBold, fontSize: 14, color: Colors.ink },
  radioTextOn: { color: Colors.paper },
  navIcon: { width: 28, alignItems: "center" },
  offWrap: { marginTop: 36, alignItems: "stretch" },
  offBtn: { minHeight: 44, alignItems: "center", justifyContent: "center" },
  offText: { fontFamily: Fonts.sansSemiBold, fontSize: 15, color: Colors.danger },
});
