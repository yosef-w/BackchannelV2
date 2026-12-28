// referralRows — the Referrals tab's data model, kept pure (no React, no
// fetching) so the list, the tab badge, and the tests all derive from the
// exact same rules.
//
// Every relationship is ONE row: a conversation, the match behind it, and
// the referral made on it are the same applicant + sponsor + role, joined
// here on (role id, the other person's id). Rows that have no conversation
// yet (interest, sponsor requests, liked roles) get rows of their own. Each
// row lands in exactly one group:
//
//   action    someone is waiting on YOU (interest to answer, an unread
//             message, a brand-new match, a referral status gone quiet)
//   progress  matched or referred and moving
//   waiting   applicant only — roles they liked that no sponsor has
//             answered yet
//   closed    hired, didn't move forward, withdrawn, unmatched
//
// The tab badge is the action group's size, so the number on the tab is
// always exactly the number of rows under "Your move" (the Up next card plus
// the rest of the queue).

import type { ConversationRow } from "@/lib/api";
import type {
  InterestedApplicant,
  InterestedSponsor,
  JobOpportunity,
  Match,
  Referral,
  SponsorRequest,
  WaitlistedJob,
} from "../matches/matchesQueries";
import { settleWaitlist } from "../matches/settleWaitlist";

export type ReferralRole = "applicant" | "sponsor";
export type ReferralGroup = "action" | "progress" | "waiting" | "closed";

/** The four steps every referral moves through, in order. */
export const TRACK_STEPS = [
  "Matched",
  "Submitted",
  "Interviewing",
  "Outcome",
] as const;
export type TrackStep = 0 | 1 | 2 | 3;

const INTERVIEW_STAGES = ["Recruiter Screen", "HM Interview", "Final Round"];
const OFF_TRACK_STAGES = ["Didn't move forward", "No Longer Active"];

export interface StageInfo {
  /** Index into TRACK_STEPS. */
  step: TrackStep;
  /** The specific stage, e.g. "HM Interview", "Referred", "Hired". */
  label: string;
  /** on = still moving · won = hired · off = ended without an offer. */
  tone: "on" | "won" | "off";
  /** True once the relationship is over (hired, ended, withdrawn). */
  closed: boolean;
}

/** Where a pairing stands. No referral yet = Matched. */
export function stageInfo(
  referral?: Pick<Referral, "status" | "checkInStage"> | null,
): StageInfo {
  if (!referral) {
    return { step: 0, label: "Matched", tone: "on", closed: false };
  }
  if ((referral.status || "").toUpperCase() === "WITHDRAWN") {
    return { step: 1, label: "Withdrawn", tone: "off", closed: true };
  }
  const stage = referral.checkInStage || "Referred";
  if (OFF_TRACK_STAGES.includes(stage)) {
    return { step: 3, label: stage, tone: "off", closed: true };
  }
  if (stage === "Hired") {
    return { step: 3, label: "Hired", tone: "won", closed: true };
  }
  if (stage === "Offer") {
    return { step: 3, label: "Offer", tone: "on", closed: false };
  }
  if (INTERVIEW_STAGES.includes(stage)) {
    return { step: 2, label: stage, tone: "on", closed: false };
  }
  return { step: 1, label: "Referred", tone: "on", closed: false };
}

const DAY_MS = 24 * 60 * 60 * 1000;
/** Quiet this long at "Referred" → ask for an update (same as before). */
export const STALE_REFERRED_DAYS = 7;
/** Interviews move slower — give them two weeks before asking. */
export const STALE_INTERVIEWING_DAYS = 14;

/** ISO → epoch ms, reading a zone-less timestamp as UTC (the backend
 * often omits the suffix; parsed bare, JS would treat it as local time and
 * skew both ordering and the "gone quiet" math by the UTC offset). */
export const toMs = (iso?: string | null): number => {
  if (!iso) return 0;
  const t = iso.trim();
  // A bare date ("2026-12-01") already parses as UTC and can't take a "Z".
  const zoned =
    /Z$/i.test(t) || /[+-]\d{2}:?\d{2}$/.test(t) || !t.includes("T");
  const ms = Date.parse(zoned ? t : `${t}Z`);
  return Number.isNaN(ms) ? 0 : ms;
};

