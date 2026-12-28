import AsyncStorage from "@react-native-async-storage/async-storage";
import { AppState } from "react-native";
import { create } from "zustand";
import { DUAL_SIDES_PREVIEW } from "@/constants/config";
import { Sentry } from "@/lib/sentry";
import type { Role } from "@/lib/sides";
import { normalizeEducation, normalizeExperience } from "@/utils/profileEntries";
import {
  blankProfileData,
  mergeUnseenEdits,
  withProfileDefaults,
} from "@/utils/profileMerge";

// NOTE: Profile cache is stored in AsyncStorage (not SecureStore) because
// SecureStore has a 2 KB per-value limit, which a full resume-classified
// profile easily exceeds. Auth tokens stay in SecureStore since those are
// small and genuinely secret.

export interface ProfessionalExperience {
  id: string;
  jobTitle: string;
  company: string;
  startDate: string;
  endDate: string;
  current: boolean;
  description: string;
}

export interface EducationEntry {
  id: string;
  degree: string;
  major: string;
  university: string;
  graduationYear: string;
  gpa: string;
}

/**
 * Keys mirror the backend `notif_type` values used in
 * services/notifications.py — do not rename without a backend change.
 * Missing keys default to enabled on the backend.
 */
export interface NotificationPreferences {
  match?: boolean;
  message?: boolean;
  referral?: boolean;
  waitlist?: boolean;
  job_like?: boolean;
  sponsor_request?: boolean;
}

export interface AutofillData {
  personal: {
    firstName: string;
    lastName: string;
    fullName: string;
    email: string;
    phone: string;
    portfolio: string;
    profileImage?: string; // URI or URL to profile image
    workEmail?: string; // Sponsor's corporate email (separate from login email)
    address: {
      street: string;
      city: string;
      state: string;
      zip: string;
      country: string;
    };
  };
  professional: {
    title: string;
    company: string;
    currentRole: string;
    yearsExperience: string;
    summary: string;
    desiredSalary: string;
    availableStartDate: string;
    targetIndustry: string;
    seekingPosition: string;
    experiences: ProfessionalExperience[];
    /** Sponsors: how long they've been at `company` (server DURATION). */
    yearsAtCompany?: string;
  };
  education: {
    degree: string;
    major: string;
    university: string;
    graduationYear: string;
    gpa: string;
    entries: EducationEntry[];
  };
  preferences: {
    workAuthorization: string;
    willingToRelocate: string;
    requiresSponsorship: string;
    securityClearance: string;
  };
  demographics: {
    gender: string;
    ethnicity: string;
    veteran: string;
    disability: string;
  };
  skills: string[];
  insights: { question: string; answer: string }[];
  workPreferences: string[];
  desiredRoles: string[];
  resumeUrl: string | null;
  certifications: { name: string; organization: string; year: string }[];
  languages: { language: string; proficiency: string }[];
  achievements: string;
  sponsorCompanies: string[];
  notificationPreferences: NotificationPreferences;
}

/**
 * Top-level AutofillData keys that authApi.updateProfile knows how to sync.
 * `demographics` and `resumeUrl` are intentionally excluded — there is no
 * backend field for either yet (see docs/BACKEND_CHANGES_NEEDED.md).
 */
export type SyncableField =
  | "personal"
  | "professional"
  | "education"
  | "preferences"
  | "skills"
  | "insights"
  | "workPreferences"
  | "desiredRoles"
  | "certifications"
  | "languages"
  | "achievements";

/**
 * The flat payload the onboarding questionnaires assemble at signup and
 * hand to loadFromProfile — top-level identity fields plus the nested
 * role-specific `profileData` blob the register endpoints echo back.
 */
export interface SignupProfilePayload {
  firstName?: string;
  lastName?: string;
  email?: string;
  phone?: string;
  portfolio?: string;
  jobTitle?: string;
  company?: string;
  yearsExperience?: string;
  bio?: string;
  desiredSalary?: string;
  availableStartDate?: string;
  workAuthorization?: string;
  willingToRelocate?: string;
  requiresSponsorship?: string;
  securityClearance?: string;
  achievements?: string;
  address?: {
    street?: string;
    city?: string;
    state?: string;
    zip?: string;
    country?: string;
  };
  education?: Partial<AutofillData["education"]>;
  demographics?: Partial<AutofillData["demographics"]>;
  experiences?: AutofillData["professional"]["experiences"];
  certifications?: AutofillData["certifications"];
  languages?: AutofillData["languages"];
  sponsorCompanies?: string[];
  notificationPreferences?: Record<string, boolean>;
  profileData?: {
    workEmail?: string;
    seekingPosition?: string;
    company?: string;
    /** Sponsor-flow variant of the top-level jobTitle. */
    jobTitle?: string;
    yearsAtCompany?: string;
    openToReferrals?: string;
    pastReferrals?: string;
    referralBonus?: string;
    currentRole?: string;
    targetIndustry?: string;
    skills?: string[];
    insights?: AutofillData["insights"];
    workPreferences?: string[];
    desiredRoles?: string[];
    resumeUrl?: string | null;
  };
}

interface UserProfileStore {
  data: AutofillData;
  /**
   * `data` is this account's real profile: the server sent it (now or in an
   * earlier launch) or sign-up just wrote it. While false, `data` is the
   * empty default plus whatever was typed since, and NOTHING is sent: whole
   * groups go out, so a bio typed after a failed load used to erase the
   * work history, role and industry on the server.
   */
  isLoaded: boolean;
  /** Why the last load failed, while there's still nothing loaded. */
  loadError: "offline" | "failed" | null;
  isSyncing: boolean;
  lastSyncedAt: Date | null;
  syncError: string | null;
  needsSync: boolean;
  /**
   * Top-level fields with local edits not yet confirmed synced to the
   * backend. This is the source of truth for two things:
   *   1. syncToBackend() only ever sends dirty fields, and sends them in
   *      full (including now-empty values) — so clearing a field actually
   *      clears it server-side instead of being silently dropped.
   *   2. fetchFromBackend()'s merge treats a dirty field as "local wins,
   *      don't let a fetch clobber this in-flight edit" instead of
   *      "prefer non-empty backend value" — which previously resurrected
   *      data the user had just deleted.
   * Persisted to AsyncStorage alongside `needsSync` so a sync interrupted
   * by the app being killed is retried on next launch (see loadFromStorage).
   */
  dirtyFields: Set<SyncableField>;
  /**
   * Consecutive syncToBackend() failures with nothing cleared. Persisted
   * (survives a killed/relaunched app) so a dirty field that keeps failing
   * for a non-network reason — e.g. a payload the backend always rejects —
   * doesn't stay "protected" from fetchFromBackend's merge forever. Past
   * MAX_SYNC_FAILURES_BEFORE_ABANDONING, fetchFromBackend gives up on the
   * pending local edit and lets the backend value win instead, so a stuck
   * flag can't permanently mask real server data (see fetchFromBackend).
   * Reset to 0 on every successful sync attempt, even a partial one.
   */
  syncFailureCount: number;
  /**
   * Count of updateNotificationPreferences calls currently in flight (not
   * yet resolved either way). notificationPreferences is deliberately NOT
   * a SyncableField — it PATCHes directly rather than joining the debounced
   * batch sync (toggles want immediate feedback, not a 2s wait) — so it
   * needs its own, separate "don't let a fetch clobber this" signal for
   * fetchFromBackend's merge, mirroring what dirtyFields already does for
   * every other field. Without it, a launch-time fetchFromBackend() racing
   * a toggle flipped right after opening the app could silently revert the
   * toggle's optimistic value back to whatever the server still had.
   */
  notificationPreferencesPending: number;

