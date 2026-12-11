// upNext — what the Referrals tab's Up next card says and does, kept pure so
// every row kind's copy is tested in one place.
//
// The card is the tab's answer to "what am I supposed to do here?": one
// person, one sentence on why they're in front of you, and the action that
// FINISHES the job, not one that opens another screen to start it. Copy
// follows the pillars: applicants should feel getting referred is
// effortless; sponsors should see why someone is worth vouching for (do the
// math for them) and be able to refer or update in a tap.

import type { ReferralRole, ReferralRow } from "./referralRows";
import { otherFirstName, stageInfo } from "./referralRows";

export type UpNextAction =
  | "connect" // like back: interestedSponsor / interestedApplicant
  | "review" // open the sponsor-request sheet
  | "reply" // open the thread
  | "sayHi" // open the thread with the opener in the composer
  | "refer" // open the thread with the referral flow up (sponsor)
  | "ask" // a waitlisted role got a sponsor: go to today's roles
  | "profile" // open the row the usual way (profile/sheet)
  | "moreOptions"; // the full check-in sheet

export interface CheckInChip {
  label: string;
  /** Backend stage to submit for this row's role. */
  stage: string;
}

export interface UpNextContent {
  /** Small line above the name, e.g. "Wants to refer you". */
  eyebrow: string;
  /** The serif line. */
  headline: string;
  /** One sentence: why this is in front of you / what happens next. */
  explain: string;
  /** Their last message, quoted. */
  quote?: string;
  /** Sponsor: why this applicant fits the role, already worked out. */
  fit?: string[];
  primary?: { label: string; action: UpNextAction };
  secondary?: { label: string; action: UpNextAction };
  /** Quiet referrals: one-tap status answers. */
  chips?: CheckInChip[];
}

export interface UpNextExtras {
  /** The skills listed on the sponsor's role the applicant liked. */
  roleSkills?: string[];
}

const INTERVIEW_NEXT: Record<string, string> = {
  Referred: "Recruiter Screen",
  "Recruiter Screen": "HM Interview",
  "HM Interview": "Final Round",
};

const terminalFor = (role: ReferralRole) =>
  role === "applicant" ? "Didn't move forward" : "No Longer Active";

/**
 * The one-tap answers for a referral that's gone quiet. "Still waiting"
 * re-sends the current stage, which is exactly what the full sheet's bulk
 * "mark as still waiting" does, and it resets the quiet clock for both sides.
 */
export function quickCheckInChips(
  currentStage: string | null | undefined,
  role: ReferralRole,
): CheckInChip[] {
  const current = currentStage || "Referred";
  const still =
    role === "applicant"
      ? { label: "Still waiting", stage: current }
      : { label: "No change", stage: current };
  const ended = { label: "It ended", stage: terminalFor(role) };
  if (current === "Offer") {
    return [
      { label: "Still deciding", stage: "Offer" },
      { label: "Hired", stage: "Hired" },
      ended,
    ];
  }
  const next = INTERVIEW_NEXT[current];
  const chips: CheckInChip[] = [still];
  if (next) {
    chips.push({
      label: current === "Referred" ? "Interviewing" : "Next round",
      stage: next,
    });
  }
  chips.push({ label: "Got an offer", stage: "Offer" }, ended);
  return chips;
}

const norm = (s: string) => s.trim().toLowerCase();

/**
 * Why an applicant fits a sponsor's role, in at most three short lines.
 * Overlap with the role's own skill list comes first: that's the math a
 * sponsor would otherwise do in their head before vouching for someone.
 */
export function fitLines(
  applicant: { skills?: string[] | null; roleType?: string | null; location?: string | null },
  roleSkills: string[] = [],
): string[] {
  const lines: string[] = [];
  const skills = (applicant.skills ?? []).filter((s) => !!s && s.trim());
  const wanted = new Set(roleSkills.map(norm));
  const overlap = skills.filter((s) => wanted.has(norm(s)));
  if (overlap.length) {
    const shown = overlap.slice(0, 3).join(", ");
    lines.push(
      overlap.length === 1
        ? `Has ${shown}, which your role lists`
        : `Has ${overlap.length} skills your role lists: ${shown}`,
    );
  } else if (skills.length) {
    lines.push(`Skills: ${skills.slice(0, 3).join(", ")}`);
  }
  if (applicant.roleType && applicant.roleType.trim()) {
    lines.push(`Looking for ${applicant.roleType.trim()} roles`);
  }
  if (applicant.location && applicant.location.trim()) {
    lines.push(`Based in ${applicant.location.trim()}`);
  }
  return lines.slice(0, 3);
}

/** The role half of a row's "Role · Company" context. */
const roleOf = (row: ReferralRow) => row.context.split(" · ")[0] || "this role";
const companyOf = (row: ReferralRow) => row.context.split(" · ")[1] || "";