/** The last moment anyone touched this referral's status. */
export function lastReferralActivity(
  r: Pick<Referral, "createdAt" | "checkInUpdatedAt" | "lastLocalCheckInAt">,
): number {
  return Math.max(
    toMs(r.createdAt),
    toMs(r.checkInUpdatedAt),
    toMs(r.lastLocalCheckInAt),
  );
}

/**
 * A live referral whose status has gone quiet — either side checking in
 * resets it, because the backend's CHECKIN_UPDATED_AT covers both parties.
 */
export function needsCheckIn(
  r: Pick<
    Referral,
    | "status"
    | "checkInStage"
    | "createdAt"
    | "checkInUpdatedAt"
    | "lastLocalCheckInAt"
  >,
  now: number,
): boolean {
  if ((r.status || "").toUpperCase() !== "REFERRED") return false;
  const info = stageInfo(r);
  if (info.closed) return false;
  const last = lastReferralActivity(r);
  if (!last) return false;
  const days = info.step === 1 ? STALE_REFERRED_DAYS : STALE_INTERVIEWING_DAYS;
  return now - last >= days * DAY_MS;
}

/** The subset of an inbox conversation the rows read. MessagesView's
 * Conversation satisfies it structurally. */
export interface ThreadLike {
  id: string;
  status: string;
  otherParticipant: {
    id: string;
    name: string;
    profileImageUrl: string | null;
  };
  lastMessage?: { content: string; createdAt: string };
  unreadCount: number;
  jobContext: {
    jobId: string;
    jobTitle: string;
    company: string;
    logoUrl?: string;
  };
}

/** A raw conversation row, seen from one side. */
export function threadFromRow(c: ConversationRow, role: ReferralRole): ThreadLike {
  const applicant = role === "applicant";
  const name = applicant
    ? `${c.SPONSOR_FIRST_NAME || ""} ${c.SPONSOR_LAST_NAME || ""}`
    : `${c.APPLICANT_FIRST_NAME || ""} ${c.APPLICANT_LAST_NAME || ""}`;
  return {
    id: c.CONVERSATION_ID,
    status: c.STATUS || "ACTIVE",
    otherParticipant: {
      id: applicant ? c.SPONSOR_USER_ID : c.APPLICANT_USER_ID,
      name: name.trim() || "Unknown",
      profileImageUrl: applicant ? c.SPONSOR_PHOTO_URL : c.APPLICANT_PHOTO_URL,
    },
    lastMessage: c.LAST_BODY
      ? { content: c.LAST_BODY, createdAt: c.LAST_AT || "" }
      : undefined,
    unreadCount: (applicant ? c.APPLICANT_HAS_UNREAD : c.SPONSOR_HAS_UNREAD)
      ? 1
      : 0,
    jobContext: {
      jobId: c.JOB_ID,
      jobTitle: c.TITLE,
      company: c.COMPANY || "",
    },
  };
}

export type RowSource =
  | {
      kind: "thread";
      conversationId: string;
      jobId: string;
      otherUserId: string;
      referral?: Referral;
    }
  | { kind: "match"; match: Match; referral?: Referral }
  | { kind: "referral"; referral: Referral }
  | { kind: "interestedSponsor"; sponsor: InterestedSponsor }
  | { kind: "interestedApplicant"; applicant: InterestedApplicant }
  | { kind: "sponsorRequest"; request: SponsorRequest }
  | { kind: "nowSponsored"; job: WaitlistedJob }
  | { kind: "waitlisted"; job: WaitlistedJob }
  | { kind: "liked"; job: JobOpportunity };

export type RowCta = "View" | "Review" | "Update";

/** What a row IS, in one word — drives the Up next card's copy and its
 * finishing action (upNext.ts). One meaning per kind, so the screen never
 * asks the reader to decode a row. */
export type RowKind =
  | "refer" // someone wants to refer you / wants your referral
  | "request" // an applicant asked you to sponsor a role
  | "message" // unread message
  | "match" // matched, nobody has said anything yet
  | "quiet" // a live referral with no update in a while
  | "door" // a waitlisted role now has a sponsor
  | "stage" // matched or referred and moving — nothing to do
  | "interest" // you showed interest, no answer yet
  | "waitlist" // waitlisted, no sponsor at the company yet
  | "closed";

