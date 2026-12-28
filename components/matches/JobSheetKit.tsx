import {
    Check,
    CheckCircle,
    ChevronDown,
    ChevronRight,
    ChevronUp,
    Copy,
    ExternalLink,
    Handshake,
    X,
} from "@/components/ui/icons";
import React, { useEffect, useState } from "react";
import {
    ActivityIndicator,
    Image,
    Share,
    StyleSheet,
    Text,
    TouchableOpacity,
    View,
    type ImageStyle,
    type TextLayoutEvent,
    type TextStyle,
    type ViewStyle,
} from "react-native";
import Animated, { FadeIn,
    useAnimatedStyle,
    useSharedValue,
    withRepeat,
    withTiming,
} from "react-native-reanimated";
import { CompanyLogo } from "../ui/CompanyLogo";
import { StatusChip, type StatusTone } from "../ui/StatusChip";
import { openExternalUrl } from "@/lib/openExternalUrl";
import { hitSlopTo44, sheetColumn } from "@/lib/responsive";
import { Colors, Fonts, Type, Glass } from "@/constants/theme";

// expo-clipboard's NATIVE module may be missing from the running binary
// (dev client / TestFlight build compiled before the package was linked).
// A top-level import would throw at bundle-eval and take down every screen
// that transitively imports this kit — require lazily and degrade instead:
// without the module, copy actions fall back to the system share sheet
// (which includes Copy).
let Clipboard: typeof import("expo-clipboard") | null = null;
try {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  Clipboard = require("expo-clipboard");
} catch {
  Clipboard = null;
}

/**
 * The shared vocabulary of the Matches-surface sheets — the "Docket"
 * system (2026-08 rebrand, replacing the floating-card Gallery): flat
 * sections on paper divided by hairlines, serif identity blocks with
 * square tiles, facts as a caps-key ledger (the deck cards' exact
 * language), and one filled ink pill per surface for the primary action.
 * No canvas tint, no card shadows — depth retired in favor of rules.
 */

// ── Docket tokens ───────────────────────────────────────────────────────

/** Sheet background. The Gallery's soft canvas is gone — sheets sit on
 * paper; kept exported under the old name for the call sites. */
export const CANVAS = Colors.paper;
const HAIRLINE = Colors.border;
const SUB = Colors.body;
const FAINT = Colors.muted;
const TINT = Colors.surface;

/** Bottom inset of a sheet — BarFooter extends its background through it
 * so the bar reads as anchored, not floating. */
const SHEET_BOTTOM = 36;

/** Merge into the sheet's content style.
 *
 * `sheetColumn` caps and centers the actual content box at a readable
 * width (~600pt) even when the DismissibleSheet it's merged onto is
 * allowed to be wider (a caller's own sizing, e.g. `sizing.content` in
 * sharedModalStyles.ts, controls the sheet's outer bounds — this is the
 * content-side cap, not a duplicate of that). On a phone `sheetColumn`'s
 * cap is wider than the screen, so nothing changes there. */
export const canvasSheet: ViewStyle = {
  ...sheetColumn,
  backgroundColor: Colors.paper,
  padding: 20,
  paddingBottom: SHEET_BOTTOM,
};

// ── Close affordances ───────────────────────────────────────────────────

/**
 * Close affordance pinned against the SHEET (absolute) — for sheets whose
 * top region is static (e.g. a fixed header row). Sheets whose content
 * scrolls from the very top should use the hero cards' `onClose` instead,
 * so the button scrolls away with the content it belongs to.
 */
export function SheetCloseButton({ onPress }: { onPress: () => void }) {
  return (
    <TouchableOpacity
      accessibilityRole="button"
      style={styles.closeBtn}
      onPress={onPress}
      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
      accessibilityLabel="Close"
    >
      <X size={16} color={Colors.body} strokeWidth={2.5} />
    </TouchableOpacity>
  );
}

/** Close affordance in a hero block's corner — scrolls with the content. */
function CardCloseButton({ onPress }: { onPress: () => void }) {
  return (
    <TouchableOpacity
      accessibilityRole="button"
      style={g.cardClose}
      onPress={onPress}
      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
      accessibilityLabel="Close"
    >
      <X size={15} color={Colors.body} strokeWidth={2.5} />
    </TouchableOpacity>
  );
}

// ── Journey strip ───────────────────────────────────────────────────────

export interface JourneyStep {
  label: string;
  sub?: string;
  state: "done" | "active" | "todo";
}


// ── Long-form text ──────────────────────────────────────────────────────

/** Body text that collapses to a preview with a Read more toggle.
 *
 * Whether the toggle shows at all is decided by an actual line-count
 * measurement, not a fixed character count — a fixed threshold either
 * shows "Read more" on text that wraps to fewer lines than the collapsed
 * cap at wide sheet widths (post-cap this is less severe, but a 600pt-wide
 * sheet still fits far more per line than a phone) and reveals nothing, or
 * hides it on short-but-heavily-wrapped text. An invisible full-height
 * clone of the same text, at the same width, measures the real line count
 * via `onTextLayout`; the visible Text only clamps once that's known. */