/** Build the Up next card for a row in "Your move". */
export function upNextContent(
  row: ReferralRow,
  role: ReferralRole,
  extras: UpNextExtras = {},
): UpNextContent {
  const first = row.avatar.kind === "person" ? otherFirstName(row.title) : row.title;
  const src = row.source;
  switch (row.kind) {
    case "refer": {
      if (src.kind === "interestedApplicant") {
        const a = src.applicant;
        return {
          eyebrow: "Wants your referral",
          headline: `${first} wants a referral for ${a.jobTitle || "your role"}`,
          explain:
            "Connect to start a conversation. You only refer once you've talked and you're sure.",
          fit: fitLines(a, extras.roleSkills),
          primary: { label: "Connect", action: "connect" },
          secondary: { label: "See profile", action: "profile" },
        };
      }
      const company =
        src.kind === "interestedSponsor"
          ? src.sponsor.jobCompany || src.sponsor.company
          : companyOf(row);
      return {
        eyebrow: row.what,
        headline: `${first} wants to refer you`,
        explain: company
          ? `${first} works at ${company}. Connect and you can talk it through, nothing more to fill out.`
          : "Connect and you can talk it through, nothing more to fill out.",
        primary: { label: "Connect", action: "connect" },
        secondary: { label: "See profile", action: "profile" },
      };
    }
    case "request":
      return {
        eyebrow: row.what,
        headline: `${first} asked you to sponsor ${roleOf(row)}`,
        explain:
          "They found an opening at your company and want you in their corner. Review it to say yes or pass.",
        primary: { label: "Review", action: "review" },
      };
    case "message": {
      const offerRefer =
        role === "sponsor" && (!row.stage || row.stage.step === 0);
      return {
        eyebrow: row.what,
        headline: `${first} is waiting on your reply`,
        explain: `About ${roleOf(row)}.`,
        quote: row.preview,
        primary: { label: "Reply", action: "reply" },
        secondary: offerRefer
          ? { label: `Refer ${first}`, action: "refer" }
          : row.cta === "Update"
            ? { label: "Update status", action: "moreOptions" }
            : undefined,
      };
    }
    case "match":
      return {
        eyebrow: row.what,
        headline: `Say hello to ${first}`,
        explain: `You matched on ${roleOf(row)}. We'll start you off with a question; edit it before sending.`,
        primary: { label: "Say hi", action: "sayHi" },
        secondary: { label: "See profile", action: "profile" },
      };
    case "quiet": {
      const ref =
        src.kind === "referral"
          ? src.referral
          : src.kind === "thread" || src.kind === "match"
            ? src.referral
            : undefined;
      const current = ref?.checkInStage || "Referred";
      const stage = row.stage ?? stageInfo(ref);
      return {
        eyebrow: row.what,
        headline:
          role === "applicant"
            ? `Any news on ${roleOf(row)}?`
            : `Any news on ${first}?`,
        explain: `Last update: ${stage.label}. One tap keeps ${first} in the loop.`,
        chips: quickCheckInChips(current, role),
        secondary: { label: "More options", action: "moreOptions" },
      };
    }
    case "door":
      return {
        eyebrow: row.what,
        headline: `Someone at ${companyOf(row) || row.title} can refer you`,
        explain: `You waitlisted ${row.title} and a sponsor just picked it up. It's in today's roles; connect there.`,
        primary: { label: "Find it", action: "ask" },
        secondary: { label: "Details", action: "profile" },
      };
    default:
      return {
        eyebrow: row.what,
        headline: row.title,
        explain: row.context,
        primary: { label: "Open", action: "profile" },
      };
  }
}

/**
 * The queue's order: "Your move" as the rows already sort it, with anything
 * snoozed ("Not now") moved to the back in the order it was snoozed, and a
 * row the person tapped pulled to the front.
 */
export function orderQueue(
  action: ReferralRow[],
  snoozed: readonly string[],
  pinnedKey?: string | null,
): ReferralRow[] {
  const snoozedSet = new Set(snoozed);
  const fresh = action.filter((r) => !snoozedSet.has(r.key));
  const later = snoozed
    .map((k) => action.find((r) => r.key === k))
    .filter((r): r is ReferralRow => !!r);
  const queue = [...fresh, ...later];
  const pinned = pinnedKey ? queue.findIndex((r) => r.key === pinnedKey) : -1;
  if (pinned > 0) queue.unshift(...queue.splice(pinned, 1));
  return queue;
}

export interface MomentumStat {
  label: string;
  value: number;
}

/** The three numbers at the top of the tab, from one side. */
export function momentum(rows: ReferralRow[], role: ReferralRole): MomentumStat[] {
  const yourMove = rows.filter((r) => r.group === "action").length;
  if (role === "applicant") {
    const live = rows.filter((r) => r.group !== "closed" && r.group !== "waiting");
    return [
      { label: "Your move", value: yourMove },
      { label: "In motion", value: rows.filter((r) => r.group === "progress").length },
      {
        label: "Interviewing",
        value: live.filter((r) => r.stage && r.stage.step >= 2).length,
      },
    ];
  }
  return [
    { label: "Your move", value: yourMove },
    {
      label: "Referred",
      value: rows.filter((r) => r.stage && r.stage.step >= 1 && r.stage.label !== "Withdrawn")
        .length,
    },
    { label: "Hired", value: rows.filter((r) => r.stage?.label === "Hired").length },
  ];
}