export interface ReferralRow {
  key: string;
  group: ReferralGroup;
  source: RowSource;
  /** Person for relationship rows, role title for job rows. */
  title: string;
  /** "Role · Company" (person rows) or "Company · Location" (job rows).
   * For display only: titles can contain " · ", so read the fields below
   * instead of splitting this. */
  context: string;
  /** The role this row is about, when known. */
  jobTitle: string;
  /** The company that role is at, when known. */
  jobCompany: string;
  /** The person's real first name; "" for job rows and unnamed people. */
  firstName: string;
  avatar:
    | { kind: "person"; name: string; photoUrl: string | null }
    | { kind: "company"; name: string; logoUrl: string | null };
  /** Their last message, shown in the quote voice. */
  preview?: string;
  /** Why this row is in Your move, in a few words. */
  reason?: string;
  unread: boolean;
  /** Present once a referral exists — drives the stage bar. */
  stage?: StageInfo & { updatedAt: string | null };
  /** Passive status for rows with nothing to do. */
  chip?: { label: string; tone: "active" | "waiting" | "muted" };
  cta?: RowCta;
  /** The referral a CTA of "Update" checks in on. */
  checkInReferralId?: string;
  /** ISO time shown at the row's top right (latest activity). */
  at: string | null;
  /** Dimmed rows: closed relationships. */
  muted: boolean;
  /** Ordering inside Your move — lower first. */
  priority: number;
  sortAt: number;
  kind: RowKind;
  /** The row's one line of status, in plain words ("Sent you a message",
   * "Referred · with the hiring team", "No update in 9 days"). */
  what: string;
  /** The finishing verb on the Up next card, when there's something to do. */
  verb?: string;
  /** Quiet rows: whole days since anyone touched the referral. */
  quietDays?: number;
}

type DraftRow = Omit<ReferralRow, "kind" | "what" | "verb" | "quietDays">;

export interface RowInputs {
  role: ReferralRole;
  conversations: ThreadLike[];
  matches: Match[];
  referrals: Referral[];
  interestedSponsors?: InterestedSponsor[];
  waitlistedJobs?: WaitlistedJob[];
  likedJobs?: JobOpportunity[];
  interestedApplicants?: InterestedApplicant[];
  sponsorRequests?: SponsorRequest[];
  now: number;
}

const pairKey = (jobId: string | undefined, otherId: string | undefined) =>
  `${jobId || ""}|${otherId || ""}`;

const joinContext = (...parts: (string | null | undefined)[]) =>
  parts.filter((p) => !!p && p.trim()).join(" · ");

const firstName = (name: string) => name.trim().split(/\s+/)[0] || name;

/** Stand-ins the queries use when the server has no name for someone. */
const NAME_PLACEHOLDERS = ["Unknown", "Sponsor", "Applicant", "Your referral"];
const realFirstName = (name: string) =>
  NAME_PLACEHOLDERS.includes(name.trim()) ? "" : firstName(name);

/** The other person on a referral, from the caller's side. */
const referralOtherId = (r: Referral, role: ReferralRole) =>
  role === "applicant" ? r.sponsorUserId : r.applicantUserId;
const matchOtherId = (m: Match, role: ReferralRole) =>
  (role === "applicant" ? m.sponsorUserId : m.applicantUserId) || "";

function referralOtherName(r: Referral, role: ReferralRole): string {
  const name =
    role === "applicant"
      ? [r.sponsorFirstName, r.sponsorLastName]
      : [r.applicantFirstName, r.applicantLastName];
  return name.filter(Boolean).join(" ").trim();
}

/** Pick the referral that belongs to a pairing: exact role match first,
 * else the person's only referral when they have just one with you (older
 * rows can carry a different job id than the thread). */
function makeReferralFinder(referrals: Referral[], role: ReferralRole) {
  const byPair = new Map<string, Referral>();
  const byOther = new Map<string, Referral[]>();
  for (const r of referrals) {
    const other = referralOtherId(r, role);
    // Newest first from the API — keep the first (latest) per pair.
    const k = pairKey(r.jobId, other);
    if (!byPair.has(k)) byPair.set(k, r);
    if (other) {
      const list = byOther.get(other) ?? [];
      list.push(r);
      byOther.set(other, list);
    }
  }
  return (jobId: string, otherId: string): Referral | undefined => {
    const exact = byPair.get(pairKey(jobId, otherId));
    if (exact) return exact;
    const theirs = otherId ? byOther.get(otherId) : undefined;
    return theirs && theirs.length === 1 && !theirs[0].jobId
      ? theirs[0]
      : undefined;
  };
}