  updatePersonal: (data: Partial<AutofillData["personal"]>) => Promise<void>;
  /**
   * Set the signed-in account's email locally WITHOUT marking the personal
   * group dirty or queueing a sync. Login only knows the email; seeding it
   * through updatePersonal() marked `personal` dirty, and since the
   * send-in-full sync change that pushed the store's (often still-default,
   * i.e. empty) firstName/lastName/phone/address to the backend on every
   * login — permanently erasing the user's real name server-side.
   * fetchFromBackend(), which _layout.tsx fires right after login, fills in
   * the rest of the profile.
   */
  seedSessionEmail: (email: string) => Promise<void>;
  updateProfessional: (
    data: Partial<AutofillData["professional"]>,
  ) => Promise<void>;
  updateEducation: (data: Partial<AutofillData["education"]>) => Promise<void>;
  updateProfessionalExperiences: (
    experiences: ProfessionalExperience[],
  ) => Promise<void>;
  updateEducationEntries: (entries: EducationEntry[]) => Promise<void>;
  updatePreferences: (
    data: Partial<AutofillData["preferences"]>,
  ) => Promise<void>;
  updateDemographics: (
    data: Partial<AutofillData["demographics"]>,
  ) => Promise<void>;
  updateSkills: (skills: string[]) => Promise<void>;
  updateWorkPreferences: (prefs: string[]) => Promise<void>;
  updateDesiredRoles: (roles: string[]) => Promise<void>;
  updateInsights: (
    insights: { question: string; answer: string }[],
  ) => Promise<void>;
  updateResumeUrl: (url: string | null) => Promise<void>;
  updateCertifications: (
    certifications: { name: string; organization: string; year: string }[],
  ) => Promise<void>;
  updateLanguages: (
    languages: { language: string; proficiency: string }[],
  ) => Promise<void>;
  updateAchievements: (achievements: string) => Promise<void>;
  updateNotificationPreferences: (
    prefs: Partial<NotificationPreferences>,
  ) => Promise<void>;

  loadFromProfile: (profileData: SignupProfilePayload) => Promise<void>;
  syncToBackend: () => Promise<void>;
  /** Bypass the 2s debounce and sync immediately if there's anything dirty. */
  flushSyncNow: () => Promise<void>;
  fetchFromBackend: () => Promise<void>;
  /** Load the profile unless it already is; resolves to whether it is now. */
  ensureLoaded: () => Promise<boolean>;

  workEmailVerified: boolean;
  setWorkEmailVerified: (verified: boolean) => void;

  /**
   * The backend's USER_ID for the signed-in account, set by fetchFromBackend.
   * Exists so a session restored from a stored token (no fresh login/signup)
   * can still re-identify against Mixpanel/Sentry — see app/_layout.tsx.
   */
  userId: string | null;

  // Sponsor's pending (unverified) work email — what they typed into the
  // "Update it" flow on the verification modal but haven't yet confirmed via
  // the emailed link. Persists across mount/unmount and app launches so the
  // modal always reflects the latest address the user submitted, even after
  // navigating away. Cleared once fetchFromBackend sees the backend has
  // accepted the same address as verified.
  pendingWorkEmail: string | null;
  setPendingWorkEmail: (email: string | null) => Promise<void>;

  loadFromStorage: () => Promise<void>;
  clearData: () => Promise<void>;
}

const STORAGE_KEY = "autofill_data";
/** Set once the stored profile is known to be the real one — see isLoaded. */
const LOADED_KEY = "autofill_loaded";
const PENDING_WORK_EMAIL_KEY = "pending_work_email";
/** Persists `dirtyFields` (as a JSON array) so a sync interrupted by the app
 * being killed — the 2s debounce never fired, or fired but the request
 * hadn't completed — is retried on next launch instead of silently lost. */
const DIRTY_FIELDS_KEY = "autofill_dirty_fields";
/** Persists `syncFailureCount` so a run of failures survives a killed app
 * instead of resetting to 0 on relaunch and never reaching the threshold. */
const SYNC_FAILURE_COUNT_KEY = "autofill_sync_failure_count";
/** After this many consecutive failed sync attempts, fetchFromBackend stops
 * protecting the dirty local value and lets the backend win instead — see
 * the `syncFailureCount` doc comment above for why this exists. Chosen to
 * be well past what network flakiness alone would produce (every attempt
 * is either a 2s-debounced edit, an app-foreground flush, or a launch
 * retry — a handful of consecutive failures across those is a strong
 * signal of a real, non-transient problem, not a bad connection). */
const MAX_SYNC_FAILURES_BEFORE_ABANDONING = 5;

const defaultData: AutofillData = blankProfileData();

/** Returns a new Set with `field` added — never mutates `prev` in place. */
function withDirty(
  prev: Set<SyncableField>,
  field: SyncableField,
): Set<SyncableField> {
  const next = new Set(prev);
  next.add(field);
  return next;
}

/** Persist the current dirty-fields set so it survives a killed app. */
async function persistDirtyFields(fields: Set<SyncableField>) {
  try {
    await AsyncStorage.setItem(
      DIRTY_FIELDS_KEY,
      JSON.stringify(Array.from(fields)),
    );
  } catch (error) {
    console.warn("Failed to persist dirty fields:", error);
  }
}

/** Remember across launches that the stored profile is the real one. */
async function persistLoaded() {
  try {
    await AsyncStorage.setItem(LOADED_KEY, "1");
  } catch (error) {
    console.warn("Failed to persist profile state:", error);
  }
}

/** Persist the current sync-failure count so a run of failures survives a
 * killed app instead of resetting to 0 on relaunch. */
async function persistSyncFailureCount(count: number) {
  try {
    await AsyncStorage.setItem(SYNC_FAILURE_COUNT_KEY, String(count));
  } catch (error) {
    console.warn("Failed to persist sync failure count:", error);
  }
}

