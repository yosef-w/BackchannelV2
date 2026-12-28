// publishRole — create-from-url, for the times the answer never arrives.
//
// The server can finish creating a role after the phone has given up on the
// reply (a dropped connection, a gateway timeout), and it doesn't refuse a
// second one from the same link. So a lost answer is checked against the
// sponsor's roles before anyone is told it failed and taps Publish again.

import { createJobFromUrl, getMyJobs } from "@/lib/api";
import { ApiError } from "@/lib/apiError";
import { toMs } from "@/utils/serverTime";

type Payload = Parameters<typeof createJobFromUrl>[0];
type Created = Awaited<ReturnType<typeof createJobFromUrl>>;

export type PublishResult =
  | { status: "published"; jobId: string; source?: Created["source"] }
  /** This link is already being published (the flow was closed and reopened). */
  | { status: "busy" }
  /** Sent, but nobody can say whether it landed. */
  | { status: "unconfirmed" };

/** Long enough for the server to commit what it was finishing. */
const RECHECK_DELAY_MS = 1500;

const inFlight = new Set<string>();
/** How to tell a role this try made from one they already had: its id wasn't
 * among theirs or, when their roles never loaded, it's newer than the try. */
interface Before {
  ids: ReadonlySet<string> | null;
  startedAt: number;
}
/** Leeway for a phone clock that runs a little ahead. */
const CLOCK_SLACK_MS = 60_000;
/** Links whose outcome is unknown → how things stood before the try. */
const unconfirmed = new Map<string, Before>();

/** No answer, or an answer from something in front of the server. */
const mayHaveLanded = (err: unknown) =>
  err instanceof ApiError
    ? err.status >= 500
    : err instanceof Error && err.name === "NetworkError";

async function findNewRole(url: string, before: Before): Promise<string | null> {
  const { jobs } = await getMyJobs();
  const isNew = (j: (typeof jobs)[number]) =>
    before.ids
      ? !before.ids.has(String(j.JOB_ID))
      : toMs(j.CREATED_AT) > before.startedAt - CLOCK_SLACK_MS;
  const row = jobs.find(
    (j) => j.IS_ACTIVE !== false && (j.URL || "").trim() === url && isNew(j),
  );
  return row ? String(row.JOB_ID) : null;
}

/**
 * Publish, or find out that an earlier try already did. `knownIds` are the
 * sponsor's roles as of now, or null when they haven't loaded. Throws only when the role certainly wasn't
 * created.
 */
export async function publishRole(
  payload: Payload,
  knownIds: ReadonlySet<string> | null,
): Promise<PublishResult> {
  const url = payload.url.trim();
  if (inFlight.has(url)) return { status: "busy" };
  inFlight.add(url);
  try {
    const before = unconfirmed.get(url) ?? { ids: knownIds, startedAt: Date.now() };
    if (unconfirmed.has(url)) {
      let landed: string | null;
      try {
        landed = await findNewRole(url, before);
      } catch {
        return { status: "unconfirmed" };
      }
      unconfirmed.delete(url);
      if (landed) return { status: "published", jobId: landed };
    }
    try {
      const res = await createJobFromUrl(payload);
      return { status: "published", jobId: res.job_id, source: res.source };
    } catch (err) {
      if (!mayHaveLanded(err)) throw err;
      await new Promise((r) => setTimeout(r, RECHECK_DELAY_MS));
      let landed: string | null = null;
      let looked = false;
      try {
        landed = await findNewRole(url, before);
        looked = true;
      } catch {
        // Still no connection: unknown either way.
      }
      if (landed) return { status: "published", jobId: landed };
      // The app server's own 500 is final; a gateway or a dropped line isn't.
      if (looked && err instanceof ApiError && err.status === 500) throw err;
      unconfirmed.set(url, before);
      return { status: "unconfirmed" };
    }
  } finally {
    inFlight.delete(url);
  }
}