/** The referral on one conversation's pairing, if there is one — the same
 * join the list uses, for the thread's status strip. */
export function findReferralFor(
  referrals: Referral[],
  role: ReferralRole,
  jobId: string,
  otherUserId: string,
): Referral | undefined {
  return makeReferralFinder(referrals, role)(jobId, otherUserId);
}

function checkInReason(stage: StageInfo, role: ReferralRole): string {
  if (stage.step === 1) {
    return role === "applicant"
      ? "Any news? Update your status"
      : "Any news? Update the status";
  }
  return `Still at ${stage.label}?`;
}

/** Build every row for the Referrals tab, grouped and sorted. */
export function buildReferralRows(input: RowInputs): ReferralRow[] {
  const { role, now } = input;
  const rows: DraftRow[] = [];
  const findReferral = makeReferralFinder(input.referrals, role);
  const usedReferrals = new Set<string>();
  const threadPairs = new Set<string>();
  const threadOthers = new Set<string>();

  // ── Conversations: every match has one, so this is most rows ──────────
  for (const c of input.conversations) {
    const jobId = c.jobContext?.jobId || "";
    const otherId = c.otherParticipant?.id || "";
    threadPairs.add(pairKey(jobId, otherId));
    if (otherId) threadOthers.add(otherId);
    const referral = findReferral(jobId, otherId);
    if (referral) usedReferrals.add(referral.referralId);

    const name = c.otherParticipant?.name || "Unknown";
    const lastAt = c.lastMessage?.createdAt || null;
    const unread = (c.unreadCount ?? 0) > 0;
    const unmatched = c.status === "CLOSED";
    const stage = stageInfo(referral);
    const stageUpdatedAt = referral
      ? referral.checkInUpdatedAt || referral.createdAt || null
      : null;
    const quiet = !!referral && needsCheckIn(referral, now);
    const noMessagesYet = !c.lastMessage?.content;

    let group: ReferralGroup = "progress";
    let reason: string | undefined;
    let cta: RowCta | undefined;
    let priority = 9;
    let chip: ReferralRow["chip"];

    if (unmatched) {
      group = "closed";
      chip = { label: "Unmatched", tone: "muted" };
    } else if (unread) {
      // Before "closed": the chat stays open after a referral ends, so a
      // new message there still needs to be seen.
      group = "action";
      priority = 0;
    } else if (referral && stage.closed) {
      group = "closed";
      chip = {
        label: stage.label,
        tone: stage.tone === "won" ? "active" : "muted",
      };
    } else if (noMessagesYet) {
      group = "action";
      priority = 1;
      reason = "New match. Say hello";
    } else if (quiet) {
      group = "action";
      priority = 2;
      reason = checkInReason(stage, role);
      cta = "Update";
    }
    // An unread thread whose status has also gone quiet still offers the
    // check-in — the message shows as the preview, the button as the ask.
    if (group === "action" && priority === 0 && quiet) cta = "Update";

    rows.push({
      key: `thread:${c.id}`,
      group,
      source: {
        kind: "thread",
        conversationId: c.id,
        jobId,
        otherUserId: otherId,
        referral,
      },
      title: name,
      context: joinContext(c.jobContext?.jobTitle, c.jobContext?.company),
      jobTitle: c.jobContext?.jobTitle?.trim() || "",
      jobCompany: c.jobContext?.company?.trim() || "",
      firstName: realFirstName(name),
      avatar: {
        kind: "person",
        name,
        photoUrl: c.otherParticipant?.profileImageUrl ?? null,
      },
      preview: c.lastMessage?.content || undefined,
      reason,
      unread: unread && !unmatched,
      stage: referral ? { ...stage, updatedAt: stageUpdatedAt } : undefined,
      chip,
      cta,
      checkInReferralId: cta === "Update" ? referral?.referralId : undefined,
      at: lastAt,
      muted: group === "closed",
      priority,
      sortAt: Math.max(
        toMs(lastAt),
        referral ? lastReferralActivity(referral) : 0,
      ),
    });
  }

  // ── Matches with no conversation loaded (older than the loaded page) ──
  for (const m of input.matches) {
    const otherId = matchOtherId(m, role);
    if (threadPairs.has(pairKey(m.jobId, otherId))) continue;
    // Same person, thread on another page of the inbox: don't double up.
    if (!m.jobId && otherId && threadOthers.has(otherId)) continue;
    const referral = findReferral(m.jobId || "", otherId);
    if (referral) usedReferrals.add(referral.referralId);
    const stage = stageInfo(referral);
    const closed = !!referral && stage.closed;
    const quiet = !!referral && needsCheckIn(referral, now);
    rows.push({
      key: `match:${m.id}`,
      group: closed ? "closed" : quiet ? "action" : "progress",
      source: { kind: "match", match: m, referral },
      title: m.name,
      context: joinContext(m.appliedRole || m.role, m.company),
      jobTitle: m.appliedRole?.trim() || "",
      jobCompany: m.company?.trim() || "",
      firstName: realFirstName(m.name),
      avatar: { kind: "person", name: m.name, photoUrl: m.image || null },
      reason: quiet ? checkInReason(stage, role) : undefined,
      unread: false,
      stage: referral
        ? {
            ...stage,
            updatedAt: referral.checkInUpdatedAt || referral.createdAt || null,
          }
        : undefined,
      chip: closed
        ? { label: stage.label, tone: stage.tone === "won" ? "active" : "muted" }
        : undefined,
      cta: quiet ? "Update" : undefined,
      checkInReferralId: quiet ? referral?.referralId : undefined,
      at: m.date || null,
      muted: closed,
      priority: quiet ? 2 : 9,
      sortAt: Math.max(
        toMs(m.date),
        referral ? lastReferralActivity(referral) : 0,
      ),
    });
  }

  // ── Referrals that didn't pair with a conversation or match ───────────
  for (const r of input.referrals) {
    if (usedReferrals.has(r.referralId)) continue;
    const stage = stageInfo(r);
    const name = referralOtherName(r, role) || "Your referral";
    const quiet = needsCheckIn(r, now);
    const group: ReferralGroup = stage.closed
      ? "closed"
      : quiet
        ? "action"
        : "progress";
    rows.push({
      key: `referral:${r.referralId}`,
      group,
      source: { kind: "referral", referral: r },
      title: name,
      context: joinContext(r.jobTitle, r.jobCompany),
      jobTitle: r.jobTitle?.trim() || "",
      jobCompany: r.jobCompany?.trim() || "",
      firstName: realFirstName(name),
      avatar: {
        kind: "person",
        name,
        photoUrl:
          (role === "applicant" ? r.sponsorPhotoUrl : r.applicantPhotoUrl) ||
          null,
      },
      reason: quiet ? checkInReason(stage, role) : undefined,
      unread: false,
      stage: { ...stage, updatedAt: r.checkInUpdatedAt || r.createdAt || null },
      chip: stage.closed
        ? { label: stage.label, tone: stage.tone === "won" ? "active" : "muted" }
        : undefined,
      cta: quiet ? "Update" : undefined,
      checkInReferralId: quiet ? r.referralId : undefined,
      at: r.checkInUpdatedAt || r.createdAt || null,
      muted: stage.closed,
      priority: 2,
      sortAt: lastReferralActivity(r),
    });
  }

  // ── Interest waiting on an answer ─────────────────────────────────────
  if (role === "applicant") {
    for (const s of input.interestedSponsors ?? []) {
      rows.push({
        key: `interest:${s.likeId}`,
        group: "action",
        source: { kind: "interestedSponsor", sponsor: s },
        title: s.name,
        context: joinContext(
          s.jobTitle || s.role,
          s.jobCompany || s.company,
        ),
        jobTitle: s.jobTitle?.trim() || "",
        jobCompany: (s.jobCompany || s.company)?.trim() || "",
        firstName: realFirstName(s.name),
        avatar: { kind: "person", name: s.name, photoUrl: s.image || null },
        reason: s.jobTitle ? "Wants to refer you" : "Wants to connect with you",
        unread: false,
        cta: "View",
        at: s.likedAt || null,
        muted: false,
        priority: 0,
        sortAt: toMs(s.likedAt),
      });
    }
    // A sponsor on that very posting may already have a row here (they
    // approached first, or there's a conversation): that row is the answer.
    const answered = new Set(
      [
        ...input.conversations.map((c) => c.jobContext?.jobId),
        ...(input.interestedSponsors ?? []).map((s) => s.jobId),
      ].filter((id): id is string => !!id),
    );
    for (const job of settleWaitlist(input.waitlistedJobs ?? [], answered)) {
      const sponsored = job.is_now_sponsored;
      rows.push({
        key: `waitlist:${job.waitlist_id}`,
        group: sponsored ? "action" : "waiting",
        source: sponsored
          ? { kind: "nowSponsored", job }
          : { kind: "waitlisted", job },
        title: job.title,
        context: joinContext(
          job.organization,
          job.location || (job.is_remote ? "Remote" : ""),
        ),
        jobTitle: job.title,
        jobCompany: job.organization?.trim() || "",
        firstName: "",
        avatar: {
          kind: "company",
          name: job.organization || job.title,
          logoUrl: job.organization_logo ?? null,
        },
        reason: sponsored ? "Someone here can refer you now" : undefined,
        unread: false,
        chip: sponsored ? undefined : { label: "Waitlisted", tone: "waiting" },
        cta: sponsored ? "View" : undefined,
        at: job.waitlisted_at || null,
        muted: false,
        priority: 0,
        sortAt: toMs(job.waitlisted_at),
      });
    }
    for (const job of input.likedJobs ?? []) {
      // A liked role that matched is already a conversation row.
      if (job.status === "MATCHED") continue;
      rows.push({
        key: `liked:${job.id}`,
        group: "waiting",
        source: { kind: "liked", job },
        title: job.title,
        context: joinContext(job.company, job.location),
        jobTitle: job.title,
        jobCompany: job.company,
        firstName: "",
        avatar: {
          kind: "company",
          name: job.company,
          logoUrl: job.companyLogoUrl ?? null,
        },
        unread: false,
        chip: { label: "Interest sent", tone: "waiting" },
        at: job.likedAt || null,
        muted: false,
        priority: 9,
        sortAt: toMs(job.likedAt),
      });
    }
  } else {
    for (const req of input.sponsorRequests ?? []) {
      rows.push({
        key: `request:${req.requestId}`,
        group: "action",
        source: { kind: "sponsorRequest", request: req },
        title: req.applicantName,
        context: joinContext(req.jobTitle, req.jobCompany),
        jobTitle: req.jobTitle?.trim() || "",
        jobCompany: req.jobCompany?.trim() || "",
        firstName: realFirstName(req.applicantName),
        avatar: {
          kind: "person",
          name: req.applicantName,
          photoUrl: req.applicantPhoto,
        },
        reason: "Asked you to sponsor this role",
        unread: false,
        cta: "Review",
        at: req.createdAt || null,
        muted: false,
        priority: 0,
        sortAt: toMs(req.createdAt),
      });
    }
    for (const a of input.interestedApplicants ?? []) {
      rows.push({
        key: `applicant:${a.applicantUserId}:${a.jobId}`,
        group: "action",
        source: { kind: "interestedApplicant", applicant: a },
        title: a.name,
        context: joinContext(a.roleType, a.location),
        jobTitle: a.jobTitle?.trim() || "",
        jobCompany: a.jobCompany?.trim() || "",
        firstName: realFirstName(a.name),
        avatar: { kind: "person", name: a.name, photoUrl: a.image || null },
        reason: a.jobTitle
          ? `Wants a referral for ${a.jobTitle}`
          : "Interested in one of your roles",
        unread: false,
        cta: "View",
        at: a.likedAt || null,
        muted: false,
        priority: 0,
        sortAt: toMs(a.likedAt),
      });
    }
  }

  return sortRows(rows.map((r) => describeRow(r, role, now)));
}