export function ReadMoreText({
  text,
  collapsedLines = 5,
}: {
  text: string;
  collapsedLines?: number;
}) {
  const [expanded, setExpanded] = useState(false);
  const [truncated, setTruncated] = useState(false);
  const [measured, setMeasured] = useState(false);
  useEffect(() => {
    setExpanded(false);
    setTruncated(false);
    setMeasured(false);
  }, [text]);

  const handleMeasureLayout = (e: TextLayoutEvent) => {
    setTruncated(e.nativeEvent.lines.length > collapsedLines);
    setMeasured(true);
  };

  return (
    <>
      {/* Measurement-only clone: zero height + clipped so it never paints
          or takes space, but still lays out (and fires onTextLayout) at
          the real rendered width. Unmounted once measured. */}
      {!measured && (
        <Text
          style={[styles.bodyText, styles.measureText]}
          onTextLayout={handleMeasureLayout}
        >
          {text}
        </Text>
      )}
      <Text
        style={styles.bodyText}
        numberOfLines={truncated && !expanded ? collapsedLines : undefined}
      >
        {text}
      </Text>
      {truncated && (
        <TouchableOpacity
          accessibilityRole="button"
          style={styles.readMoreBtn}
          onPress={() => setExpanded((e) => !e)}
          activeOpacity={0.7}
          hitSlop={hitSlopTo44(60, 25)}
        >
          <Text style={styles.readMoreText}>
            {expanded ? "Show less" : "Show more"}
          </Text>
          {expanded ? (
            <ChevronUp size={14} color={Colors.ink} strokeWidth={2.5} />
          ) : (
            <ChevronDown size={14} color={Colors.ink} strokeWidth={2.5} />
          )}
        </TouchableOpacity>
      )}
    </>
  );
}


// ── Skills (capped) ─────────────────────────────────────────────────────

/**
 * Skill chips capped at `initialCount` with a dashed "+N more" expander —
 * ATS jobs ship 15-20 skills and an unbounded wall of chips dominated the
 * scroll (PM feedback). Shared by every sheet that lists skills.
 */
