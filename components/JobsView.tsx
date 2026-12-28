// JobsView — My Roles, the sponsor's tab (2026-12 redesign; see
// docs/MY_ROLES_TAB.md).
//
// One page, yours first: the roles with your name on them (each card one
// sentence and at most one button, the ones that need you on top), then
// what's open at your company with a Sponsor button. A brand-new sponsor
// gets a first step where their list would be. Every action is one sheet:
// sponsor, review who asked, the role's menu, stop (with Undo).

import { HeaderPill, PageHeader } from "@/components/ui/PageHeader";
import {
  trackBrowseJobsViewed,
  trackJobCreatedFromUrl,
  trackJobCreateFromUrlFailed,
  trackJobCreateFromUrlStarted,
  trackJobSponsored,
  trackJobSponsorStarted,
  trackJobUnsponsored,
} from "@/lib/analytics/mixpanel";
import {
  type AtsOrganization,
  browseJobs,
  createJobFromUrl,
  getJobApplicantsLikes,
  getMyJobs,
  likeProfile,
  searchAtsOrganizations,
  sponsorJob,
  unsponsorJob,
  updateJob,
  updateSponsorProfile,
} from "@/lib/api";
import { useQueryClient } from "@tanstack/react-query";
import { useJobsStore } from "@/stores/useJobsStore";
import { Colors, Fonts, Spacing } from "@/constants/theme";
import { useToastStore } from "@/stores/useToastStore";
import { useUserProfileStore } from "@/stores/useUserProfileStore";
import type { BrowseJobResponse, Job } from "@/types/jobs";
import { CheckCircle, Plus, Zap } from "@/components/ui/icons";
import { useShell } from "@/components/shell/ShellContext";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { Modal, ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import Animated, { FadeIn, FadeInDown } from "react-native-reanimated";
import { JobsEmptyState } from "./jobs/JobsEmptyState";
import { RoleCardSkeleton } from "./jobs/RoleCardSkeleton";
import { ScreenContainer } from "./ui/ScreenContainer";
import {
  type Applicant,
  parseSkillsField,
  transformBrowseResponse,
  transformMyJobRow,
} from "./jobs/jobTransforms";
import {
  CreateJobFlowScreen,
  type CreateJobPublishPayload,
} from "./jobs/create/CreateJobFlowScreen";
import { JobDetailsModal } from "./jobs/JobDetailsModal";
import { ProfileDetailSheet } from "./ui/ProfileDetailSheet";
import { EditRoleScreen, type RoleEdits } from "./jobs/mine/EditRoleScreen";
import { FirstRoleCard, OpenRolesSection } from "./jobs/mine/OpenRoles";
import { ReviewInterestSheet } from "./jobs/mine/ReviewInterestSheet";
import { RoleMenuSheet, type RoleMenuMode } from "./jobs/mine/RoleMenuSheet";
import { SponsorRoleSheet, type SponsorChoice } from "./jobs/mine/SponsorRoleSheet";
import { YourRoleCard, type WaitingPerson } from "./jobs/mine/YourRoleCard";
import { orderRoles, rolesSubline } from "./jobs/mine/yourRoles";
import { pendingStops } from "./jobs/pendingStops";
import { listedAtCompany } from "./jobs/create/listingCompany";

/** How long a stop waits for Undo before it's sent. A touch longer than the
 * toast so the button is never live after the call has gone. */
const STOP_COMMIT_MS = 6000;

// Survive the tab unmounting on blur: who's waiting on each role (for the
// faces), keyed by role + pending count so new interest refetches; and
// stops still inside their Undo window.
const waitingCache = new Map<string, WaitingPerson[]>();

/** Wait for a pause in typing before asking the server. */
const SEARCH_DEBOUNCE_MS = 350;

/** The most one browse call returns (the server's own cap). */
const OPEN_ROLES_LIMIT = 200;
// What the open roles in the store were loaded for. Also module level, so a
// changed company or an old list is noticed on the next visit.
let openRolesFor: { company: string; hasMore: boolean; at: number } | null = null;
// Only the newest load may write the list.
let openRolesSeq = 0;

/** The logo link worth showing in the "Replace logo" field: ours, not the
 * stock photo that stands in when there is none. */
const ownLogoUrl = (job: Job) =>
  job.image && !job.image.includes("images.unsplash.com") ? job.image : "";

function toApplicant(
  a: Awaited<ReturnType<typeof getJobApplicantsLikes>>["applicants"][number],
  jobTitle: string,
): Applicant {
  const fullName = [a.FIRST_NAME, a.LAST_NAME].filter(Boolean).join(" ").trim();
  const positions = parseSkillsField(a.POSITIONS);
  return {
    id: a.APPLICANT_USER_ID,
    name: fullName || "Applicant",
    role: positions[0] || a.INDUSTRY || "Applicant",
    // The list call has no current employer; location reads better than a
    // dangling separator.
    company: a.LOCATION || "",
    image: a.PHOTO_URL || "",
    matchScore: 0,
    experience: "",
    skills: parseSkillsField(a.SKILLS),
    appliedRole: jobTitle,
    status: a.STATUS,
  };
}

export function JobsView() {
  const queryClient = useQueryClient();
  const jobs = useJobsStore((state) => state.jobs);
  const isLoading = useJobsStore((state) => state.isLoading);
  const error = useJobsStore((state) => state.error);
  const setJobs = useJobsStore((state) => state.setJobs);
  const setLoading = useJobsStore((state) => state.setLoading);
  const setError = useJobsStore((state) => state.setError);
  const addSponsoredJob = useJobsStore((state) => state.addSponsoredJob);
  const setActiveSponsoredJobId = useJobsStore((state) => state.setActiveSponsoredJobId);
  const sponsoredJobs = useJobsStore((state) => state.sponsoredJobs);
  const myJobs = useJobsStore((state) => state.myJobs);
  const isMyJobsLoading = useJobsStore((state) => state.isMyJobsLoading);
  const setMyJobs = useJobsStore((state) => state.setMyJobs);
  const setMyJobsLoading = useJobsStore((state) => state.setMyJobsLoading);
  const removeMyJob = useJobsStore((state) => state.removeMyJob);
  const showToast = useToastStore((state) => state.showToast);
  const shell = useShell();

  const sponsorCompany = useUserProfileStore((state) => state.data.professional.company);
  const updateProfessional = useUserProfileStore((state) => state.updateProfessional);
  const company = (sponsorCompany || "").trim();

  // Frozen per visit so "posted 3 days ago" doesn't drift mid-scroll.
  const [now] = useState(() => Date.now());
  const [myJobsLoaded, setMyJobsLoaded] = useState(myJobs.length > 0);
  // Failed isn't empty: a sponsor with roles must not land on "Start here".
  const [myJobsFailed, setMyJobsFailed] = useState(false);

  // ── Open roles: load, search, did-you-mean ─────────────────────────────
  const [companySuggestions, setCompanySuggestions] = useState<AtsOrganization[]>([]);
  const [applyingCompany, setApplyingCompany] = useState<string | null>(null);
  const suggestionsForCompany = useRef<string | null>(null);
  const [displayLimit, setDisplayLimit] = useState(12);
  const [searchQuery, setSearchQuery] = useState("");

  const requestedCompany = useRef<string | null>(null);

  const loadOpenRoles = async (silent: boolean, forCompany = company) => {
    const seq = ++openRolesSeq;
    requestedCompany.current = forCompany;
    // Error first: clearing it also clears the loading flag.
    setError(null);
    if (!silent) setLoading(true);
    try {
      trackBrowseJobsViewed();
      const response = await browseJobs({ limit: OPEN_ROLES_LIMIT });
      if (seq !== openRolesSeq) return;
      const rows = response.jobs || [];
      openRolesFor = {
        company: forCompany,
        hasMore: rows.length >= OPEN_ROLES_LIMIT,
        at: Date.now(),
      };
      setJobs(
        transformBrowseResponse(rows, useJobsStore.getState().sponsoredJobs).filter((j) =>
          listedAtCompany(j.company, forCompany),
        ),
      );
    } catch (err) {
      console.warn("[JobsView] Failed to fetch open roles:", err);
      // Never put an error screen over a list that's already showing.
      if (seq === openRolesSeq && !silent) {
        setError(err instanceof Error ? err.message : "Failed to fetch jobs");
      }
    } finally {
      if (seq === openRolesSeq && !silent) setLoading(false);
    }
  };

  useEffect(() => {
    // Serve the cached list instantly on re-entry; refetch when it's stale
    // (silently if there's something to show).
    const FRESH_MS = 2 * 60 * 1000;
    if (requestedCompany.current === company) return;
    if (openRolesFor?.company === company && jobs.length > 0) {
      requestedCompany.current = company;
      if (Date.now() - openRolesFor.at >= FRESH_MS) loadOpenRoles(true);
      return;
    }
    // First load, or the company was just changed in Account: never show
    // another company's roles under this one's name, and make sure the
    // server has the new company before asking it.
    requestedCompany.current = company;
    if (jobs.length > 0) setJobs([]);
    setError(null);
    setLoading(true);
    (async () => {
      await useUserProfileStore.getState().flushSyncNow().catch(() => {});
      if (requestedCompany.current === company) loadOpenRoles(false);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [company]);

  // Nothing to show yet and nothing has said there's nothing: loading.
  const openPending =
    jobs.length === 0 && !error && (isLoading || openRolesFor?.company !== company);

  // Keep isSponsored on open roles in step with what you sponsor.
  useEffect(() => {
    // The store's list, not this render's: the load above may just have
    // cleared it.
    const current = useJobsStore.getState().jobs;
    if (current.length === 0) return;
    setJobs(
      current.map((job) => ({
        ...job,
        isSponsored: sponsoredJobs.some((sj) => sj.atsJobId === job.id),
      })),
    );
  }, [sponsoredJobs, setJobs]);

  // An empty list for your company is usually a naming mismatch: look for
  // near matches once per company name.
  useEffect(() => {
    if (openPending || error || jobs.length > 0 || !company) return;
    if (suggestionsForCompany.current === company) return;
    suggestionsForCompany.current = company;
    let cancelled = false;
    (async () => {
      const res = await searchAtsOrganizations(company, 6);
      if (cancelled || res === null) return;
      const near = res.filter((o) => o.organization.toLowerCase() !== company.toLowerCase());
      setCompanySuggestions(near.slice(0, 5));
    })();
    return () => {
      cancelled = true;
    };
  }, [company, jobs.length, openPending, error]);

  const handleApplyCompany = async (organization: string) => {
    setApplyingCompany(organization);
    try {
      await updateSponsorProfile({ company: organization });
      suggestionsForCompany.current = null;
      setCompanySuggestions([]);
      // Claimed before the profile changes, so the effect above doesn't
      // load the same company a second time.
      requestedCompany.current = organization.trim();
      await updateProfessional({ company: organization });
      await loadOpenRoles(false, organization.trim());
      showToast(`Showing roles at ${organization}`, "success");
    } catch (err) {
      console.warn("[JobsView] Failed to apply company correction:", err);
      // A verified sponsor's company is locked to their work email (409):
      // trying again won't help, so say what will.
      const msg = err instanceof Error ? err.message : "";
      showToast(
        /locked/i.test(msg) ? msg : "Couldn't update your company. Please try again.",
        "error",
      );
    } finally {
      setApplyingCompany(null);
    }
  };

  // A company with more open roles than one load brings: search asks the
  // server too, by title and by place (it matches on both at once, so that
  // takes two calls).
  const [found, setFound] = useState<{ query: string; jobs: Job[] } | null>(null);
  useEffect(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query || !openRolesFor?.hasMore || openRolesFor.company !== company) {
      setFound(null);
      return;
    }
    let cancelled = false;
    const t = setTimeout(async () => {
      const results = await Promise.allSettled([
        browseJobs({ title: query, limit: OPEN_ROLES_LIMIT }),
        browseJobs({ location: query, limit: OPEN_ROLES_LIMIT }),
      ]);
      if (cancelled) return;
      const rows = new Map<string, BrowseJobResponse>();
      results.forEach((r) => {
        if (r.status === "fulfilled") (r.value.jobs || []).forEach((j) => rows.set(j.JOB_ID, j));
      });
      setFound({
        query,
        jobs: transformBrowseResponse([...rows.values()], []).filter((j) =>
          listedAtCompany(j.company, company),
        ),
      });
    }, SEARCH_DEBOUNCE_MS);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [searchQuery, company]);

  // ── Your roles ─────────────────────────────────────────────────────────
  const refreshMyJobs = async (showSpinner = true) => {
    try {
      if (showSpinner) setMyJobsLoading(true);
      const response = await getMyJobs();
      // A stop still inside its Undo window stays hidden, and so does a
      // deactivated role: nobody can see or ask for it.
      const rows = response.jobs.filter(
        (j) => j.IS_ACTIVE !== false && !pendingStops.has(String(j.JOB_ID)),
      );
      rows.forEach((j) => {
        addSponsoredJob({
          jobId: String(j.JOB_ID),
          atsJobId: j.REFERENCE_JOB_ID ? String(j.REFERENCE_JOB_ID) : "",
          title: j.TITLE || "",
          company: j.COMPANY || "",
          likesCount: Number(j.PENDING_LIKES_COUNT ?? j.LIKES_COUNT) || 0,
        });
      });
      setMyJobs(rows.map(transformMyJobRow));
      setMyJobsFailed(false);
    } catch (err) {
      console.warn("[JobsView] Failed to fetch my roles:", err);
      setMyJobsFailed(true);
    } finally {
      if (showSpinner) setMyJobsLoading(false);
      setMyJobsLoaded(true);
    }
  };

  useEffect(() => {
    refreshMyJobs(myJobs.length === 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const ordered = useMemo(() => orderRoles(myJobs, now), [myJobs, now]);

  // Faces for roles with someone waiting: fetched after the list paints,
  // a few roles at most, cached across visits.
  const [waiting, setWaiting] = useState<Record<string, WaitingPerson[]>>(() => {
    const out: Record<string, WaitingPerson[]> = {};
    myJobs.forEach((j) => {
      const hit = waitingCache.get(`${j.id}:${j.pendingApplicants ?? 0}`);
      if (hit) out[j.id] = hit;
    });
    return out;
  });
  useEffect(() => {
    let live = true;
    const targets = ordered.filter((j) => (j.pendingApplicants ?? 0) > 0).slice(0, 4);
    targets.forEach((j) => {
      const key = `${j.id}:${j.pendingApplicants ?? 0}`;
      const hit = waitingCache.get(key);
      if (hit) {
        setWaiting((w) => (w[j.id] === hit ? w : { ...w, [j.id]: hit }));
        return;
      }
      getJobApplicantsLikes(j.id)
        .then((res) => {
          const people = (res.applicants || [])
            .filter((a) => a.STATUS !== "MATCHED")
            .sort((a, b) => (b.LIKED_AT || "").localeCompare(a.LIKED_AT || ""))
            .map((a) => ({
              id: a.APPLICANT_USER_ID,
              name: [a.FIRST_NAME, a.LAST_NAME].filter(Boolean).join(" ").trim() || "Someone",
              photoUrl: a.PHOTO_URL || null,
            }));
          waitingCache.set(key, people);
          if (live) setWaiting((w) => ({ ...w, [j.id]: people }));
        })
        .catch(() => {
          // The card still reads "3 people want your referral" without faces.
        });
    });
    return () => {
      live = false;
    };
  }, [ordered]);

  // ── Sponsor a role (one sheet) ─────────────────────────────────────────
  const [sponsorTarget, setSponsorTarget] = useState<Job | null>(null);
  const sponsorTargetRef = useRef<Job | null>(null);
  useEffect(() => {
    sponsorTargetRef.current = sponsorTarget;
  }, [sponsorTarget]);
  const [isSponsoring, setIsSponsoring] = useState(false);

  const handleSponsor = async (choice: SponsorChoice) => {
    const job = sponsorTarget;
    if (!job || isSponsoring) return;
    // Stopped a moment ago and still inside the Undo window: the server
    // never heard about the stop, so call it off instead of sponsoring twice.
    const stopping = [...pendingStops].find(([, s]) => s.atsJobId === job.id);
    if (stopping) {
      const [stoppedId, stop] = stopping;
      clearTimeout(stop.timer);
      pendingStops.delete(stoppedId);
      stop.restore();
      setActiveSponsoredJobId(stoppedId);
      setSponsorTarget(null);
      showToast(`You're back on ${job.title.split(",")[0]}.`, "success");
      const { dayToDay, teamCulture, idealCandidate, insiderInsights } = choice.insights;
      const take = {
        ...(dayToDay && { day_to_day: dayToDay }),
        ...(teamCulture && { team_culture: teamCulture }),
        ...(idealCandidate && { ideal_candidate: idealCandidate }),
        ...(insiderInsights && { insider_insights: insiderInsights }),
      };
      if (Object.keys(take).length > 0) {
        updateJob(stoppedId, take).catch(() =>
          showToast("You're back on the role, but your take didn't save.", "error"),
        );
      }
      return;
    }
    setIsSponsoring(true);
    try {
      trackJobSponsorStarted({ silverJobId: job.id });
      const response = await sponsorJob(job.id, {
        relationship: choice.relationship,
        canRefer: choice.canRefer,
        insights: choice.insights,
      });
      trackJobSponsored({
        silverJobId: job.id,
        newJobId: response.job_id,
        relationship: choice.relationship,
        canRefer: choice.canRefer,
        insightsCount: Object.values(choice.insights).filter((v) => v.trim()).length,
      });
      addSponsoredJob({
        jobId: response.job_id,
        atsJobId: job.id,
        title: job.title,
        company: job.company,
        likesCount: 0,
      });
      // The newly sponsored role becomes the Home focus.
      setActiveSponsoredJobId(response.job_id);
      refreshMyJobs(false);
      // Only close if the sheet still shows this role.
      if (sponsorTargetRef.current?.id === job.id) setSponsorTarget(null);
      showToast(`You're on ${job.title.split(",")[0]}. Applicants can see your name.`, "success");
    } catch (err) {
      console.warn("[JobsView] Failed to sponsor:", err);
      if (err instanceof Error && /already sponsored/i.test(err.message)) {
        setSponsorTarget(null);
        refreshMyJobs(false);
        showToast("You already sponsor that role.", "info");
      } else {
        showToast("Couldn't sponsor that role. Please try again.", "error");
      }
    } finally {
      setIsSponsoring(false);
    }
  };

  // ── Review who asked (one sheet, Connect on each row) ──────────────────
  const [reviewJob, setReviewJob] = useState<Job | null>(null);
  const [applicants, setApplicants] = useState<Applicant[]>([]);
  const [applicantsLoading, setApplicantsLoading] = useState(false);
  const [applicantsError, setApplicantsError] = useState<string | null>(null);
  const [connectingId, setConnectingId] = useState<string | null>(null);
  const [connectedIds, setConnectedIds] = useState<Record<string, true>>({});
  const [personSheet, setPersonSheet] = useState<{ applicant: Applicant; jobId: string } | null>(null);

  const loadApplicants = async (job: Job) => {
    setApplicants([]);
    setApplicantsError(null);
    setApplicantsLoading(true);
    try {
      const res = await getJobApplicantsLikes(job.id);
      setApplicants((res.applicants || []).map((a) => toApplicant(a, job.title)));
    } catch (err) {
      setApplicantsError(err instanceof Error ? err.message : "Couldn't load");
    } finally {
      setApplicantsLoading(false);
    }
  };

  const openReview = (job: Job) => {
    setReviewJob(job);
    setConnectedIds({});
    loadApplicants(job);
  };

  const connect = async (a: Applicant, jobId: string) => {
    if (connectingId) return;
    setConnectingId(a.id);
    try {
      const res = await likeProfile(a.id, jobId);
      setConnectedIds((c) => ({ ...c, [a.id]: true }));
      const first = a.name.split(" ")[0];
      showToast(
        res.matched ? `Connected with ${first}. Say hi in Referrals.` : res.message || `Sent. ${first} will be notified.`,
        "success",
      );
      // The same person is queued in Referrals; clear them there too, and
      // refresh the pending count on the card.
      queryClient.invalidateQueries({ queryKey: ["matchesScreen"] });
      waitingCache.clear();
      refreshMyJobs(false);
    } catch (err) {
      console.warn("[JobsView] Connect failed:", err);
      showToast(err instanceof Error ? err.message : "Couldn't connect. Please try again.", "error");
    } finally {
      setConnectingId(null);
    }
  };

  // ── The role menu, edit, logo, stop ────────────────────────────────────
  const [menuJob, setMenuJob] = useState<Job | null>(null);
  const [menuMode, setMenuMode] = useState<RoleMenuMode>("root");
  const [logoUrlInput, setLogoUrlInput] = useState("");
  const [isSavingLogo, setIsSavingLogo] = useState(false);
  const [editJob, setEditJob] = useState<Job | null>(null);
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const [viewJob, setViewJob] = useState<Job | null>(null);

  const openMenu = (job: Job, mode: RoleMenuMode = "root") => {
    setMenuMode(mode);
    setLogoUrlInput(mode === "logo" ? ownLogoUrl(job) : "");
    setMenuJob(job);
  };
  const closeMenu = () => {
    setMenuJob(null);
    setMenuMode("root");
    setLogoUrlInput("");
  };

  const handleSaveLogo = async () => {
    if (!menuJob) return;
    const url = logoUrlInput.trim();
    if (!/^https?:\/\//i.test(url)) {
      showToast("Use a link that starts with https://", "error");
      return;
    }
    setIsSavingLogo(true);
    try {
      await updateJob(menuJob.id, { logo_url: url });
      setMyJobs(useJobsStore.getState().myJobs.map((j) => (j.id === menuJob.id ? { ...j, image: url } : j)));
      showToast("Logo updated.", "success");
      closeMenu();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      showToast(
        msg.toLowerCase().includes("invalid")
          ? "That link didn't work. Check it points to an image."
          : "Couldn't save the logo. Please try again.",
        "error",
      );
    } finally {
      setIsSavingLogo(false);
    }
  };

  const handleSaveEdit = async (edits: RoleEdits) => {
    if (!editJob) return;
    setIsSavingEdit(true);
    try {
      await updateJob(editJob.id, edits);
      showToast("Saved. Applicants see the update now.", "success");
      setEditJob(null);
      refreshMyJobs(false);
    } catch (err) {
      console.warn("[JobsView] Failed to save role edits:", err);
      showToast("Couldn't save. Please try again.", "error");
    } finally {
      setIsSavingEdit(false);
    }
  };

  /** Stop sponsoring: gone now, sent after the Undo window. */
  const stopSponsoring = (job: Job, reason: string) => {
    closeMenu();
    const id = job.id;
    const snapshot = useJobsStore.getState().myJobs.find((j) => j.id === id) ?? job;
    const sponsoredSnapshot = useJobsStore.getState().sponsoredJobs.find((sj) => sj.jobId === id);
    const setBrowseSponsored = (on: boolean) => {
      if (!sponsoredSnapshot?.atsJobId) return;
      const s = useJobsStore.getState();
      s.setJobs(s.jobs.map((j) => (j.id === sponsoredSnapshot.atsJobId ? { ...j, isSponsored: on } : j)));
    };
    const restore = () => {
      const s = useJobsStore.getState();
      if (!s.myJobs.some((j) => j.id === id)) s.setMyJobs([...s.myJobs, snapshot]);
      if (sponsoredSnapshot) s.addSponsoredJob(sponsoredSnapshot);
      setBrowseSponsored(true);
    };
    removeMyJob(id);
    setBrowseSponsored(false);

    const existing = pendingStops.get(id);
    if (existing) clearTimeout(existing.timer);
    pendingStops.set(id, {
      atsJobId: sponsoredSnapshot?.atsJobId || "",
      restore,
      timer: setTimeout(() => {
        pendingStops.delete(id);
        unsponsorJob(id, reason)
          .then(() => {
            trackJobUnsponsored({ jobId: id, reason });
            // Again, in case a role list requested before this put it back.
            useJobsStore.getState().removeMyJob(id);
            queryClient.invalidateQueries({ queryKey: ["matchesScreen"] });
          })
          .catch((err) => {
            console.warn("[JobsView] Failed to stop sponsoring:", err);
            restore();
            useToastStore
              .getState()
              .showToast("Couldn't stop sponsoring that role. It's back in your list.", "error");
          });
      }, STOP_COMMIT_MS),
    });

    showToast(`Stopped sponsoring ${job.title.split(",")[0]}.`, "info", {
      label: "Undo",
      onPress: () => {
        // Already called off (they sponsored it again) or already sent.
        const stop = pendingStops.get(id);
        if (!stop) return;
        clearTimeout(stop.timer);
        pendingStops.delete(id);
        restore();
      },
    });
  };

  // ── Add a role (create-from-link flow) ─────────────────────────────────
  const [showCreate, setShowCreate] = useState(false);
  const [isCreatingJob, setIsCreatingJob] = useState(false);
  const [published, setPublished] = useState(false);
  // Bumped on every open and close: a publish still in flight for a closed
  // session must never flip the next session to "live" (or re-enable its
  // button mid-submit).
  const createGenerationRef = useRef(0);
  // Same-tick double taps on Publish both read isCreatingJob=false.
  const isPublishingRef = useRef(false);

  const openCreate = () => {
    createGenerationRef.current++;
    trackJobCreateFromUrlStarted();
    setPublished(false);
    setShowCreate(true);
  };
  const closeCreate = () => {
    createGenerationRef.current++;
    setShowCreate(false);
    setPublished(false);
    setIsCreatingJob(false);
  };

  const handlePublish = async (payload: CreateJobPublishPayload) => {
    if (isPublishingRef.current) return;
    isPublishingRef.current = true;
    const myGeneration = createGenerationRef.current;
    try {
      setIsCreatingJob(true);
      const response = await createJobFromUrl(payload);
      const hasInsights = Object.values(payload.insights).some((v) => v && v.trim().length > 0);
      trackJobCreatedFromUrl({
        jobId: response.job_id,
        source: response.source ?? "unknown",
        hasInsights,
      });
      refreshMyJobs(false);
      if (createGenerationRef.current === myGeneration) {
        setPublished(true);
        if (response.source === "llm") {
          // Lands as the "live" moment finishes, not over it.
          setTimeout(() => {
            showToast(
              "We filled this one in with AI. Check it with Edit details from the role's menu.",
              "info",
            );
          }, 2700);
        }
      }
    } catch (err) {
      console.warn("[JobsView] Failed to create role from link:", err);
      const msg = err instanceof Error ? err.message : String(err);
      const lower = msg.toLowerCase();
      const isRateLimited =
        msg.includes("429") || lower.includes("throttl") || lower.includes("rate limit") || lower.includes("too many");
      trackJobCreateFromUrlFailed({ reason: msg || "unknown", rateLimited: isRateLimited });
      if (isRateLimited) {
        showToast(
          "Too many AI reads this hour. Try again later, or paste a Greenhouse or Lever link (those skip AI).",
          "error",
        );
      } else if (lower.includes("your own company")) {
        showToast(`You can only post roles at ${company || "your company"}. Paste a link from its careers page.`, "error");
      } else {
        showToast("Couldn't publish the role. Please try again.", "error");
      }
    } finally {
      if (createGenerationRef.current === myGeneration) setIsCreatingJob(false);
      isPublishingRef.current = false;
    }
  };

  // ── Render ─────────────────────────────────────────────────────────────
  const q = searchQuery.trim().toLowerCase();
  const available = jobs.filter((j) => !j.isSponsored);
  const hasMoreOpen = !!openRolesFor?.hasMore && openRolesFor.company === company;
  const matches = (j: Job) =>
    !q || j.title.toLowerCase().includes(q) || (j.location || "").toLowerCase().includes(q);
  const rolesUnknown = myJobsFailed && myJobs.length === 0 && !isMyJobsLoading;
  const firstRun = myJobsLoaded && myJobs.length === 0 && !isMyJobsLoading && !rolesUnknown;
  const suggestions = firstRun ? available.slice(0, 3) : [];
  const loadedMatches = (firstRun ? available.slice(3) : available).filter(matches);
  // Past the first page, the server's matches join the loaded ones.
  const known = new Set(available.map((j) => j.id));
  const openList =
    hasMoreOpen && q && found?.query === q
      ? [
          ...loadedMatches,
          ...found.jobs.filter(
            (j) => !known.has(j.id) && !sponsoredJobs.some((sj) => sj.atsJobId === j.id),
          ),
        ]
      : loadedMatches;
  const firstInkIndex = ordered.findIndex((j) => (j.pendingApplicants ?? 0) > 0);
  const coldLoading = (isMyJobsLoading || !myJobsLoaded) && myJobs.length === 0;

  return (
    <View style={styles.container}>
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <ScreenContainer variant="form">
          <Animated.View entering={FadeInDown.duration(320)}>
            <PageHeader
              lead="Your"
              em="roles."
              subtitle={rolesSubline(myJobs.length, company)}
              action={
                <HeaderPill
                  icon={<Plus color={Colors.ink} size={15} strokeWidth={2.4} />}
                  label="New role"
                  onPress={openCreate}
                />
              }
            />
          </Animated.View>

          {rolesUnknown ? (
            <JobsEmptyState
              icon={<Zap size={28} color={Colors.ink} strokeWidth={2} />}
              title="Couldn't load your roles"
              description="Check your connection and try again."
              actionText="Try again"
              onAction={() => {
                refreshMyJobs();
                if (error) loadOpenRoles(false);
              }}
            />
          ) : coldLoading ? (
            <Animated.View entering={FadeIn.duration(300)}>
              <RoleCardSkeleton count={2} />
            </Animated.View>
          ) : firstRun ? (
            <FirstRoleCard
              suggestions={suggestions}
              onSponsor={setSponsorTarget}
              onOpen={setViewJob}
              onPasteLink={openCreate}
            />
          ) : (
            ordered.map((job, i) => (
              <YourRoleCard
                key={job.id}
                job={job}
                now={now}
                index={i}
                waiting={waiting[job.id] || []}
                inkAction={i === firstInkIndex}
                onOpen={() => setViewJob(job)}
                onReview={() => openReview(job)}
                onMenu={() => openMenu(job)}
              />
            ))
          )}

          {openPending ? (
            !coldLoading && <RoleCardSkeleton count={1} />
          ) : error && jobs.length === 0 ? (
            rolesUnknown ? null : myJobs.length === 0 && !coldLoading ? (
              <JobsEmptyState
                icon={<Zap size={28} color={Colors.ink} strokeWidth={2} />}
                title="Something went wrong"
                description="We couldn't load open roles right now. Try again in a moment."
                actionText="Try again"
                onAction={() => loadOpenRoles(false)}
              />
            ) : (
              <TouchableOpacity onPress={() => loadOpenRoles(false)} style={styles.retry} accessibilityRole="button">
                <Text style={styles.retryText}>Couldn&apos;t load open roles. Try again</Text>
              </TouchableOpacity>
            )
          ) : firstRun && available.length > 0 && available.length <= 3 ? null : (
            <OpenRolesSection
              jobs={openList}
              totalOpen={firstRun ? Math.max(0, available.length - 3) : available.length}
              company={company}
              searchQuery={searchQuery}
              onSetSearchQuery={setSearchQuery}
              displayLimit={displayLimit}
              onLoadMore={() => setDisplayLimit((n) => n + 20)}
              onSponsor={setSponsorTarget}
              onOpen={setViewJob}
              onPasteLink={openCreate}
              companySuggestions={companySuggestions}
              applyingCompany={applyingCompany}
              onApplyCompany={handleApplyCompany}
              eyebrow={
                firstRun && available.length > 3
                  ? `MORE OPEN AT ${(company || "your company").toUpperCase()}`
                  : undefined
              }
              hidePasteLink={firstRun}
              hasMore={hasMoreOpen}
              searching={hasMoreOpen && !!q && found?.query !== q}
            />
          )}
        </ScreenContainer>
      </ScrollView>

      <SponsorRoleSheet
        job={sponsorTarget}
        company={company}
        isSponsoring={isSponsoring}
        onClose={() => !isSponsoring && setSponsorTarget(null)}
        onConfirm={handleSponsor}
      />

      <ReviewInterestSheet
        job={reviewJob}
        applicants={applicants}
        isLoading={applicantsLoading}
        error={applicantsError}
        connectingId={connectingId}
        connectedIds={connectedIds}
        onConnect={(a) => reviewJob && connect(a, reviewJob.id)}
        onOpenPerson={(a) => {
          const jobId = reviewJob?.id;
          setReviewJob(null);
          // One sheet at a time: let the review sheet leave first.
          if (jobId) setTimeout(() => setPersonSheet({ applicant: a, jobId }), 250);
        }}
        onSayHi={(a) => {
          const jobId = reviewJob?.id;
          setReviewJob(null);
          if (jobId) shell.navigateToMessages(jobId, a.id);
        }}
        onRetry={() => reviewJob && loadApplicants(reviewJob)}
        onClose={() => setReviewJob(null)}
      />

      <RoleMenuSheet
        job={menuJob}
        mode={menuMode}
        onSetMode={(m) => {
          if (m === "logo" && menuJob) setLogoUrlInput(ownLogoUrl(menuJob));
          setMenuMode(m);
        }}
        onEdit={() => {
          const job = menuJob;
          closeMenu();
          if (job) setTimeout(() => setEditJob(job), 250);
        }}
        onStop={(reason) => menuJob && stopSponsoring(menuJob, reason)}
        logoUrl={logoUrlInput}
        onSetLogoUrl={setLogoUrlInput}
        isSavingLogo={isSavingLogo}
        onSaveLogo={handleSaveLogo}
        onClose={closeMenu}
      />

      <EditRoleScreen
        job={editJob}
        isSaving={isSavingEdit}
        onSave={handleSaveEdit}
        onClose={() => !isSavingEdit && setEditJob(null)}
      />

      <CreateJobFlowScreen
        visible={showCreate}
        onClose={closeCreate}
        isPublishing={isCreatingJob}
        onPublish={handlePublish}
        published={published}
        onDone={closeCreate}
      />

      <Modal visible={!!viewJob} transparent animationType="none" onRequestClose={() => setViewJob(null)}>
        <JobDetailsModal
          job={viewJob}
          onStopSponsoring={(job) => {
            setViewJob(null);
            setTimeout(() => openMenu(job, "stop"), 250);
          }}
          onSponsor={(job) => {
            setViewJob(null);
            setTimeout(() => setSponsorTarget(job), 250);
          }}
          onClose={() => setViewJob(null)}
        />
      </Modal>

      {personSheet && (
        <ProfileDetailSheet
          visible
          onDismiss={() => setPersonSheet(null)}
          userId={personSheet.applicant.id}
          variant="applicant"
          initial={{
            name: personSheet.applicant.name,
            image: personSheet.applicant.image,
            role: personSheet.applicant.role,
            company: personSheet.applicant.company,
          }}
          badge={
            personSheet.applicant.status === "MATCHED" || connectedIds[personSheet.applicant.id]
              ? { label: "Connected", tone: "active" }
              : { label: "Wants your referral", tone: "active" }
          }
          roleContext={
            personSheet.applicant.appliedRole
              ? { label: "INTERESTED IN", title: personSheet.applicant.appliedRole }
              : undefined
          }
          primaryCta={
            personSheet.applicant.status === "MATCHED" || connectedIds[personSheet.applicant.id]
              ? {
                  label: "Say hi",
                  icon: <CheckCircle color={Colors.paper} size={18} strokeWidth={2.5} />,
                  onPress: () => {
                    const p = personSheet;
                    setPersonSheet(null);
                    shell.navigateToMessages(p.jobId, p.applicant.id);
                  },
                }
              : {
                  label: `Connect with ${personSheet.applicant.name.split(" ")[0]}`,
                  icon: <CheckCircle color={Colors.paper} size={18} strokeWidth={2.5} />,
                  loading: connectingId === personSheet.applicant.id,
                  onPress: async () => {
                    const p = personSheet;
                    await connect(p.applicant, p.jobId);
                    setPersonSheet(null);
                  },
                }
          }
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.paper },
  scrollContent: {
    paddingHorizontal: Spacing.xxl,
    paddingBottom: 120,
    paddingTop: 20,
  },
  retry: { paddingVertical: 20, alignItems: "center" },
  retryText: { fontFamily: Fonts.sansSemiBold, fontSize: 14, color: Colors.body },
});