export const useUserProfileStore = create<UserProfileStore>((set, get) => ({
  data: defaultData,
  isLoaded: false,
  loadError: null,
  isSyncing: false,
  lastSyncedAt: null,
  syncError: null,
  needsSync: false,
  dirtyFields: new Set<SyncableField>(),
  syncFailureCount: 0,
  notificationPreferencesPending: 0,
  workEmailVerified: false,
  setWorkEmailVerified: (verified) => set({ workEmailVerified: verified }),

  userId: null,

  pendingWorkEmail: null,
  setPendingWorkEmail: async (email) => {
    set({ pendingWorkEmail: email });
    try {
      if (email) {
        await AsyncStorage.setItem(PENDING_WORK_EMAIL_KEY, email);
      } else {
        await AsyncStorage.removeItem(PENDING_WORK_EMAIL_KEY);
      }
    } catch (error) {
      console.warn("Failed to persist pending work email:", error);
    }
  },

  updatePersonal: async (updates) => {
    const newData = { ...get().data };
    newData.personal = { ...newData.personal, ...updates };

    if (updates.firstName || updates.lastName) {
      newData.personal.fullName =
        `${newData.personal.firstName} ${newData.personal.lastName}`.trim();
    }

    const dirtyFields = withDirty(get().dirtyFields, "personal");
    set({ data: newData, needsSync: true, dirtyFields });
    persistDirtyFields(dirtyFields);

    try {
      await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(newData));
    } catch (error) {
      console.warn("Failed to save autofill data:", error);
    }

    queueSync();
  },

  seedSessionEmail: async (email) => {
    const newData = { ...get().data };
    newData.personal = { ...newData.personal, email };
    // Deliberately NOT marked dirty and no queueSync() — this is session
    // bookkeeping, not a user edit; see the interface doc comment.
    set({ data: newData });

    try {
      await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(newData));
    } catch (error) {
      console.warn("Failed to save autofill data:", error);
    }
  },

  updateProfessional: async (updates) => {
    const newData = { ...get().data };
    newData.professional = { ...newData.professional, ...updates };
    const dirtyFields = withDirty(get().dirtyFields, "professional");
    set({ data: newData, needsSync: true, dirtyFields });
    persistDirtyFields(dirtyFields);

    try {
      await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(newData));
    } catch (error) {
      console.warn("Failed to save autofill data:", error);
    }

    queueSync();
  },

  updateEducation: async (updates) => {
    const newData = { ...get().data };
    newData.education = { ...newData.education, ...updates };
    const dirtyFields = withDirty(get().dirtyFields, "education");
    set({ data: newData, needsSync: true, dirtyFields });
    persistDirtyFields(dirtyFields);

    try {
      await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(newData));
    } catch (error) {
      console.warn("Failed to save autofill data:", error);
    }

    queueSync();
  },

  updateProfessionalExperiences: async (experiences) => {
    const newData = { ...get().data };
    // A new object, never a write into the old one: that also changed the
    // snapshot a running sync compares against (so an entry typed during a
    // save was marked saved) and the shared empty defaults.
    newData.professional = { ...newData.professional, experiences };
    // Nested under `professional` — authApi.updateProfile syncs experiences
    // as part of the same rolePayload group, so mark the parent dirty.
    const dirtyFields = withDirty(get().dirtyFields, "professional");
    set({ data: newData, needsSync: true, dirtyFields });
    persistDirtyFields(dirtyFields);

    try {
      await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(newData));
    } catch (error) {
      console.warn("Failed to save autofill data:", error);
    }

    queueSync();
  },

  updateEducationEntries: async (entries) => {
    const newData = { ...get().data };
    newData.education = { ...newData.education, entries }; // copy, as above
    const dirtyFields = withDirty(get().dirtyFields, "education");
    set({ data: newData, needsSync: true, dirtyFields });
    persistDirtyFields(dirtyFields);

    try {
      await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(newData));
    } catch (error) {
      console.warn("Failed to save autofill data:", error);
    }

    queueSync();
  },

  updatePreferences: async (updates) => {
    const newData = { ...get().data };
    newData.preferences = { ...newData.preferences, ...updates };
    const dirtyFields = withDirty(get().dirtyFields, "preferences");
    set({ data: newData, needsSync: true, dirtyFields });
    persistDirtyFields(dirtyFields);

    try {
      await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(newData));
    } catch (error) {
      console.warn("Failed to save autofill data:", error);
    }

    queueSync();
  },

  updateDemographics: async (updates) => {
    const newData = { ...get().data };
    newData.demographics = { ...newData.demographics, ...updates };
    set({ data: newData, needsSync: true });

    try {
      await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(newData));
    } catch (error) {
      console.warn("Failed to save autofill data:", error);
    }

    queueSync();
  },

  updateSkills: async (skills) => {
    const newData = { ...get().data };
    newData.skills = skills;
    const dirtyFields = withDirty(get().dirtyFields, "skills");
    set({ data: newData, needsSync: true, dirtyFields });
    persistDirtyFields(dirtyFields);

    try {
      await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(newData));
    } catch (error) {
      console.warn("Failed to save autofill data:", error);
    }

    queueSync();
  },

  updateWorkPreferences: async (prefs) => {
    const newData = { ...get().data };
    newData.workPreferences = prefs;
    const dirtyFields = withDirty(get().dirtyFields, "workPreferences");
    set({ data: newData, needsSync: true, dirtyFields });
    persistDirtyFields(dirtyFields);

    try {
      await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(newData));
    } catch (error) {
      console.warn("Failed to save work preferences data:", error);
    }

    queueSync();
  },

  updateDesiredRoles: async (roles) => {
    const newData = { ...get().data };
    newData.desiredRoles = roles;
    const dirtyFields = withDirty(get().dirtyFields, "desiredRoles");
    set({ data: newData, needsSync: true, dirtyFields });
    persistDirtyFields(dirtyFields);

    try {
      await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(newData));
    } catch (error) {
      console.warn("Failed to save desired roles data:", error);
    }

    queueSync();
  },

  updateInsights: async (insights) => {
    const newData = { ...get().data };
    newData.insights = insights;
    const dirtyFields = withDirty(get().dirtyFields, "insights");
    set({ data: newData, needsSync: true, dirtyFields });
    persistDirtyFields(dirtyFields);

    try {
      await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(newData));
    } catch (error) {
      console.warn("Failed to save autofill data:", error);
    }

    queueSync();
  },

  updateResumeUrl: async (url) => {
    const newData = { ...get().data };
    newData.resumeUrl = url;
    set({ data: newData, needsSync: true });

    try {
      await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(newData));
    } catch (error) {
      console.warn("Failed to save autofill data:", error);
    }

    queueSync();
  },

  updateCertifications: async (certifications) => {
    const newData = { ...get().data };
    newData.certifications = certifications;
    const dirtyFields = withDirty(get().dirtyFields, "certifications");
    set({ data: newData, needsSync: true, dirtyFields });
    persistDirtyFields(dirtyFields);

    try {
      await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(newData));
    } catch (error) {
      console.warn("Failed to save certifications data:", error);
    }

    queueSync();
  },

  updateLanguages: async (languages) => {
    const newData = { ...get().data };
    newData.languages = languages;
    const dirtyFields = withDirty(get().dirtyFields, "languages");
    set({ data: newData, needsSync: true, dirtyFields });
    persistDirtyFields(dirtyFields);

    try {
      await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(newData));
    } catch (error) {
      console.warn("Failed to save languages data:", error);
    }

    queueSync();
  },

  updateAchievements: async (achievements) => {
    const newData = { ...get().data };
    newData.achievements = achievements;
    const dirtyFields = withDirty(get().dirtyFields, "achievements");
    set({ data: newData, needsSync: true, dirtyFields });
    persistDirtyFields(dirtyFields);

    try {
      await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(newData));
    } catch (error) {
      console.warn("Failed to save achievements data:", error);
    }

    queueSync();
  },

  updateNotificationPreferences: async (updates) => {
    // The whole set is sent, so it has to start from the saved one: from an
    // unloaded profile, one switch turned every other choice back on.
    const session = dataSession;
    if (!get().isLoaded) {
      const loaded = await get().ensureLoaded();
      if (session !== dataSession) return;
      if (!loaded) throw new Error("Profile not loaded");
    }
    const prev = get().data.notificationPreferences || {};
    const merged: NotificationPreferences = { ...prev, ...updates };

    // Optimistic local update
    const newData = { ...get().data, notificationPreferences: merged };
    set({ data: newData, notificationPreferencesPending: get().notificationPreferencesPending + 1 });

    try {
      await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(newData));
    } catch (error) {
      console.warn(
        "Failed to persist notification preferences locally:",
        error,
      );
    }

    // Wait for any earlier toggle's own PATCH to fully settle before
    // sending this one — see notificationPrefsQueue's doc comment. `merged`
    // above was already computed from current state, so it's still correct
    // by the time this call's turn comes up; nothing here needs redoing.
    const previousInQueue = notificationPrefsQueue;
    let releaseQueue!: () => void;
    notificationPrefsQueue = new Promise((resolve) => {
      releaseQueue = resolve;
    });
    await previousInQueue;

    // Direct, targeted PATCH — do NOT go through the full-profile sync queue.
    try {
      const { updateUserProfile } = await import("../lib/api");
      await updateUserProfile({ notification_preferences: merged });
    } catch (error) {
      console.warn("Failed to save notification preferences:", error);
      // Roll back on failure so the UI doesn't show a state the backend
      // didn't accept — but ONLY the keys THIS call touched. Restoring the
      // whole pre-call snapshot would clobber any other toggle the user
      // flipped while this request was in flight.
      const current = get().data.notificationPreferences || {};
      const restored = { ...current };
      for (const key of Object.keys(
        updates,
      ) as (keyof NotificationPreferences)[]) {
        if (key in prev) restored[key] = prev[key];
        else delete restored[key];
      }
      const rolledBack = {
        ...get().data,
        notificationPreferences: restored,
      };
      set({ data: rolledBack });
      try {
        await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(rolledBack));
      } catch {}
      throw error;
    } finally {
      set({
        notificationPreferencesPending: Math.max(
          0,
          get().notificationPreferencesPending - 1,
        ),
      });
      releaseQueue();
    }
  },

  loadFromProfile: async (profileData) => {
    const autofillData: AutofillData = {
      personal: {
        firstName: profileData.firstName || "",
        lastName: profileData.lastName || "",
        fullName:
          `${profileData.firstName || ""} ${profileData.lastName || ""}`.trim(),
        email: profileData.email || "",
        phone: profileData.phone || "",
        portfolio: profileData.portfolio || "",
        // Signup payloads never carry a photo (it's uploaded separately,
        // after registration) — carry the store's existing value through
        // this whole-object set() instead of dropping the key. Omitting
        // it wiped any already-saved photo; only questionnaire call
        // ordering (seed first, photo upload after) masked that.
        profileImage: get().data.personal.profileImage,
        workEmail: profileData.profileData?.workEmail || "",
        address: {
          street: profileData.address?.street || "",
          city: profileData.address?.city || "",
          state: profileData.address?.state || "",
          zip: profileData.address?.zip || "",
          country: profileData.address?.country || "USA",
        },
      },
      professional: {
        title:
          profileData.jobTitle ||
          profileData.profileData?.jobTitle ||
          profileData.profileData?.seekingPosition ||
          "",
        company: profileData.company || profileData.profileData?.company || "",
        currentRole: profileData.profileData?.currentRole || "",
        yearsExperience: profileData.yearsExperience || "",
        summary: profileData.bio || "",
        desiredSalary: profileData.desiredSalary || "",
        availableStartDate: profileData.availableStartDate || "",
        targetIndustry: profileData.profileData?.targetIndustry || "",
        seekingPosition: profileData.profileData?.seekingPosition || "",
        experiences: profileData.experiences || [],
        yearsAtCompany: profileData.profileData?.yearsAtCompany || "",
      },
      education: {
        degree: profileData.education?.degree || "",
        major: profileData.education?.major || "",
        university: profileData.education?.university || "",
        graduationYear: profileData.education?.graduationYear || "",
        gpa: profileData.education?.gpa || "",
        entries: profileData.education?.entries || [],
      },
      preferences: {
        workAuthorization:
          profileData.workAuthorization || "Authorized to work in US",
        willingToRelocate: profileData.willingToRelocate || "Yes",
        requiresSponsorship: profileData.requiresSponsorship || "No",
        securityClearance: profileData.securityClearance || "None",
      },
      demographics: {
        gender: profileData.demographics?.gender || "",
        ethnicity: profileData.demographics?.ethnicity || "",
        veteran: profileData.demographics?.veteran || "",
        disability: profileData.demographics?.disability || "",
      },
      skills: profileData.profileData?.skills || [],
      insights: profileData.profileData?.insights || [],
      workPreferences: profileData.profileData?.workPreferences || [],
      desiredRoles: profileData.profileData?.seekingPosition
        ? [profileData.profileData.seekingPosition]
        : profileData.profileData?.desiredRoles || [],
      resumeUrl: profileData.profileData?.resumeUrl || null,
      certifications: profileData.certifications || [],
      languages: profileData.languages || [],
      achievements: profileData.achievements || "",
      sponsorCompanies: profileData.sponsorCompanies || [],
      notificationPreferences: profileData.notificationPreferences || {},
    };

    set({ data: autofillData, isLoaded: true, loadError: null });

    const session = dataSession;
    try {
      await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(autofillData));
      if (session === dataSession) await persistLoaded();
    } catch (error) {
      console.warn("Failed to save autofill data:", error);
    }
  },

  syncToBackend: async () => {
    const { isSyncing, dirtyFields } = get();

    if (isSyncing || dirtyFields.size === 0) return;

    const session = dataSession;

    set({ isSyncing: true });

    const run = async () => {
      // Load first — see isLoaded. The load merges the waiting edits into
      // the real profile; without one they stay queued for the next try.
      if (!get().isLoaded) {
        const loaded = await get().ensureLoaded();
        if (session !== dataSession) return;
        if (!loaded) {
          set({ syncError: "offline", needsSync: true, isSyncing: false });
          return;
        }
      }

      // Snapshot exactly what we're about to send. Only dirty fields are
      // included, and they're sent in full (including now-empty arrays/
      // strings) — this is what makes a cleared field actually clear
      // server-side instead of being silently dropped by a truthy guard.
      const fieldsToSync = new Set(get().dirtyFields);
      const dataSnapshot = get().data;
      try {
        const { authApi } = await import("../lib/auth-api");
        await authApi.updateProfile(dataSnapshot, fieldsToSync);
        if (session !== dataSession) return; // signed out meanwhile
        saveCount += 1;
        for (const field of fieldsToSync) savedAt.set(field, saveCount);

        // Only clear a field's dirty flag if it still holds the exact value
        // we just sent — if the user edited it again while this request was
        // in flight, markDirty already re-added it (or it was never removed),
        // and it'll go out on the next sync with the newer value instead of
        // being lost.
        const current = get().data;
        const remainingDirty = new Set(
          [...get().dirtyFields].filter(
            (field) =>
              !fieldsToSync.has(field) ||
              JSON.stringify(current[field as keyof AutofillData]) !==
                JSON.stringify(dataSnapshot[field as keyof AutofillData]),
          ),
        );
        set({
          lastSyncedAt: new Date(),
          syncError: null,
          dirtyFields: remainingDirty,
          needsSync: remainingDirty.size > 0,
          syncFailureCount: 0,
        });
        persistDirtyFields(remainingDirty);
        persistSyncFailureCount(0);
        // Edited while the request was out: its own debounce may have fired
        // into the isSyncing guard and been dropped, so send it now.
        if (remainingDirty.size > 0) queueSync();
      } catch (error) {
        if (session !== dataSession) return;
        console.warn("Failed to sync profile to backend:", error);
        const errorMessage = error instanceof Error ? error.message : "";
        // Anything newly edited during the failed request still gets its try.
        if ([...get().dirtyFields].some((field) => !fieldsToSync.has(field))) {
          queueSync();
        }

        if (isConnectionError(error)) {
          // A connectivity gap isn't evidence of a stuck/broken sync — leave
          // syncFailureCount untouched so an extended period offline can't by
          // itself trip the abandon-local-edits threshold below and risk
          // discarding a real pending edit the moment the network returns.
          set({ syncError: "offline", needsSync: true });
        } else {
          // A non-network failure (e.g. the backend rejecting the payload)
          // means retrying won't help on its own — count it, so a run of
          // these eventually trips fetchFromBackend's abandon-stuck-dirty-
          // fields safety net instead of masking real backend data forever.
          const syncFailureCount = get().syncFailureCount + 1;
          set({ syncError: errorMessage || "Sync failed", syncFailureCount });
          persistSyncFailureCount(syncFailureCount);
          // Data-loss adjacent (the blank-name incident came from this exact
          // path) — report which field GROUPS failed, never their values.
          try {
            Sentry.captureException(error, {
              tags: { flow: "profile_sync" },
              extra: {
                dirty_fields: [...fieldsToSync],
                consecutive_failures: syncFailureCount,
              },
            });
          } catch {
            // Observability never blocks the sync path.
          }
        }
        // dirtyFields is left untouched on failure — nothing was confirmed
        // synced, so the next debounced/flushed attempt retries all of it.
      } finally {
        if (session === dataSession) set({ isSyncing: false });
      }
    };
    const current = run();
    inFlightSync = current;
    await current;
    if (inFlightSync === current) inFlightSync = null;
  },

  flushSyncNow: async () => {
    if (syncTimeout) {
      clearTimeout(syncTimeout);
      syncTimeout = null;
    }
    // Let a running sync finish first, so the caller learns how its own
    // edit went (saved, or syncError) instead of "still saving".
    if (inFlightSync) await inFlightSync;
    if (get().dirtyFields.size > 0) {
      await get().syncToBackend();
    }
  },

  ensureLoaded: async () => {
    if (get().isLoaded) return true;
    // The one already out (launch starts it) will do.
    await (inFlightLoad ?? get().fetchFromBackend());
    return get().isLoaded;
  },

  fetchFromBackend: async () => {
    const session = dataSession;
    const savesAtStart = saveCount;
    let settle!: () => void;
    const thisLoad = new Promise<void>((resolve) => {
      settle = resolve;
    });
    inFlightLoad = thisLoad;
    if (get().loadError) set({ loadError: null }); // trying again
    try {
      const { authApi } = await import("../lib/auth-api");
      const { useOnboardingStore } = await import("./useOnboardingStore");
      const { useAuthStore } = await import("./useAuthStore");
      const roleAtStart = useAuthStore.getState().role;
      const profile = await authApi.getProfile();
      // Signed out (or switched side) while this was loading: it belongs to
      // the previous session, and must not fill the next one's profile.
      if (session !== dataSession) return;

      // Which side this fetch is for. An account that holds both sides
      // (docs/DUAL_SIDES.md) reads the ACTIVE one from the auth store —
      // the response then carries both role sub-objects and IS_SPONSOR
      // can't choose between them. Everyone else: the backend flag.
      // Dynamic imports for the same cycle reason as authApi above.
      const { isRole, parseRoles, roleToUserType } = await import(
        "../lib/sides"
      );
      // Null when the server says no role has been picked yet: an Apple or
      // Google sign-up is signed in before it has one. IS_SPONSOR is false
      // for those too, and reading that as "Applicant" gave every Google
      // sponsor a job-search side they don't have.
      const backendRole: Role | null = isRole(profile.ROLE_TYPE)
        ? profile.ROLE_TYPE
        : profile.ROLE_TYPE === null && !profile.IS_SPONSOR
          ? null
          : profile.IS_SPONSOR
            ? "Sponsor"
            : "Applicant";
      // The sides the server says the account holds. A backend that
      // predates dual sides sends no list, and then the locally-known
      // sides stand (a development preview keeps its second side there).
      const serverRoles = parseRoles(profile.ROLES);
      if (Array.isArray(profile.ROLES)) {
        const { useSideSwitchStore } = await import("../lib/switchSide");
        useSideSwitchStore.setState({ serverSupportsSides: true });
      }
      if (serverRoles.length > 0) {
        await useAuthStore.getState().setRoles(serverRoles);
      } else if (
        !Array.isArray(profile.ROLES) &&
        !DUAL_SIDES_PREVIEW &&
        isRole(profile.ROLE_TYPE) &&
        useAuthStore.getState().roles.some((r) => r !== profile.ROLE_TYPE)
      ) {
        // A server without dual sides holds exactly one role per account.
        // Drops the extra side earlier versions stored on some phones.
        await useAuthStore.getState().setRoles([profile.ROLE_TYPE]);
      } else if (
        backendRole === null &&
        roleAtStart &&
        useAuthStore.getState().role === roleAtStart
      ) {
        // Same clean-up for an account that never picked a role: the stored
        // one was a guess. app/_layout sends them to the role picker.
        await useAuthStore.getState().clearRole();
      }
      // Self-heal a missing auth role from the backend flag. SSO accounts
      // created before setRole existed (and any future path that lands
      // here role-less) otherwise stay role-less forever, and the tabs
      // shell keeps guessing from URL params.
      if (!useAuthStore.getState().role && backendRole) {
        await useAuthStore.getState().setRole(backendRole);
      }
      const activeRole = useAuthStore.getState().role ?? backendRole;
      // No role yet: keep whatever side they've picked on the way through
      // sign-up.
      const userType = activeRole
        ? roleToUserType(activeRole)
        : (useOnboardingStore.getState().userType ?? "applicant");
      if (activeRole) useOnboardingStore.getState().setUserType(userType);
      if (session !== dataSession) return;
      set({ userId: profile.USER_ID ?? null });

      // Preserve all locally-stored data so fields not returned by the backend
      // (insights, skills, address details, portfolio, etc.) are not wiped.
      const existing = get().data;

      // Helper: parse PostgreSQL JSONB columns that may arrive as JSON strings
      // (pg_utils.py casts JSONB → TEXT for backwards compatibility — PR #25)
      const parseVariant = <T>(v: string | T[] | null | undefined): T[] => {
        if (!v) return [];
        if (typeof v === "string") {
          try {
            const parsed = JSON.parse(v);
            return Array.isArray(parsed) ? parsed : [];
          } catch {
            return [];
          }
        }
        return Array.isArray(v) ? v : [];
      };

      // Skills: prefer backend value if present, fall back to local
      // With both role sub-objects present (a dual-sides account), only the
      // active side's values count — one side's skills and answers must
      // never show up on the other.
      const ownProfile =
        userType === "sponsor" ? profile.sponsor_profile : profile.applicant_profile;
      const dualProfile = !!profile.applicant_profile && !!profile.sponsor_profile;
      const backendSkills: string[] = parseVariant(
        dualProfile
          ? ownProfile?.SKILLS
          : profile.applicant_profile?.SKILLS || profile.sponsor_profile?.SKILLS,
      );
      const mergedSkills =
        backendSkills.length > 0 ? backendSkills : existing.skills;

      // Backend contract: insight rows carry both question and answer; the
      // cast asserts that (same runtime as the previously-untyped parse).
      const backendInsights = parseVariant(
        dualProfile
          ? ownProfile?.INSIGHTS
          : profile.applicant_profile?.INSIGHTS ||
              profile.sponsor_profile?.INSIGHTS,
      ) as { question: string; answer: string }[];
      const mergedInsights =
        backendInsights.length > 0 ? backendInsights : existing.insights;

      const backendExperiences = parseVariant<object>(
        profile.applicant_profile?.PROFESSIONAL_EXPERIENCES,
      );
      const backendEducationEntries = parseVariant<object>(
        profile.applicant_profile?.EDUCATION_ENTRIES,
      );
      const backendCertifications = parseVariant<{
        name: string;
        organization: string;
        year: string;
      }>(profile.applicant_profile?.CERTIFICATIONS);
      const backendLanguages = parseVariant<{
        language: string;
        proficiency: string;
      }>(profile.applicant_profile?.LANGUAGES);
      const backendAchievements: string =
        profile.applicant_profile?.ACHIEVEMENTS || profile.ACHIEVEMENTS || "";

      // The résumé reader stores other key names and one combined "dates"
      // string (utils/profileEntries). Only our own keys are kept: a
      // leftover `dates` would refill a start date the user cleared.
      const mapExperience = (raw: object, idx: number): ProfessionalExperience => {
        const e = normalizeExperience(raw);
        return {
          id: e.id || `exp-${idx}`,
          jobTitle: e.jobTitle,
          company: e.company,
          startDate: e.startDate,
          endDate: e.endDate,
          current: e.current,
          description: e.description,
        };
      };
      const mapEducation = (raw: object, idx: number): EducationEntry => {
        const e = normalizeEducation(raw);
        return {
          id: e.id || `edu-${idx}`,
          degree: e.degree,
          major: e.major,
          university: e.university,
          graduationYear: e.graduationYear,
          gpa: e.gpa,
        };
      };

      const autofillData: AutofillData = {
        personal: {
          firstName: profile.FIRST_NAME || existing.personal.firstName,
          lastName: profile.LAST_NAME || existing.personal.lastName,
          fullName:
            profile.FIRST_NAME && profile.LAST_NAME
              ? `${profile.FIRST_NAME} ${profile.LAST_NAME}`
              : existing.personal.fullName,
          email: profile.EMAIL || existing.personal.email,
          phone: profile.PHONE_NUMBER || existing.personal.phone,
          portfolio: profile.PORTFOLIO_URL || existing.personal.portfolio,
          profileImage: profile.PHOTO_URL || existing.personal.profileImage,
          workEmail:
            profile.sponsor_profile?.WORK_EMAIL ||
            existing.personal.workEmail ||
            "",
          address: {
            street: profile.STREET || existing.personal.address?.street || "",
            city:
              profile.LOCATION?.split(",")[0]?.trim() ||
              existing.personal.address?.city ||
              "",
            state:
              profile.LOCATION?.split(",")[1]?.trim() ||
              existing.personal.address?.state ||
              "",
            zip: profile.ZIP || existing.personal.address?.zip || "",
            country:
              profile.COUNTRY || existing.personal.address?.country || "",
          },
        },
        professional: {
          // Use the actual job title fields — ROLE_TYPE is "Applicant"/"Sponsor" enum, not a title
          title:
            userType === "sponsor"
              ? profile.sponsor_profile?.JOB_TITLE ||
                existing.professional.title
              : profile.applicant_profile?.CURRENT_ROLE ||
                existing.professional.title,
          // Company is returned in sponsor_profile.COMPANY
          company:
            profile.sponsor_profile?.COMPANY ||
            existing.professional.company ||
            "",
          currentRole:
            profile.applicant_profile?.CURRENT_ROLE ||
            existing.professional.currentRole,
          yearsExperience:
            profile.applicant_profile?.YEARS_EXPERIENCE ||
            existing.professional.yearsExperience,
          // BIO is saved via PATCH but not yet returned by GET /api/profile/.
          // Falls back to existing local value; will auto-populate once backend
          // starts returning the field (docs/BACKEND_CHANGES_NEEDED.md §B).
          // A two-sided account reads the active side's own bio (never
          // the other side's); everyone else, the shared one.
          summary:
            (dualProfile ? ownProfile?.BIO : profile.BIO) ||
            (dualProfile ? "" : existing.professional.summary),
          desiredSalary: existing.professional.desiredSalary,
          availableStartDate: existing.professional.availableStartDate,
          targetIndustry:
            profile.applicant_profile?.INDUSTRY ||
            existing.professional.targetIndustry,
          seekingPosition: existing.professional.seekingPosition,
          experiences:
            backendExperiences.length > 0
              ? backendExperiences.map(mapExperience)
              : existing.professional.experiences,
          yearsAtCompany:
            profile.sponsor_profile?.DURATION ??
            existing.professional.yearsAtCompany ??
            "",
        },
        education: {
          ...existing.education,
          entries:
            backendEducationEntries.length > 0
              ? backendEducationEntries.map(mapEducation)
              : existing.education.entries,
        },
        preferences: existing.preferences,
        demographics: existing.demographics,
        skills: mergedSkills,
        insights: mergedInsights,
        workPreferences:
          parseVariant(profile.applicant_profile?.WORK_PREFERENCES).length > 0
            ? parseVariant(profile.applicant_profile?.WORK_PREFERENCES)
            : existing.workPreferences || [],
        desiredRoles: (() => {
          const desired = parseVariant<string>(
            profile.applicant_profile?.DESIRED_ROLES,
          );
          if (desired.length > 0) return desired;
          // Sign-up stores the answer in POSITIONS only.
          const positions = parseVariant<string>(
            profile.applicant_profile?.POSITIONS,
          );
          return positions.length > 0 ? positions : existing.desiredRoles || [];
        })(),
        // resumeUrl is not returned by GET /api/profile/ — preserve local value
        resumeUrl: existing.resumeUrl,
        certifications:
          backendCertifications.length > 0
            ? backendCertifications
            : existing.certifications,
        languages:
          backendLanguages.length > 0 ? backendLanguages : existing.languages,
        achievements: backendAchievements || existing.achievements,
        sponsorCompanies: (() => {
          const fromBackend = parseVariant(
            profile.sponsor_profile?.COMPANIES_CAN_REFER_TO,
          );
          if (fromBackend.length > 0) return fromBackend;
          if (existing.sponsorCompanies.length > 0)
            return existing.sponsorCompanies;
          // Seed with their own company if COMPANIES_CAN_REFER_TO is null
          const ownCompany = profile.sponsor_profile?.COMPANY;
          return ownCompany ? [ownCompany] : [];
        })(),
        notificationPreferences: (() => {
          // Backend parses JSON in services/profiles.py:34 but may still return
          // a string in older responses — accept both shapes.
          const raw = profile.NOTIFICATION_PREFERENCES;
          if (!raw) return existing.notificationPreferences || {};
          if (typeof raw === "string") {
            try {
              return JSON.parse(raw);
            } catch {
              return existing.notificationPreferences || {};
            }
          }
          return raw;
        })(),
      };

      // Local edits still pending sync must win over whatever the backend
      // just returned — otherwise a fetch racing an in-flight (or not-yet-
      // debounced) edit would overwrite it with stale server state, and a
      // fetch racing a field the user just CLEARED would resurrect the old
      // value the moment the backend caught up (the merge logic above
      // already prefers non-empty backend data, which is exactly backwards
      // for a field mid-deletion). Fields with no pending edit are left as
      // the normal backend-preferred merge computed above.
      //
      // Fail-safe: if syncToBackend has failed MAX_SYNC_FAILURES_BEFORE_-
      // ABANDONING times in a row for a non-network reason, that "local
      // wins" protection is abandoned instead — a dirty flag stuck because
      // the backend keeps rejecting the payload (not just a bad
      // connection) would otherwise mask real backend data (e.g. a
      // correctly-set name) forever, since it never clears on its own.
      // Past the threshold, this fetch is treated as the authority and the
      // stuck flags are dropped so future edits aren't shadowed either.
      const syncFailureCount = get().syncFailureCount;
      const abandoningStuckEdits =
        syncFailureCount >= MAX_SYNC_FAILURES_BEFORE_ABANDONING;
      const dirtyFields = abandoningStuckEdits
        ? new Set<SyncableField>()
        : get().dirtyFields;
      if (abandoningStuckEdits && get().dirtyFields.size > 0) {
        console.warn(
          `[useUserProfileStore] Sync has failed ${syncFailureCount} times in a row — abandoning ${get().dirtyFields.size} stuck dirty field(s) so the backend's data isn't masked forever.`,
        );
        set({ dirtyFields: new Set<SyncableField>(), syncFailureCount: 0 });
        persistDirtyFields(new Set<SyncableField>());
        persistSyncFailureCount(0);
      }
      const wasLoaded = get().isLoaded;
      // Also a group saved while this was loading: the answer may be from
      // before that save, so what's on screen is newer.
      const keepLocal = new Set(dirtyFields);
      for (const [field, at] of savedAt) {
        if (at > savesAtStart) keepLocal.add(field);
      }
      for (const field of keepLocal) {
        Object.assign(autofillData, {
          [field]: wasLoaded
            ? existing[field]
            : wholeLists.has(field)
              ? existing[field]
            : // Typed before the profile was here: lay just those changes
              // over the real one instead of replacing it.
              mergeUnseenEdits(
                unloadedBase[field],
                existing[field],
                autofillData[field],
              ),
        });
      }
      if (!wasLoaded && dirtyFields.has("personal")) {
        const { firstName, lastName, email } = autofillData.personal;
        autofillData.personal = {
          ...autofillData.personal,
          fullName: `${firstName} ${lastName}`.trim(),
          email: profile.EMAIL || email, // seeded at sign-in, not an edit
        };
      }
      // notificationPreferences isn't a SyncableField (see its own doc
      // comment) so it isn't covered by the dirtyFields checks above —
      // this is its equivalent protection against a concurrent fetch.
      if (get().notificationPreferencesPending > 0)
        autofillData.notificationPreferences = existing.notificationPreferences;

      // An answer without the side's own row isn't the whole profile, and
      // saving over it would send blanks for whatever is really there.
      const isLoaded = wasLoaded || !activeRole || !!ownProfile;
      set({
        data: autofillData,
        isLoaded,
        loadError: isLoaded ? null : "failed",
        lastSyncedAt: new Date(),
      });
      // What was waiting for this.
      if (isLoaded && !wasLoaded && dirtyFields.size > 0) queueSync();

      // Update work email verification status. Backend now ships this field
      // (PR #42 — `sponsor_profiles.work_email_verified`), so read it
      // verbatim — strictly `=== true` to avoid passing unverified sponsors
      // through. Applicants don't have a sponsor_profile, so the value is
      // undefined for them; defaulting to false there is harmless because
      // the HomeView gate only checks this flag for sponsors.
      const workEmailVerifiedRaw = profile.sponsor_profile?.WORK_EMAIL_VERIFIED;
      const isVerified = workEmailVerifiedRaw === true;
      set({ workEmailVerified: isVerified });

      // Clear pendingWorkEmail only when the backend has confirmed the same
      // address — otherwise keep it so the modal continues to reflect the
      // user's last submitted address. If the user updated to "B" but the
      // backend still shows verified "A", we should keep "B" pending.
      const backendWorkEmail =
        (profile.sponsor_profile?.WORK_EMAIL as string | undefined) || "";
      const { pendingWorkEmail } = get();
      if (
        pendingWorkEmail &&
        isVerified &&
        backendWorkEmail.toLowerCase() === pendingWorkEmail.toLowerCase()
      ) {
        set({ pendingWorkEmail: null });
        try {
          await AsyncStorage.removeItem(PENDING_WORK_EMAIL_KEY);
        } catch (error) {
          console.warn("Failed to clear pending work email:", error);
        }
      }

      try {
        if (session !== dataSession) return;
        await AsyncStorage.setItem(STORAGE_KEY, JSON.stringify(autofillData));
        if (isLoaded && session === dataSession) await persistLoaded();
      } catch (error) {
        console.warn("Failed to save fetched profile locally:", error);
      }
    } catch (error) {
      if (session !== dataSession) return;
      console.warn("Couldn't load the profile, keeping what's saved:", error);
      if (!get().isLoaded) {
        set({ loadError: isConnectionError(error) ? "offline" : "failed" });
      }
    } finally {
      if (inFlightLoad === thisLoad) inFlightLoad = null;
      settle();
    }
  },

  loadFromStorage: async () => {
    try {
      const [
        stored,
        storedLoaded,
        storedPending,
        storedDirty,
        storedFailureCount,
      ] = await Promise.all([
        AsyncStorage.getItem(STORAGE_KEY),
        AsyncStorage.getItem(LOADED_KEY),
        AsyncStorage.getItem(PENDING_WORK_EMAIL_KEY),
        AsyncStorage.getItem(DIRTY_FIELDS_KEY),
        AsyncStorage.getItem(SYNC_FAILURE_COUNT_KEY),
      ]);
      const patch: Partial<{
        data: AutofillData;
        isLoaded: boolean;
        pendingWorkEmail: string | null;
        dirtyFields: Set<SyncableField>;
        needsSync: boolean;
        syncFailureCount: number;
      }> = {};
      if (stored) {
        patch.data = withProfileDefaults(JSON.parse(stored));
        patch.isLoaded = storedLoaded === "1";
      }
      if (storedPending) {
        patch.pendingWorkEmail = storedPending;
      }
      // A non-empty dirty-fields set here means the app was killed before a
      // debounced sync fired (or while one was in flight) — retry it once
      // auth is ready rather than losing the edit silently. See _layout.tsx,
      // which calls flushSyncNow() once accessToken is available.
      if (storedDirty) {
        try {
          const fields: SyncableField[] = JSON.parse(storedDirty);
          if (Array.isArray(fields) && fields.length > 0) {
            patch.dirtyFields = new Set(fields);
            patch.needsSync = true;
          }
        } catch {
          // Malformed — ignore, nothing to retry.
        }
      }
      // Restored so a run of non-network sync failures across app restarts
      // still reaches MAX_SYNC_FAILURES_BEFORE_ABANDONING instead of
      // resetting to 0 on every relaunch and never tripping the safety net.
      if (storedFailureCount) {
        const count = Number(storedFailureCount);
        if (Number.isFinite(count) && count > 0) {
          patch.syncFailureCount = count;
        }
      }
      if (patch.data && !patch.isLoaded) {
        // Saved by a version that didn't note whether it was ever loaded.
        // Edits made from here on are changes to it; ones already waiting
        // can't be told from what was there, so they're compared to blank.
        unloadedBase = { ...patch.data };
        for (const field of patch.dirtyFields ?? []) {
          Object.assign(unloadedBase, { [field]: defaultData[field] });
        }
        // With a name it had been loaded (sign-in alone saves none), so a
        // waiting list is the whole list: merging would bring back what was
        // removed from it and double what was renamed.
        if (patch.data.personal.firstName && !patch.dirtyFields?.has("personal")) {
          wholeLists = new Set(
            [...(patch.dirtyFields ?? [])].filter((f) => Array.isArray(patch.data![f])),
          );
        }
      }
      if (Object.keys(patch).length > 0) {
        set(patch);
      }
    } catch (error) {
      console.warn("Failed to load autofill data:", error);
    }
  },

  clearData: async () => {
    // State first, storage after: a caller that doesn't wait (the tabs
    // shell's teardown) must not reset a profile loaded in between.
    dataSession += 1;
    inFlightSync = null;
    inFlightLoad = null;
    unloadedBase = defaultData;
    wholeLists = new Set();
    savedAt.clear();
    if (syncTimeout) {
      clearTimeout(syncTimeout);
      syncTimeout = null;
    }
    set({
      data: defaultData,
      isLoaded: false,
      loadError: null,
      isSyncing: false,
      lastSyncedAt: null,
      syncError: null,
      needsSync: false,
      dirtyFields: new Set<SyncableField>(),
      syncFailureCount: 0,
      workEmailVerified: false,
      pendingWorkEmail: null,
      userId: null,
    });
    try {
      await Promise.all([
        AsyncStorage.removeItem(STORAGE_KEY),
        AsyncStorage.removeItem(LOADED_KEY),
        AsyncStorage.removeItem(PENDING_WORK_EMAIL_KEY),
        AsyncStorage.removeItem(DIRTY_FIELDS_KEY),
        AsyncStorage.removeItem(SYNC_FAILURE_COUNT_KEY),
      ]);
    } catch (error) {
      console.warn("Failed to clear autofill data:", error);
    }
  },
}));