/** The plain-words status for a referral's stage, from one side. */
export function stageWhat(stage: StageInfo, role: ReferralRole): string {
  if (stage.step === 0) {
    return role === "sponsor" ? "Matched · not referred yet" : "Matched · talking";
  }
  if (stage.step === 1 && stage.label === "Referred") {
    return role === "sponsor"
      ? "Referred · with the company"
      : "Referred · with the hiring team";
  }
  if (stage.step === 2) return `Interviewing · ${stage.label}`;
  return stage.label;
}

/** Whole days since anyone touched a referral's status (at least 1). */
export function daysQuiet(
  r: Pick<Referral, "createdAt" | "checkInUpdatedAt" | "lastLocalCheckInAt">,
  now: number,
): number {
  const last = lastReferralActivity(r);
  if (!last) return 1;
  return Math.max(1, Math.floor((now - last) / DAY_MS));
}

const referralOf = (row: DraftRow): Referral | undefined =>
  row.source.kind === "referral"
    ? row.source.referral
    : row.source.kind === "thread" || row.source.kind === "match"
      ? row.source.referral
      : undefined;

/** Give a built row its kind, its status line, and its verb. */
function describeRow(
  row: DraftRow,
  role: ReferralRole,
  now: number,
): ReferralRow {
  const src = row.source;
  if (row.group === "closed") {
    return { ...row, kind: "closed", what: row.chip?.label ?? "Closed" };
  }
  switch (src.kind) {
    case "interestedSponsor":
      return {
        ...row,
        kind: "refer",
        what: src.sponsor.jobTitle ? "Wants to refer you" : "Wants to connect with you",
        verb: "Connect",
      };
    case "interestedApplicant":
      return {
        ...row,
        kind: "refer",
        what: row.reason ?? "Wants a referral",
        verb: "Connect",
      };
    case "sponsorRequest":
      return {
        ...row,
        kind: "request",
        what: "Asked you to sponsor a role",
        verb: "Review",
      };
    case "nowSponsored":
      return {
        ...row,
        kind: "door",
        what: "Someone here can refer you now",
        verb: "Connect",
      };
    case "waitlisted":
      return { ...row, kind: "waitlist", what: "Waitlisted · no sponsor yet" };
    case "liked":
      return { ...row, kind: "interest", what: "Interest sent" };
    default:
      break;
  }
  const referral = referralOf(row);
  if (src.kind === "thread" && row.unread) {
    return { ...row, kind: "message", what: "Sent you a message", verb: "Reply" };
  }
  if (src.kind === "thread" && row.group === "action" && !row.preview) {
    return { ...row, kind: "match", what: "You matched. Say hello", verb: "Say hi" };
  }
  if (row.cta === "Update" && referral) {
    const quietDays = daysQuiet(referral, now);
    return {
      ...row,
      kind: "quiet",
      what: `No update in ${quietDays} day${quietDays === 1 ? "" : "s"}`,
      verb: "Update",
      quietDays,
    };
  }
  return {
    ...row,
    kind: "stage",
    what: stageWhat(row.stage ?? stageInfo(referral), role),
  };
}