export function SkillChips({
  skills,
  initialCount = 8,
}: {
  skills: string[];
  initialCount?: number;
}) {
  const [expanded, setExpanded] = useState(false);
  useEffect(() => setExpanded(false), [skills]);
  if (skills.length === 0) return null;
  const shown = expanded ? skills : skills.slice(0, initialCount);
  const hiddenCount = skills.length - shown.length;
  return (
    <View style={g.skillsWrap}>
      {shown.map((skill, idx) => (
        <View key={`${skill}-${idx}`} style={g.skillChip}>
          <Text style={g.skillChipText}>{skill}</Text>
        </View>
      ))}
      {hiddenCount > 0 && (
        <TouchableOpacity
          style={g.skillMore}
          onPress={() => setExpanded(true)}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel={`Show ${hiddenCount} more skills`}
          hitSlop={hitSlopTo44(60, 28)}
        >
          <Text style={g.skillMoreText}>+{hiddenCount} more</Text>
        </TouchableOpacity>
      )}
      {expanded && skills.length > initialCount && (
        <TouchableOpacity
          style={g.skillMore}
          onPress={() => setExpanded(false)}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel="Show fewer skills"
          hitSlop={hitSlopTo44(60, 28)}
        >
          <Text style={g.skillMoreText}>Show fewer</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}


// ── Loading ─────────────────────────────────────────────────────────────

/** Slow-breathing dot for in-progress states. */
export function PulsingDot() {
  const opacity = useSharedValue(1);
  useEffect(() => {
    opacity.value = withRepeat(withTiming(0.25, { duration: 800 }), -1, true);
  }, [opacity]);
  const animatedStyle = useAnimatedStyle(() => ({ opacity: opacity.value }));
  return <Animated.View style={[styles.pulseDot, animatedStyle]} />;
}


// ═══ Docket components ══════════════════════════════════════════════════

/** A flat content section between hairlines — the Docket's basic unit. */
export function Card({
  style,
  children,
}: {
  style?: ViewStyle | ViewStyle[];
  children: React.ReactNode;
}) {
  return <View style={[g.card, style]}>{children}</View>;
}

/** A titled flat section. */
export function SectionCard({
  title,
  children,
}: {
  title?: string;
  children: React.ReactNode;
}) {
  return (
    <View style={g.card}>
      {!!title && <Text style={g.sectionTitle}>{title.toUpperCase()}</Text>}
      {children}
    </View>
  );
}

/**
 * The job's identity — a dossier ID block: square logo tile beside the
 * serif title and company · location line, with the original-posting
 * domain as a quiet trust row.
 */
export function PosterHero({
  logoUrl,
  logoName,
  title,
  company,
  location,
  remote,
  sourceUrl,
  onClose,
}: {
  logoUrl?: string;
  logoName?: string;
  title: string;
  company?: string;
  location?: string;
  remote?: boolean;
  sourceUrl?: string;
  /** Close affordance in the block's corner — scrolls with the content. */
  onClose?: () => void;
}) {
  const domain = sourceUrl ? extractDomainForPill(sourceUrl) : null;
  // "Remote · Remote-friendly" says one thing twice.
  const placeLine = joinDot([
    location,
    remote && !/remote|hybrid/i.test(location ?? "") ? "Remote-friendly" : "",
  ]);
  return (
    <View style={g.hero}>
      {onClose && <CardCloseButton onPress={onClose} />}
      <View style={g.heroRow}>
        <CompanyLogo
          logoUrl={logoUrl}
          name={logoName || company || title}
          size={64}
          borderRadius={16}
          initialFontSize={26}
        />
        <View style={g.heroText}>
          <Text style={g.heroTitle} numberOfLines={3}>
            {title}
          </Text>
          {!!(company || placeLine) && (
            <Text style={g.heroSub} numberOfLines={2}>
              {!!company && <Text style={g.heroSubEm}>{company}</Text>}
              {company && placeLine ? " · " : ""}
              {placeLine}
            </Text>
          )}
        </View>
      </View>
      {!!domain && (
        <TouchableOpacity
          accessibilityRole="button"
          style={g.sourceRow}
          onPress={() => openExternalUrl(sourceUrl)}
          activeOpacity={0.7}
          accessibilityLabel={`View original posting on ${domain}`}
        >
          <ExternalLink size={12} color={SUB} strokeWidth={2.2} />
          <Text style={g.sourceRowText}>{domain}</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

// Local, dependency-free domain trim for the source row (jobTransforms'
// extractDisplayDomain lives with the jobs feature; the kit stays leaf).
function extractDomainForPill(url: string): string | null {
  try {
    const host = new URL(url).hostname;
    return host.replace(/^www\./, "") || null;
  } catch {
    return null;
  }
}

/** " · "-joins the present parts. */
function joinDot(parts: (string | undefined | null)[]): string {
  return parts.filter((p) => !!p && p.trim().length > 0).join(" · ");
}

/** A person's photo, or their initial when there is none or it won't load. */
function PersonPhoto({
  image,
  name,
  style,
  initialStyle,
}: {
  image?: string;
  name: string;
  style: ImageStyle & ViewStyle;
  initialStyle: TextStyle;
}) {
  const [failedUri, setFailedUri] = useState<string | null>(null);
  if (image && image !== failedUri) {
    return (
      <Image
        source={{ uri: image }}
        style={style}
        onError={() => setFailedUri(image)}
        testID="person-photo"
      />
    );
  }
  return (
    <View style={[style, g.personAvatarFallback]}>
      <Text style={initialStyle}>{(name || "?")[0].toUpperCase()}</Text>
    </View>
  );
}

/**
 * A person's identity — the same dossier ID block with a square photo.
 * Status chips render as outlined caps chips under the identity (the
 * caller's accent color carries through for e.g. "Wants to connect").
 */
export function PersonHero({
  name,
  image,
  meta,
  location,
  infoPill,
  pill,
  onClose,
}: {
  name: string;
  image?: string;
  meta?: string;
  location?: string;
  /** Quiet extra fact line under the meta — e.g. tenure or experience. */
  infoPill?: string;
  pill?: { label: string; tone?: StatusTone };
  /** Close affordance in the block's corner — scrolls with the content. */
  onClose?: () => void;
}) {
  return (
    <View style={g.hero}>
      {onClose && <CardCloseButton onPress={onClose} />}
      <View style={g.heroRow}>
        <PersonPhoto
          image={image}
          name={name}
          style={g.personAvatar}
          initialStyle={g.personAvatarInitial}
        />
        <View style={g.heroText}>
          <Text style={g.heroTitle} numberOfLines={2}>
            {name}
          </Text>
          {!!(meta || location) && (
            <Text style={g.heroSub} numberOfLines={2}>
              {joinDot([meta, location])}
            </Text>
          )}
          {!!infoPill && (
            <Text style={g.heroFact} numberOfLines={1}>
              {infoPill}
            </Text>
          )}
        </View>
      </View>
      {pill && (
        <View style={g.heroChipRow}>
          <StatusChip label={pill.label} tone={pill.tone ?? "active"} />
        </View>
      )}
    </View>
  );
}

/**
 * Fact ledger — the deck cards' caps-key rows (was the App-Store stat
 * strip). Same {label, value} API; labels become ledger keys.
 */
export function StatStrip({
  stats,
}: {
  stats: { label: string; value: string }[];
}) {
  if (stats.length === 0) return null;
  return (
    <View style={g.ledger}>
      {stats.map((s) => (
        <View key={s.label} style={g.ledgerRow}>
          <Text style={g.ledgerKey} numberOfLines={1}>
            {s.label.toUpperCase()}
          </Text>
          <Text style={g.ledgerValue} numberOfLines={2}>
            {s.value}
          </Text>
        </View>
      ))}
    </View>
  );
}

/**
 * The insider block — flat identity row under a caps label, with their
 * words as a serif quote (the Vouch voice) when a note is present.
 */
export function HostCard({
  label,
  name,
  role,
  image,
  pill,
  note,
  children,
}: {
  label: string;
  name: string;
  role?: string;
  image?: string;
  pill?: { label: string; tone?: "neutral" | "red" };
  note?: string;
  children?: React.ReactNode;
}) {
  const red = pill?.tone === "red";
  return (
    <View style={g.card}>
      <Text style={g.sectionTitle}>{label.toUpperCase()}</Text>
      <View style={g.hostRow}>
        <PersonPhoto
          image={image}
          name={name}
          style={g.hostAvatar}
          initialStyle={g.hostAvatarInitial}
        />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={g.hostName} numberOfLines={1}>
            {name}
          </Text>
          {!!role && (
            <Text style={g.hostRole} numberOfLines={2}>
              {role}
            </Text>
          )}
        </View>
      </View>
      {pill && (
        <View style={g.heroChipRow}>
          <StatusChip label={pill.label} tone={red ? "muted" : "active"} />
        </View>
      )}
      {!!note && (
        <View style={g.hostQuote}>
          <Text style={g.hostQuoteMark}>“</Text>
          <Text style={g.hostQuoteText}>{note}</Text>
        </View>
      )}
      {children}
    </View>
  );
}

/**
 * A tappable role object — logo tile, label, title, chevron. The person
 * sheet's doorway into the job sheet. Stays a bounded object (it's a
 * button, not a section).
 */
export function RoleTicket({
  label,
  title,
  company,
  logoUrl,
  onPress,
}: {
  label: string;
  title: string;
  company?: string;
  logoUrl?: string | null;
  onPress?: () => void;
}) {
  return (
    <TouchableOpacity
      style={g.ticketRow}
      onPress={onPress}
      disabled={!onPress}
      activeOpacity={0.75}
      accessibilityRole={onPress ? "button" : undefined}
      accessibilityLabel={onPress ? `View job: ${title}` : undefined}
    >
      <CompanyLogo
        logoUrl={logoUrl || undefined}
        name={company || title}
        size={44}
        borderRadius={12}
        initialFontSize={18}
      />
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={g.ticketLabel}>{label.toUpperCase()}</Text>
        <Text style={g.ticketTitle} numberOfLines={1}>
          {title}
        </Text>
        {!!company && (
          <Text style={g.ticketCompany} numberOfLines={1}>
            {company}
          </Text>
        )}
      </View>
      {onPress && (
        <ChevronRight color={Colors.faint} size={18} strokeWidth={2.2} />
      )}
    </TouchableOpacity>
  );
}

/**
 * Journey timeline — flat rows on a dot rail; done stages fill ink,
 * the active stage breathes, todo stages stay hollow.
 */
export function Timeline({ steps }: { steps: JourneyStep[] }) {
  return (
    <View style={[g.card, { paddingVertical: 14 }]}>
      {steps.map((s, i) => (
        <View key={s.label} style={g.tlRow}>
          <View style={g.tlRail}>
            {s.state === "done" ? (
              <View style={g.tlDotDone}>
                <Check size={9} color={Colors.paper} strokeWidth={3.5} />
              </View>
            ) : s.state === "active" ? (
              <View style={g.tlDotActive}>
                <PulsingDot />
              </View>
            ) : (
              <View style={g.tlDotTodo} />
            )}
            {i < steps.length - 1 && (
              <View
                style={[
                  g.tlLine,
                  steps[i + 1].state === "done" && g.tlLineDone,
                ]}
              />
            )}
          </View>
          <View style={g.tlContent}>
            <Text
              style={[g.tlLabel, s.state === "todo" && { color: Colors.faint }]}
              numberOfLines={1}
            >
              {s.label}
            </Text>
            {!!s.sub && <Text style={g.tlSub}>{s.sub}</Text>}
          </View>
        </View>
      ))}
    </View>
  );
}

/**
 * The insider seat, still empty — a quiet dashed frame. `filled` flips
 * it solid when someone arrives.
 */
export function EmptySeatCard({
  title,
  body,
  filled,
}: {
  title: string;
  body: string;
  filled?: boolean;
}) {
  return (
    <View style={[g.emptySeat, filled && g.emptySeatFilled]}>
      <View style={g.emptySeatIcon}>
        {filled ? (
          <CheckCircle size={26} color={Colors.ink} strokeWidth={2.2} />
        ) : (
          <Handshake size={26} color={FAINT} strokeWidth={1.8} />
        )}
      </View>
      <Text style={g.emptySeatTitle}>{title}</Text>
      <Text style={g.emptySeatBody}>{body}</Text>
    </View>
  );
}

/** Ink CTA pill (or outline variant). */
export function PillButton({
  label,
  icon,
  onPress,
  loading,
  disabled,
  spinnerOnLoading,
  variant = "primary",
  stretch,
}: {
  label: string;
  icon?: React.ReactNode;
  onPress: () => void;
  loading?: boolean;
  disabled?: boolean;
  spinnerOnLoading?: boolean;
  variant?: "primary" | "outline";
  stretch?: boolean;
}) {
  const outline = variant === "outline";
  return (
    <TouchableOpacity
      accessibilityRole="button"
      style={[
        g.pillBtn,
        outline && g.pillBtnOutline,
        stretch && { flex: 1 },
        (loading || disabled) && { opacity: 0.55 },
      ]}
      onPress={onPress}
      disabled={loading || disabled}
      activeOpacity={0.85}
    >
      {loading && spinnerOnLoading ? (
        <ActivityIndicator
          size="small"
          color={outline ? Colors.ink : Colors.paper}
        />
      ) : (
        <>
          {icon}
          <Text style={[g.pillBtnText, outline && { color: Colors.ink }]}>
            {label}
          </Text>
        </>
      )}
    </TouchableOpacity>
  );
}

/**
 * Action bar pinned under the scroll — context on the left (with
 * waiting/done affordances), a compact pill on the right. With no
 * context the pill stretches full width. `children` renders below the
 * row for quiet secondary actions.
 */
export function BarFooter({
  context,
  button,
  children,
}: {
  context?: {
    title: string;
    sub?: string;
    waiting?: boolean;
    done?: boolean;
    /** Small leading glyph (≈13px) for states that aren't waiting/done —
     * e.g. a lock on a members-only action. */
    icon?: React.ReactNode;
  };
  button?: {
    label: string;
    icon?: React.ReactNode;
    onPress: () => void;
    loading?: boolean;
    disabled?: boolean;
    spinnerOnLoading?: boolean;
  };
  children?: React.ReactNode;
}) {
  return (
    <View style={g.footer}>
      <View style={g.footerRow}>
        {context && (
          /* Keyed on done so the pending→done swap fades in rather than
             hard-cutting (the check + message appear as a confirmation). */
          <Animated.View
            key={context.done ? "done" : "pending"}
            entering={FadeIn.duration(220)}
            style={{ flex: 1, paddingRight: 12 }}
          >
            <View style={g.footerTitleRow}>
              {context.waiting && <PulsingDot />}
              {context.done && (
                <CheckCircle size={13} color={Colors.ink} strokeWidth={2.5} />
              )}
              {context.icon}
              <Text style={g.footerTitle} numberOfLines={1}>
                {context.title}
              </Text>
            </View>
            {!!context.sub && (
              <Text style={g.footerSub} numberOfLines={1}>
                {context.sub}
              </Text>
            )}
          </Animated.View>
        )}
        {button && (
          <PillButton
            label={button.label}
            icon={button.icon}
            onPress={button.onPress}
            loading={button.loading}
            disabled={button.disabled}
            spinnerOnLoading={button.spinnerOnLoading}
            stretch={!context}
          />
        )}
      </View>
      {children}
    </View>
  );
}

/** Quiet centered text action (e.g. "Not right now", destructive confirms). */
export function QuietAction({
  label,
  onPress,
  destructive,
  loading,
}: {
  label: string;
  onPress: () => void;
  destructive?: boolean;
  loading?: boolean;
}) {
  return (
    <TouchableOpacity
      accessibilityRole="button"
      style={g.quietAction}
      onPress={onPress}
      disabled={loading}
      activeOpacity={0.7}
      hitSlop={hitSlopTo44(80, 32)}
    >
      {loading ? (
        <ActivityIndicator
          size="small"
          color={destructive ? Colors.danger : Colors.muted}
        />
      ) : (
        <Text
          style={[g.quietActionText, destructive && { color: Colors.danger }]}
        >
          {label}
        </Text>
      )}
    </TouchableOpacity>
  );
}

/**
 * Whole-surface selection card — an attestation/choice the user commits to
 * by tapping ANYWHERE on the card (testers didn't recognize bare text rows
 * as tappable). Stays a bounded object; selected flips the border ink.
 */
export function SelectionCard({
  icon,
  title,
  description,
  selected,
  onToggle,
}: {
  icon?: React.ReactNode;
  title: string;
  description?: string;
  selected: boolean;
  onToggle: () => void;
}) {
  return (
    <TouchableOpacity
      style={[g.selectRow, selected && g.selectRowSelected]}
      onPress={onToggle}
      activeOpacity={0.75}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: selected }}
      accessibilityLabel={title}
    >
      {icon && <View style={g.selectIcon}>{icon}</View>}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={g.selectTitle}>{title}</Text>
        {!!description && (
          <Text style={g.selectDescription}>{description}</Text>
        )}
      </View>
      <View style={[g.selectCheck, selected && g.selectCheckOn]}>
        {selected && <Check size={13} color={Colors.paper} strokeWidth={3.5} />}
      </View>
    </TouchableOpacity>
  );
}

export interface PacketField {
  label: string;
  value: string;
}

/**
 * The referral packet — the applicant's details a sponsor types into their
 * company's ATS portal. Every row tap-copies its value; Copy All puts the
 * whole packet on the clipboard as label: value lines. `onCopied` lets the
 * caller toast.
 */
export function PacketCard({
  title = "Referral packet",
  fields,
  onCopied,
}: {
  title?: string;
  fields: PacketField[];
  onCopied?: (what: string) => void;
}) {
  const rows = fields.filter((f) => !!f.value);
  if (rows.length === 0) return null;
  const put = (text: string, what: string) => {
    if (Clipboard) {
      Clipboard.setStringAsync(text).catch(() => {});
      onCopied?.(what);
    } else {
      // No native clipboard in this binary — the share sheet's Copy
      // action covers it (no onCopied toast; the sheet IS the feedback).
      Share.share({ message: text }).catch(() => {});
    }
  };
  const copyOne = (f: PacketField) => put(f.value, f.label);
  const copyAll = () =>
    put(rows.map((f) => `${f.label}: ${f.value}`).join("\n"), "Everything");
  return (
    <View style={g.card}>
      <Text style={g.sectionTitle}>{title.toUpperCase()}</Text>
      {rows.map((f, i) => (
        <TouchableOpacity
          key={f.label}
          style={[g.packetRow, i === rows.length - 1 && { borderBottomWidth: 0 }]}
          onPress={() => copyOne(f)}
          activeOpacity={0.7}
          accessibilityRole="button"
          accessibilityLabel={`Copy ${f.label}`}
        >
          <Text style={g.packetLabel}>{f.label.toUpperCase()}</Text>
          <Text style={g.packetValue} numberOfLines={2}>
            {f.value}
          </Text>
          <Copy size={14} color={Colors.muted} strokeWidth={2} />
        </TouchableOpacity>
      ))}
      <TouchableOpacity
        style={g.packetCopyAll}
        onPress={copyAll}
        activeOpacity={0.75}
        accessibilityRole="button"
        accessibilityLabel="Copy the whole packet"
      >
        <Copy size={13} color={Colors.ink} strokeWidth={2.2} />
        <Text style={g.packetCopyAllText}>Copy all</Text>
      </TouchableOpacity>
    </View>
  );
}

/** Pulsing placeholder section for content that's still loading. */
export function SkeletonCard({ title }: { title?: string }) {
  const opacity = useSharedValue(0.9);
  useEffect(() => {
    opacity.value = withRepeat(withTiming(0.35, { duration: 700 }), -1, true);
  }, [opacity]);
  const animatedStyle = useAnimatedStyle(() => ({ opacity: opacity.value }));
  return (
    <View style={g.card}>
      {!!title && <Text style={g.sectionTitle}>{title.toUpperCase()}</Text>}
      <Animated.View style={animatedStyle}>
        <View style={[g.skelBar, { width: "100%" }]} />
        <View style={[g.skelBar, { width: "94%" }]} />
        <View style={[g.skelBar, { width: "68%", marginBottom: 0 }]} />
      </Animated.View>
    </View>
  );
}

const g = StyleSheet.create({
  // A flat section between hairlines — bg/shadow/radius retired.
  card: {
    paddingVertical: 16,
    borderBottomWidth: 1,
    borderBottomColor: HAIRLINE,
  },
  // 12px floor per the section-header accessibility feedback.
  sectionTitle: {
    fontSize: 12,
    fontFamily: Fonts.sansBold,
    color: FAINT,
    letterSpacing: 0.8,
    marginBottom: 10,
  },
  // Same look as SheetCloseButton (paper, hairline) so the two close
  // affordances read as one control.
  cardClose: {
    position: "absolute",
    top: 0,
    right: 0,
    zIndex: 2,
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: Glass.onPaper,
    alignItems: "center",
    justifyContent: "center",
  },

  // ── Hero ID blocks ────────────────────────────────────────────────
  hero: { paddingTop: 8, paddingBottom: 16 },
  heroRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    // Keep the identity clear of the corner close affordance.
    paddingRight: 26,
  },
  heroText: { flex: 1, minWidth: 0 },
  heroTitle: {
    fontFamily: Type.heading.fontFamily,
    fontSize: 22,
    lineHeight: 27,
    color: Colors.ink,
    letterSpacing: -0.3,
  },
  heroSub: {
    fontSize: 13.5,
    fontFamily: Fonts.sansMedium,
    color: SUB,
    lineHeight: 19,
    marginTop: 5,
  },
  heroSubEm: {
    fontFamily: Fonts.serifItalic,
    fontSize: 14.5,
    color: Colors.muted,
  },
  heroFact: {
    fontSize: 12.5,
    fontFamily: Fonts.sansMedium,
    color: Colors.muted,
    marginTop: 3,
  },
  heroChipRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
    marginTop: 12,
  },
  sourceRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: 12,
    alignSelf: "flex-start",
  },
  sourceRowText: {
    fontSize: 13,
    fontFamily: Fonts.sansSemiBold,
    color: SUB,
  },
  personAvatar: {
    width: 64,
    height: 64,
    borderRadius: 16,
    backgroundColor: TINT,
  },
  personAvatarFallback: {
    backgroundColor: TINT,
    borderWidth: 1,
    borderColor: HAIRLINE,
    alignItems: "center",
    justifyContent: "center",
  },
  personAvatarInitial: {
    fontFamily: Fonts.serif,
    fontSize: 24,
    color: Colors.muted,
  },

  // ── Ledger (was the stat strip) ───────────────────────────────────
  ledger: { borderTopWidth: 1, borderTopColor: HAIRLINE },
  ledgerRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
    paddingVertical: 11,
    borderBottomWidth: 1,
    borderBottomColor: HAIRLINE,
  },
  ledgerKey: {
    // minWidth, not width: ledgerValue (flex:1, alongside it in the same
    // row) absorbs whatever the key's own content needs beyond 106pt, so a
    // caps-key label at large Dynamic Type can grow instead of clipping its
    // numberOfLines={1} text.
    minWidth: 106,
    flexShrink: 0,
    fontSize: 12,
    fontFamily: Fonts.sansBold,
    letterSpacing: 1,
    color: FAINT,
    paddingTop: 2,
  },
  ledgerValue: {
    flex: 1,
    minWidth: 0,
    fontFamily: Fonts.sansSemiBold,
    fontSize: 13.5,
    color: Colors.ink,
    lineHeight: 19,
  },

  // ── Insider block ─────────────────────────────────────────────────
  hostRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 13,
  },
  hostAvatar: {
    width: 48,
    height: 48,
    borderRadius: 12,
    backgroundColor: TINT,
  },
  hostAvatarInitial: {
    fontFamily: Fonts.serif,
    fontSize: 18,
    color: Colors.muted,
  },
  hostName: {
    fontFamily: Fonts.sansBold,
    fontSize: 15.5,
    color: Colors.ink,
    letterSpacing: -0.2,
  },
  hostRole: {
    fontSize: 12.5,
    fontFamily: Fonts.sansMedium,
    color: SUB,
    marginTop: 2,
  },
  hostQuote: { marginTop: 14 },
  hostQuoteMark: {
    fontFamily: Fonts.serif,
    fontSize: 30,
    lineHeight: 32,
    color: Colors.faint,
    marginBottom: -8,
  },
  hostQuoteText: {
    fontFamily: Fonts.serifItalic,
    fontSize: 16,
    lineHeight: 23,
    color: Colors.ink,
  },

  // ── Role ticket (bounded button) ──────────────────────────────────
  ticketRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: Colors.paper,
    borderWidth: 1,
    borderColor: HAIRLINE,
    borderRadius: 16,
    padding: 13,
    marginVertical: 8,
  },
  ticketLabel: {
    fontSize: 12,
    fontFamily: Fonts.sansBold,
    letterSpacing: 1.2,
    color: FAINT,
    marginBottom: 2,
  },
  ticketTitle: {
    fontSize: 15,
    fontFamily: Fonts.sansBold,
    color: Colors.ink,
  },
  ticketCompany: { fontSize: 12.5, fontFamily: Fonts.sansMedium, color: SUB, marginTop: 1 },

  // ── Timeline ──────────────────────────────────────────────────────
  tlRow: { flexDirection: "row", minHeight: 44 },
  tlRail: { width: 24, alignItems: "center" },
  tlDotDone: {
    width: 15,
    height: 15,
    borderRadius: 7.5,
    backgroundColor: Colors.ink,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 5,
  },
  tlDotActive: {
    width: 15,
    height: 15,
    borderRadius: 7.5,
    backgroundColor: Colors.paper,
    borderWidth: 1.5,
    borderColor: Colors.ink,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 5,
  },
  tlDotTodo: {
    width: 15,
    height: 15,
    borderRadius: 7.5,
    backgroundColor: Colors.paper,
    borderWidth: 1.5,
    borderColor: Colors.border,
    marginTop: 5,
  },
  tlLine: {
    flex: 1,
    width: 1.5,
    backgroundColor: Colors.border,
    marginVertical: 3,
  },
  tlLineDone: { backgroundColor: Colors.ink },
  tlContent: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    marginLeft: 10,
    paddingVertical: 3,
    marginBottom: 8,
  },
  tlLabel: {
    fontFamily: Fonts.sansSemiBold,
    fontSize: 14,
    color: Colors.ink,
    flexShrink: 1,
  },
  tlSub: { fontSize: 12, fontFamily: Fonts.sansMedium, color: FAINT, marginLeft: 8 },

  // ── Empty seat ────────────────────────────────────────────────────
  emptySeat: {
    alignItems: "center",
    borderWidth: 1.5,
    borderColor: Colors.borderStrong,
    borderStyle: "dashed",
    borderRadius: 18,
    paddingVertical: 24,
    paddingHorizontal: 20,
    marginVertical: 8,
  },
  emptySeatFilled: {
    borderStyle: "solid",
    borderWidth: 1,
    borderColor: HAIRLINE,
  },
  emptySeatIcon: {
    width: 56,
    height: 56,
    borderRadius: 14,
    backgroundColor: TINT,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 12,
  },
  emptySeatTitle: {
    fontFamily: Type.heading.fontFamily,
    fontSize: 18,
    color: Colors.ink,
    textAlign: "center",
  },
  emptySeatBody: {
    fontSize: 13,
    fontFamily: Fonts.sansMedium,
    color: SUB,
    marginTop: 4,
    textAlign: "center",
    lineHeight: 19,
  },

  // ── Skills ────────────────────────────────────────────────────────
  skillsWrap: { flexDirection: "row", flexWrap: "wrap", gap: 7 },
  // Radius = half the one-line height (6 + 17 + 6), not 999: one line is a
  // pill, and a long skill that wraps becomes a rounded rectangle. With 999
  // a wrapped chip turned into an oval and its corner text sat outside the
  // tint. maxWidth keeps one very long skill inside the sheet.
  skillChip: {
    backgroundColor: TINT,
    borderRadius: 14.5,
    paddingHorizontal: 12,
    paddingVertical: 6,
    maxWidth: "100%",
  },
  skillChipText: { fontSize: 12.5, lineHeight: 17, fontFamily: Fonts.sansSemiBold, color: SUB },
  skillMore: {
    borderWidth: 1,
    borderStyle: "dashed",
    borderColor: Colors.faint,
    borderRadius: 14.5,
    paddingHorizontal: 12,
    paddingVertical: 5,
    minHeight: 29,
    justifyContent: "center",
  },
  skillMoreText: { fontSize: 12.5, lineHeight: 17, fontFamily: Fonts.sansBold, color: Colors.muted },

  // ── CTA / footer ──────────────────────────────────────────────────
  pillBtn: {
    backgroundColor: Colors.ink,
    borderRadius: 999,
    // Same 54pt as every sheet's main button (2026-12 modal sweep).
    minHeight: 54,
    paddingVertical: 14,
    paddingHorizontal: 24,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  pillBtnOutline: {
    backgroundColor: Colors.paper,
    borderWidth: 1.5,
    borderColor: Colors.ink,
  },
  pillBtnText: {
    fontFamily: Fonts.sansSemiBold,
    color: Colors.paper,
    fontSize: 16,
    letterSpacing: -0.2,
  },
  footer: {
    // Bleed through the sheet's padding on all three closed sides so the
    // bar's paper runs edge-to-edge AND down to the screen bottom. The
    // sheet's EFFECTIVE horizontal padding is 28, not 20: every consumer
    // merges this kit's canvasSheet onto sharedModalStyles' modalContent,
    // whose `paddingHorizontal: 28` is more specific than (and so wins
    // over) canvasSheet's generic `padding: 20` for the left/right sides
    // regardless of style-array order — RN always resolves the more
    // specific padding property first. A -20 bleed here left the footer's
    // hairline 8pt short of each edge on every device, not just iPad.
    marginHorizontal: -28,
    marginBottom: -SHEET_BOTTOM,
    paddingHorizontal: 28,
    paddingTop: 14,
    paddingBottom: SHEET_BOTTOM,
    borderTopWidth: 1,
    borderTopColor: HAIRLINE,
    backgroundColor: Colors.paper,
  },
  footerRow: {
    flexDirection: "row",
    alignItems: "center",
    minHeight: 46,
  },
  footerTitleRow: { flexDirection: "row", alignItems: "center", gap: 6 },
  footerTitle: {
    fontSize: 14,
    fontFamily: Fonts.sansBold,
    color: Colors.ink,
    flexShrink: 1,
  },
  footerSub: { fontSize: 12, fontFamily: Fonts.sansMedium, color: SUB, marginTop: 2 },
  quietAction: {
    alignItems: "center",
    justifyContent: "center",
    marginTop: 12,
    paddingVertical: 6,
  },
  quietActionText: { fontSize: 14, fontFamily: Fonts.sansSemiBold, color: Colors.muted },
  skelBar: {
    height: 12,
    borderRadius: 6,
    backgroundColor: Colors.border,
    marginBottom: 10,
  },

  // ── Selection / packet ────────────────────────────────────────────
  selectRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: Colors.paper,
    borderWidth: 1,
    borderColor: HAIRLINE,
    borderRadius: 16,
    padding: 16,
    marginBottom: 10,
  },
  selectRowSelected: {
    borderColor: Colors.ink,
    borderWidth: 1.5,
  },
  selectIcon: {
    width: 38,
    height: 38,
    borderRadius: 10,
    backgroundColor: TINT,
    alignItems: "center",
    justifyContent: "center",
  },
  selectTitle: {
    fontSize: 15,
    fontFamily: Fonts.sansBold,
    color: Colors.ink,
  },
  selectDescription: {
    fontSize: 12,
    fontFamily: Fonts.sansMedium,
    color: SUB,
    marginTop: 2,
    lineHeight: 17,
  },
  selectCheck: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: Colors.borderStrong,
    alignItems: "center",
    justifyContent: "center",
  },
  selectCheckOn: {
    backgroundColor: Colors.ink,
    borderColor: Colors.ink,
  },
  packetRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: HAIRLINE,
  },
  packetLabel: {
    // minWidth, not width — packetValue (flex:1 in the same row) absorbs
    // the label's own growth at large Dynamic Type instead of it wrapping
    // mid-word inside a fixed box.
    minWidth: 96,
    fontSize: 12,
    fontFamily: Fonts.sansBold,
    color: FAINT,
    letterSpacing: 0.8,
  },
  packetValue: {
    flex: 1,
    fontSize: 14,
    fontFamily: Fonts.sansBold,
    color: Colors.ink,
  },
  packetCopyAll: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 6,
    marginTop: 12,
    paddingVertical: 11,
    borderRadius: 999,
    borderWidth: 1.5,
    borderColor: Colors.ink,
    backgroundColor: Colors.paper,
  },
  packetCopyAllText: {
    fontSize: 13,
    fontFamily: Fonts.sansBold,
    color: Colors.ink,
  },
});

const styles = StyleSheet.create({
  closeBtn: {
    position: "absolute",
    top: 20,
    right: 20,
    zIndex: 10,
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: Glass.onPaper,
    alignItems: "center",
    justifyContent: "center",
  },
  bodyText: { fontFamily: Fonts.sans, fontSize: 14, color: Colors.body, lineHeight: 22 },
  // Zero-height + clipped: lays out (so onTextLayout still fires with the
  // real line count) without painting or taking up space.
  measureText: { height: 0, overflow: "hidden" },
  readMoreBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    alignSelf: "flex-start",
    marginTop: 8,
    paddingVertical: 4,
  },
  readMoreText: {
    fontSize: 13,
    fontFamily: Fonts.sansBold,
    color: Colors.ink,
  },
  pulseDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: Colors.muted,
  },
});