/**
 * Serializes updateNotificationPreferences' network calls so two rapid
 * toggles can never have their PATCH requests race each other over the
 * network and apply out of order server-side. The endpoint takes a full
 * replace snapshot, not a delta merge, so if an earlier toggle's (now
 * stale) request happened to land AFTER a later one's, it would silently
 * overwrite the later toggle with old data — with both requests reporting
 * "success" on the client, since each one's OWN PATCH did succeed. Chaining
 * every call onto this promise guarantees at most one such request is ever
 * in flight, so they can only ever apply in the order they were made — and
 * since each call computes its snapshot from CURRENT local state (already
 * reflecting every earlier queued call's optimistic update), that's
 * sufficient: no need to recompute anything once it's a given call's turn.
 */
let notificationPrefsQueue: Promise<void> = Promise.resolve();

/**
 * Debounced sync helper
 * Waits 2 seconds after last edit before syncing to backend
 */
let syncTimeout: ReturnType<typeof setTimeout> | null = null;

/** The running syncToBackend, if any — see flushSyncNow. */
let inFlightSync: Promise<void> | null = null;

/** The running fetchFromBackend, if any — see ensureLoaded. */
let inFlightLoad: Promise<void> | null = null;

/** What an unloaded profile held before anyone typed in it. */
let unloadedBase: AutofillData = defaultData;