const GROUP_ORDER: ReferralGroup[] = ["action", "progress", "waiting", "closed"];

function sortRows<T extends DraftRow>(rows: T[]): T[] {
  return [...rows].sort((a, b) => {
    const g = GROUP_ORDER.indexOf(a.group) - GROUP_ORDER.indexOf(b.group);
    if (g) return g;
    if (a.group === "action" && a.priority !== b.priority) {
      return a.priority - b.priority;
    }
    return b.sortAt - a.sortAt;
  });
}

/** Rows split by group, in display order. */
export function groupRows(rows: ReferralRow[]) {
  return {
    action: rows.filter((r) => r.group === "action"),
    progress: rows.filter((r) => r.group === "progress"),
    waiting: rows.filter((r) => r.group === "waiting"),
    closed: rows.filter((r) => r.group === "closed"),
  };
}

/** The keys of the rows actually on screen — collapsed rows stay "new" so
 * they still cascade in when their section is opened (ReferralsSections). */
export function visibleRowKeys(
  groups: ReturnType<typeof groupRows>,
  waitingShown: ReferralRow[],
  closedOpen: boolean,
): string[] {
  return [
    ...groups.action,
    ...groups.progress,
    ...waitingShown,
    ...(closedOpen ? groups.closed : []),
  ].map((r) => r.key);
}

/** Who's on the other side, by first name — for row and strip copy. */
export const otherFirstName = firstName;
