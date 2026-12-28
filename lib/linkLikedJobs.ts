// linkLikedJobs — roles the applicant asked for through a sponsor's link
// (components/openLink) during this session.
//
// A link request IS a like on that job, but it happens outside the Home
// deck, whose "already liked" state lives in HomeView (likedIds /
// appliedJobIds, seeded from getLikedJobs only when it mounts). HomeView
// merges these ids into that same state, so a role asked for through a
// link shows as already liked in the deck and a swipe on it neither calls
// the like API again nor spends a daily like. Wiped with the rest of the
// per-user state (sessionTeardown).

import { create } from "zustand";

interface LinkLikedJobsState {
  ids: ReadonlySet<string>;
  add: (jobId: string) => void;
}

export const useLinkLikedJobs = create<LinkLikedJobsState>((set) => ({
  ids: new Set<string>(),
  add: (jobId) =>
    set((s) => (s.ids.has(jobId) ? s : { ids: new Set([...s.ids, jobId]) })),
}));

export function clearLinkLikedJobs(): void {
  useLinkLikedJobs.setState({ ids: new Set<string>() });
}