/** Waiting lists that replace the server's instead of joining it. */
let wholeLists: ReadonlySet<SyncableField> = new Set();

/** When each group last saved, counted in saves, so a fetch that started
 * before one doesn't put the old value back. */
let saveCount = 0;
const savedAt = new Map<SyncableField, number>();

/** Bumped by clearData. A request that started under an older number
 * belongs to a session that has ended, and its result is dropped. */
let dataSession = 0;

/** Never reached the server (offline, dropped, timed out), as opposed to the
 * server refusing the edit. */
const isConnectionError = (error: unknown): boolean =>
  error instanceof Error &&
  (error.name === "NetworkError" ||
    error.name === "AbortError" ||
    /network|offline/i.test(error.message));

const queueSync = () => {
  if (syncTimeout) {
    clearTimeout(syncTimeout);
  }

  syncTimeout = setTimeout(async () => {
    await useUserProfileStore.getState().syncToBackend();
  }, 2000);
};

// Flush any pending debounced sync the instant the app leaves the
// foreground. Without this, an edit made just before backgrounding (e.g.
// the user edits a field then immediately swipes the app away) sat in the
// 2s debounce window and was lost — the local cache showed the edit, but
// the backend never heard about it, and nothing retried since `needsSync`
// wasn't persisted (see loadFromStorage for the launch-time counterpart).
AppState.addEventListener("change", (status) => {
  const store = useUserProfileStore.getState();
  if (status !== "active") {
    store.flushSyncNow();
  } else if (store.loadError) {
    // Back with a profile that never loaded: try again.
    store.ensureLoaded();
  }
});
