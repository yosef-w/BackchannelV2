import type { WaitlistedJob } from "./matchesQueries";

/**
 * The waitlist rows still worth showing, one per role:
 *  - the server sends a row per sponsor when two pick up the same role
 *  - it keeps the row after they've answered (liked, matched, or been
 *    approached for that posting), which pinned a finished ask in Your move
 *  - an expired listing comes back with no title or company
 */
export function settleWaitlist<
  T extends Pick<WaitlistedJob, "waitlist_id" | "title" | "sponsored_job_id">,
>(jobs: T[], answeredJobIds: ReadonlySet<string>): T[] {
  const answered = new Set(
    jobs
      .filter((j) => j.sponsored_job_id && answeredJobIds.has(j.sponsored_job_id))
      .map((j) => j.waitlist_id),
  );
  const seen = new Set<string>();
  return jobs.filter((j) => {
    if (!j.title?.trim() || answered.has(j.waitlist_id)) return false;
    if (seen.has(j.waitlist_id)) return false;
    seen.add(j.waitlist_id);
    return true;
  });
}
