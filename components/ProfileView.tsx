import * as ImagePicker from "expo-image-picker";
import { HeaderPill, PageHeader } from "@/components/ui/PageHeader";
import { useRouter } from "expo-router";
import { useQueryClient } from "@tanstack/react-query";
import {
    AlertCircle,
    Bell,
    Camera,
    Check,
    CheckCircle2,
    ChevronRight,
    Eye,
    FileText,
    ImageIcon,
    Lock,
    LogOut,
    Mail,
    RefreshCw,
    User,
    UserPlus,
    Star,
    Trash2,
    Upload,
    X,
} from "@/components/ui/icons";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { PremiumSheet } from "@/components/premium/PremiumSheet";
import {
    ActivityIndicator,
    Alert,
    ScrollView,
    StyleSheet,
    Switch,
    Text,
    TextInput,
    TouchableOpacity,
    View,
} from "react-native";
import Animated, { FadeInUp } from "react-native-reanimated";
import {
  DUAL_SIDES_ENABLED,
  DUAL_SIDES_PREVIEW,
  PREMIUM_ENABLED,
} from "@/constants/config";
import { AccountSideCard } from "@/components/sides/AccountSideCard";
import { switchSide, useSideSwitchStore } from "@/lib/switchSide";
import {
    resetUser,
    trackAccountDeleted,
    trackLogout,
    trackProfileEditOpened,
  trackSupportOpened,
    trackProfileFieldUpdated,
    trackProfilePhotoUploaded,
} from "@/lib/analytics/mixpanel";
import { clearPerUserDeviceState } from "@/lib/sessionTeardown";
import { requestCamera } from "@/lib/cameraPermission";
import { signOutOnServer } from "@/lib/signOutOnServer";
import { updateGeneralProfile, uploadProfileImage } from "@/lib/api";
import { currentAuthSession, useAuthStore } from "@/stores/useAuthStore";
import { useJobsStore } from "@/stores/useJobsStore";
import { ProfilePreview } from "@/components/profile/ProfilePreview";
import { useOnboardingStore } from "@/stores/useOnboardingStore";
import { shareInvite } from "@/lib/invite";
import { contactSupport } from "@/lib/support";
import { SUPPORT_EMAIL } from "@/constants/config";
import { useSubscriptionStore } from "@/stores/useSubscriptionStore";
import { useToastStore } from "@/stores/useToastStore";
import {
    EducationEntry,
    ProfessionalExperience,
    SyncableField,
    useUserProfileStore,
} from "@/stores/useUserProfileStore";
import { logBreadcrumb, Sentry } from "@/lib/sentry";
import { validateProfileField } from "@/lib/validation";
import { checkProfileCompleteness } from "@/utils/profileCompletion";
import {
  filledEntries,
  isBlankEntry,
  keepBlankDrafts,
  normalizeCertification,
  normalizeLanguage,
} from "@/utils/profileEntries";
import {
  APPLICANT_PROMPT_CATEGORIES,
  APPLICANT_PROMPT_EXAMPLES,
  SPONSOR_PROMPT_CATEGORIES,
  SPONSOR_PROMPT_EXAMPLES,
} from "@/constants/prompts";
import { EditorScreen } from "./profile/EditorScreen";
import { LoadProblem } from "./profile/LoadProblem";
import { ProfileActionSheet } from "./profile/ProfileActionSheet";
import { PhotoFramingGuide } from "./profile/PhotoFramingGuide";
import { useResumePipeline } from "./profile/useResumePipeline";
import { EditProfileScreen } from "./profile/EditProfileScreen";
import { ProfileCardHero } from "./profile/ProfileCardHero";
import {
  ProfileNextStep,
  type NextStepAction,
  type NextStepKind,
} from "./profile/ProfileNextStep";
import { SoftGroup, SoftRow } from "./profile/SoftGroup";
import { ProfileSection, PromptItem, SectionGap, SectionItem } from "./profile/ProfileSections";
import {
  ageInWords,
  bioStarter,
  freshnessNudge,
  isoToMs,
  orderSteps,
  profileProgress,
  profileSteps,
  stepCopy,
  PROMPTS_NEEDED,
  type StepKey,
} from "./profile/profileSteps";
import {
  getProfileConfirmedAt,
  setProfileConfirmedAt,
} from "@/utils/profileFreshness";
import { NotificationsScreen } from "./profile/NotificationsScreen";
import { PrivacySecurityScreen } from "./profile/PrivacySecurityScreen";
import { ResumeScreen } from "./profile/ResumeScreen";
import { PromptsIntake } from "./ui/PromptsIntake";
import { normalizeLocation } from "@/utils/normalizeLocation";
import { contentColumn, hitSlopTo44 } from "@/lib/responsive";
import { Colors, Fonts, Glass } from "@/constants/theme";
import { PressableScale } from "@/components/ui/PressableScale";

interface ProfileViewProps {
  userType: "applicant" | "sponsor";
}

// Shared Switch coloring. Monochrome to match the app's black/white branding:
// ON = solid black track, OFF = a medium neutral gray. The previous OFF track
// (#E5E5E5) was so close to the white sheet that the white thumb vanished into
// it — especially on iOS, where the *resting* off color is driven by
// `ios_backgroundColor` (NOT `trackColor.false`), which wasn't set at all. The
// gray below frames the white thumb clearly while staying on-brand.
const SWITCH_COLORS = {
  trackColor: { false: Colors.faint, true: Colors.ink },
  thumbColor: Colors.paper,
  ios_backgroundColor: Colors.faint,
} as const;

interface ApplicantProfile {
  name: string;
  role: string;
  location: string;
  bio: string;
  expertiseLabel: string;
  expertise: string[];
  workPreferences: string[];
  desiredRoles: string[];
  achievements: string;
}

interface SponsorProfile {
  name: string;
  role: string;
  company: string;
  location: string;
  bio: string;
  expertiseLabel: string;
  expertise: string[];
}

interface ProfileInsight {
  question: string;
  answer: string;
}

const NO_STEPS: StepKey[] = [];

// "Not now" on the Profile tab's Up next step: lasts the session across tab
// switches (the tab unmounts on blur) and resets on the next launch.
// Kept with the account it was said on, so the next one starts fresh.
let snoozedThisSession: { uid: string | null; steps: StepKey[] } = {
  uid: null,
  steps: [],
};
function rememberSnoozes(next: typeof snoozedThisSession) {
  snoozedThisSession = next;
}

/** Until the photo sheet has finished closing. iOS won't present the camera
 * or library over a sheet that's still on its way out. */
const SHEET_CLOSE_MS = 450;

/** Longest logging out waits for edits that haven't saved yet. */
const LAST_SAVE_WAIT_MS = 5_000;
const sheetClosed = () =>
  new Promise<void>((resolve) => setTimeout(resolve, SHEET_CLOSE_MS));

export function ProfileView({ userType }: ProfileViewProps) {
  const router = useRouter();
  const queryClient = useQueryClient();

  // Store access - must come before any useMemo that depends on it
  const clearAuth = useAuthStore((state) => state.clearAuth);
  const authRole = useAuthStore((state) => state.role);
  const authRoles = useAuthStore((state) => state.roles);
  const serverSupportsSides = useSideSwitchStore(
    (state) => state.serverSupportsSides,
  );
  const resetJobsStore = useJobsStore((state) => state.reset);
  // Only filled once My Roles has loaded — the row stays neutral until then.
  const myJobs = useJobsStore((state) => state.myJobs);
  const clearOnboarding = useOnboardingStore((state) => state.clearProfile);
  const clearUserProfileData = useUserProfileStore((state) => state.clearData);
  const pendingWorkEmail = useUserProfileStore(
    (state) => state.pendingWorkEmail,
  );
  const rcReset = useSubscriptionStore((state) => state.reset);
  const isPremium = useSubscriptionStore((state) => state.isPremium);
  const [showPremiumSheet, setShowPremiumSheet] = useState(false);
  const presentCustomerCenter = useSubscriptionStore(
    (state) => state.presentCustomerCenter,
  );
  const restorePurchases = useSubscriptionStore(
    (state) => state.restorePurchases,
  );
  const [isTogglingPremium, setIsTogglingPremium] = useState(false);
  const profileStoreUserId = useUserProfileStore((state) => state.userId);
  // Apple 3.1.1 requires a real, always-reachable Restore Purchases control
  // — not just whatever RevenueCat's own paywall/Customer Center templates
  // happen to include by default. This is the one BackChannel-authored
  // fallback: visible regardless of the current isPremium read (that's
  // exactly the case that matters — a reinstall where local state says
  // "not premium" until a restore proves otherwise).
  const [isRestoringPurchases, setIsRestoringPurchases] = useState(false);
  const userProfileData = useUserProfileStore((state) => state.data);
  // Once a sponsor's work email is verified, their Company is locked — they've
  // vouched for that employer, so they can't silently swap it while keeping
  // verified status (mirrors the work-email lock).
  const workEmailVerified = useUserProfileStore(
    (state) => state.workEmailVerified,
  );
  const updatePersonal = useUserProfileStore((state) => state.updatePersonal);
  const updateProfessional = useUserProfileStore(
    (state) => state.updateProfessional,
  );
  const updateEducation = useUserProfileStore((state) => state.updateEducation);
  const updatePreferences = useUserProfileStore(
    (state) => state.updatePreferences,
  );
  const updateSkills = useUserProfileStore((state) => state.updateSkills);
  const updateWorkPreferencesStore = useUserProfileStore(
    (state) => state.updateWorkPreferences,
  );
  const updateDesiredRolesStore = useUserProfileStore(
    (state) => state.updateDesiredRoles,
  );
  const updateInsights = useUserProfileStore((state) => state.updateInsights);
  const updateCertifications = useUserProfileStore(
    (state) => state.updateCertifications,
  );
  const updateLanguages = useUserProfileStore((state) => state.updateLanguages);
  const updateAchievements = useUserProfileStore(
    (state) => state.updateAchievements,
  );
  const updateProfessionalExperiences = useUserProfileStore(
    (state) => state.updateProfessionalExperiences,
  );
  const updateEducationEntries = useUserProfileStore(
    (state) => state.updateEducationEntries,
  );
  const fetchProfile = useUserProfileStore((state) => state.fetchFromBackend);
  const flushProfileSync = useUserProfileStore((state) => state.flushSyncNow);
  const profileLoaded = useUserProfileStore((state) => state.isLoaded);
  const profileLoadError = useUserProfileStore((state) => state.loadError);
  const ensureProfileLoaded = useUserProfileStore((state) => state.ensureLoaded);
  useEffect(() => {
    if (!profileLoaded) ensureProfileLoaded().catch(() => {});
  }, [profileLoaded, ensureProfileLoaded]);

  // "Two Faces": EDIT is the management hub, PREVIEW renders the live
  // deck card exactly as the other side sees it.
  // Full-card preview (EditorScreen) — replaced the old Edit/Preview tabs.
  const [previewOpen, setPreviewOpen] = useState(false);
  // "Not now" on the Up next step lasts the session (profile/profileSteps).
  const [snoozed, setSnoozed] = useState(() => snoozedThisSession);
  const snoozedSteps =
    snoozed.uid === profileStoreUserId ? snoozed.steps : NO_STEPS;
  const snoozeSteps = (steps: StepKey[]) => {
    const next = { uid: profileStoreUserId, steps };
    rememberSnoozes(next);
    setSnoozed(next);
  };
  const [pinnedStep, setPinnedStep] = useState<StepKey | null>(null);
  // When this account last confirmed its card is still true; undefined
  // while loading so the freshness check never flashes.
  // Kept with the account it was read for, so switching accounts reads as
  // "loading" (undefined) until that account's value arrives.
  const [confirmed, setConfirmed] = useState<{
    uid: string | null;
    at: number | null;
  } | null>(null);
  const confirmedAt =
    confirmed && confirmed.uid === profileStoreUserId ? confirmed.at : undefined;
  const [mountedAt] = useState(() => Date.now());
  // A bio the server refused, so the Up next card can offer it back to
  // reword instead of starting them over.
  const [refusedBio, setRefusedBio] = useState<string | null>(null);
  const [showEditProfile, setShowEditProfile] = useState(false);
  const [showEditInsights, setShowEditInsights] = useState(false);
  const [showEditResume, setShowEditResume] = useState(false);
  const [showPrivacySecurity, setShowPrivacySecurity] = useState(false);
  const [showNotifications, setShowNotifications] = useState(false);
  const [showLogoutModal, setShowLogoutModal] = useState(false);
  const [loggingOut, setLoggingOut] = useState<string | null>(null);
  const [showImagePickerModal, setShowImagePickerModal] = useState(false);
  const [editingField, setEditingField] = useState<string | null>(null);

  // Resume upload pipeline — state + handlers live in
  // components/profile/useResumePipeline.ts.
  const {
    resumeUploadStep,
    setResumeUploadStep,
    resumeFieldsUpdated,
    resumeOnFile,
    resumeLastUpdated,
    resumeProfileChangedAt,
    resumeUploadError,
    resumeElapsedSecs,
    handleResumeUpload,
    cancelResumeUpload,
    formatRelativeTime,
    formatFieldName,
  } = useResumePipeline(userType);
  // Editable profile state
  const [name, setName] = useState("");
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [role, setRole] = useState("");
  const [company, setCompany] = useState("");
  const [location, setLocation] = useState("");
  const [email, setEmail] = useState("");
  const [workEmail, setWorkEmail] = useState("");
  // The photo just picked, shown while it uploads. Kept out of the store,
  // which other screens and the next launch read: a file on this phone is
  // nobody's profile photo until the server has it.
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const profileImage =
    photoPreview ?? (userProfileData.personal.profileImage || null);
  // Generation counter for handleImageSelected's revert-on-failure guard —
  // see its own comment for why a superseded attempt's failure must not be
  // allowed to clobber a later attempt's success.
  const imageUploadGenerationRef = useRef(0);
  const [bio, setBio] = useState("");

  // Additional details (optional)
  const [achievements, setAchievements] = useState("");
  const [certifications, setCertifications] = useState<
    Array<{ name: string; organization: string; year: string }>
  >([]);
  const [languages, setLanguages] = useState<
    Array<{ language: string; proficiency: string }>
  >([]);

  // Professional fields (required for profile completion)
  const [jobTitle, setJobTitle] = useState("");
  const [yearsExperience, setYearsExperience] = useState("");
  const [summary, setSummary] = useState("");

  // Education fields (required for profile completion)
  const [degree, setDegree] = useState("");
  const [major, setMajor] = useState("");
  const [university, setUniversity] = useState("");
  const [graduationYear, setGraduationYear] = useState("");
  const [gpa, setGpa] = useState("");

  // Multiple entries for professional experience and education
  const [professionalExperiences, setProfessionalExperiences] = useState<
    ProfessionalExperience[]
  >([]);
  const [educationEntries, setEducationEntries] = useState<EducationEntry[]>(
    [],
  );
  const [expandedExperience, setExpandedExperience] = useState<string | null>(
    null,
  );
  const [expandedEducation, setExpandedEducation] = useState<string | null>(
    null,
  );
  const [expandedCertification, setExpandedCertification] = useState<
    number | null
  >(null);
  const [expandedLanguage, setExpandedLanguage] = useState<number | null>(null);
  const [editingExperience, setEditingExperience] = useState<string | null>(
    null,
  );
  const [editingEducation, setEditingEducation] = useState<string | null>(null);

  // Work preferences (required for profile completion)
  const [workAuthorization, setWorkAuthorization] = useState("");
  const [willingToRelocate, setWillingToRelocate] = useState("");
  const [requiresSponsorship, setRequiresSponsorship] = useState("");

  // Personal information fields (for edit profile modal). Only city/state
  // feed the "location" the app actually reads — see handleSaveLocation.
  const [city, setCity] = useState("");
  const [state, setState] = useState("");

  // Editable tags state
  const [expertise, setExpertise] = useState<string[]>([]);
  const [workPreferences, setWorkPreferences] = useState<string[]>([]);
  const [desiredRoles, setDesiredRoles] = useState<string[]>([]);

  // Profile insights state
  const [profileInsights, setProfileInsights] = useState<ProfileInsight[]>([]);

  // Temp states for editing
  const [tempValue, setTempValue] = useState("");
  const [newTag, setNewTag] = useState("");

  const showToast = useToastStore((state) => state.showToast);

  // Profile completeness check - recalculate when userProfileData changes
  const profileCompletion = useMemo(() => {
    if (!userProfileData || !userProfileData.personal) {
      return { isComplete: false, percentage: 0, missingFields: [] };
    }
    const result = checkProfileCompleteness(userProfileData, userType);
    return result;
  }, [userProfileData, userType]);

  // Freshness check (profile/profileSteps): load when this account last
  // confirmed its card, and start the clock the first time it's complete,
  // so a brand-new account is never asked "still current?" on day one.
  useEffect(() => {
    let live = true;
    const uid = profileStoreUserId;
    getProfileConfirmedAt(uid).then((at) => {
      if (live) setConfirmed({ uid, at });
    });
    return () => {
      live = false;
    };
  }, [profileStoreUserId]);
  const cardIsFull =
    profileCompletion.isComplete && profileInsights.length >= PROMPTS_NEEDED;
  useEffect(() => {
    if (confirmedAt === null && cardIsFull && profileStoreUserId) {
      const uid = profileStoreUserId;
      const now = Date.now();
      setProfileConfirmedAt(uid, now)
        .catch(() => {})
        .then(() => setConfirmed({ uid, at: now }));
    }
  }, [confirmedAt, cardIsFull, profileStoreUserId]);

  useEffect(() => {
    // Mirror the store faithfully on every change — no truthy guards. The
    // previous version only called a setter when the store's value was
    // non-empty, which meant a field the user had just cleared (via
    // handleSaveField elsewhere, or a background sync catching up) could
    // never actually display as cleared: the local state just kept
    // whatever it last held. Store-side data integrity (deletions
    // reaching the backend, and a pending local edit not being clobbered
    // by an in-flight fetch) is handled in useUserProfileStore's dirty-
    // field tracking — this effect's only job is to reflect the store,
    // not to second-guess it.
    setFirstName(userProfileData.personal.firstName);
    setLastName(userProfileData.personal.lastName);
    setName(
      userProfileData.personal.fullName ||
        `${userProfileData.personal.firstName} ${userProfileData.personal.lastName}`.trim(),
    );
    setEmail(userProfileData.personal.email);
    // Prefer pendingWorkEmail (set when sponsor edits in the verification
    // modal) so the display stays current even before backend confirmation.
    setWorkEmail(userProfileData.personal.workEmail || pendingWorkEmail || "");
    setCity(userProfileData.personal.address.city);
    setState(userProfileData.personal.address.state);
    setLocation(
      `${userProfileData.personal.address.city}${userProfileData.personal.address.state ? ", " + userProfileData.personal.address.state : ""}`,
    );

    setRole(userProfileData.professional.title);
    setJobTitle(userProfileData.professional.title);
    setCompany(userProfileData.professional.company);
    setBio(userProfileData.professional.summary);
    setSummary(userProfileData.professional.summary);
    setYearsExperience(userProfileData.professional.yearsExperience);
    // A row just added and still empty isn't in the store (it isn't saved
    // until something is typed), so it has to survive the mirroring.
    setProfessionalExperiences((local) =>
      keepBlankDrafts(local, userProfileData.professional.experiences || []),
    );

    setDegree(userProfileData.education.degree);
    setMajor(userProfileData.education.major);
    setUniversity(userProfileData.education.university);
    setGraduationYear(userProfileData.education.graduationYear);
    setGpa(userProfileData.education.gpa);
    setEducationEntries((local) =>
      keepBlankDrafts(local, userProfileData.education.entries || []),
    );

    setWorkAuthorization(userProfileData.preferences.workAuthorization);
    setWillingToRelocate(userProfileData.preferences.willingToRelocate);
    setRequiresSponsorship(userProfileData.preferences.requiresSponsorship);

    setExpertise(userProfileData.skills);
    setProfileInsights(userProfileData.insights);
    setWorkPreferences(userProfileData.workPreferences || []);

    // desiredRoles falls back to seekingPosition only when genuinely
    // empty — a derivation between two backend-sourced values, not a
    // "prefer local over backend" guard, so it's kept as-is.
    setDesiredRoles(
      userProfileData.desiredRoles && userProfileData.desiredRoles.length > 0
        ? userProfileData.desiredRoles
        : userProfileData.professional.seekingPosition
          ? [userProfileData.professional.seekingPosition]
          : [],
    );

    // The résumé reader saves these two as plain strings.
    const savedCertifications = (userProfileData.certifications || []).map(
      normalizeCertification,
    );
    const savedLanguages = (userProfileData.languages || []).map(
      normalizeLanguage,
    );
    setCertifications((local) => keepBlankDrafts(local, savedCertifications));
    setLanguages((local) => keepBlankDrafts(local, savedLanguages));
    setAchievements(userProfileData.achievements);
  }, [userProfileData, pendingWorkEmail]);

  // Certifications/languages are saved AT THE MUTATION SITES (the
  // handleAdd/Update/Delete handlers below call updateCertifications/
  // updateLanguages directly), the same pattern every other field here
  // uses — NOT via a "sync local state to store" effect. The previous
  // effect-based auto-save couldn't distinguish "user edited" from
  // "component just mounted": on first commit it ran with the initial []
  // state before the mirror effect's values had landed, saw [] differ from
  // a store that had real data, and wrote the empty array into the store —
  // destructively wiping resume-classified certs/languages and kicking off
  // a mirror <-> auto-save ping-pong across the shared `data` object that
  // tripped React's "Maximum update depth exceeded" guard.


  const applicantData: ApplicantProfile = {
    name,
    role,
    location: `${city}${state ? ", " + state : ""}`,
    bio,
    expertiseLabel: "Skills & Interests",
    expertise,
    workPreferences,
    desiredRoles,
    achievements,
  };

  const sponsorData: SponsorProfile = {
    name,
    role,
    company,
    location: `${city}${state ? ", " + state : ""}`,
    bio,
    expertiseLabel: "I Can Help With",
    expertise,
  };

  const profileData = userType === "applicant" ? applicantData : sponsorData;

  const handleEditField = (field: string, currentValue: string) => {
    setEditingField(field);
    setTempValue(currentValue);
  };

  // Central place to turn a store write into honest user feedback. Forces
  // the store's debounced sync to run now and waits for the real network
  // result instead of assuming success — see the profile-save audit: most
  // handlers below used to fire an extra direct API call in parallel with
  // the store's own debounced sync and only reacted to THAT call's
  // outcome. A slow/failed direct call could show "failed" (and revert
  // local state) while the store's copy — the thing actually still live —
  // had already synced fine, or vice versa: the store's write would
  // eventually succeed silently while the user was told it failed. Reading
  // the store's own post-flush dirty/error state instead of a second
  // network call removes the race entirely, since there's only ever one
  // write in flight per field group now.
  const reportSyncOutcome = async (
    group: SyncableField,
    // null = stay quiet on success (used for light, frequent actions like
    // adding a skill tag, where a toast on every single one would be
    // chattier than the interaction warrants) — failure/still-syncing
    // still surface regardless, since THOSE going unreported silently was
    // the actual bug.
    successMessage: string | null = "Saved.",
    // False = the server refused it (already toasted), so a caller with its
    // own "Saved" indicator can say so too.
  ): Promise<boolean> => {
    await flushProfileSync();
    const { dirtyFields, syncError, isSyncing } =
      useUserProfileStore.getState();
    if (!dirtyFields.has(group)) {
      if (successMessage) showToast(successMessage, "success");
    } else if (!isSyncing && syncError && syncError !== "offline") {
      // A real failure always surfaces regardless of successMessage —
      // silently losing this was the actual bug this whole mechanism
      // exists to fix, whether the caller wanted a chatty success toast or
      // not.
      showToast(
        /inappropriate/i.test(syncError)
          ? "That has language we can't allow. Please reword it."
          : "Couldn't save. Please try again.",
        "error",
      );
      return false;
    } else if (successMessage) {
      // Still dirty but no hard failure: either genuinely offline (will
      // sync once connectivity returns) or another sync was already in
      // flight when we flushed (will pick this up on its next pass). Either
      // way the edit is captured — reverting it here would be a false
      // negative. Only worth telling the user when they opted into a
      // definitive confirmation via successMessage, though — callers that
      // pass null (tag add/remove, work-preference toggles) chose that
      // specifically because a toast on every single light interaction is
      // chattier than it warrants, and this branch used to show one
      // anyway: adding 3 skills quickly, each waiting on the previous
      // flush, meant up to 3 "finishing up" toasts for what should have
      // been a silent, successful operation.
      showToast("Saved. Finishing up in the background…", "info");
    }
    return true;
  };

  // `valueOverride` lets autosave-on-blur screens (e.g. EditProfileScreen)
  // pass the field's current text directly, since they don't go through the
  // tap-to-edit `editingField`/`tempValue` flow the older modals used.
  const handleSaveField = async (field: string, valueOverride?: string) => {
    trackProfileFieldUpdated({ field });
    const rawValue = valueOverride !== undefined ? valueOverride : tempValue;
    // Validate + clean before persisting. Rejects clearly-bad input (a phone
    // that isn't a phone, a malformed link, an impossible year/GPA) with a
    // toast, and trims/collapses/caps everything else so a single field can't
    // break the UI or the DB. `valueToSave` replaces the raw tempValue below.
    const { ok, cleaned, error } = validateProfileField(field, rawValue);
    if (!ok) {
      showToast(error || "Please check this field and try again.", "error");
      // Thrown, not just returned: EditProfileScreen's saveOnBlur wraps
      // this call in useAutosaveStatus's run(), which sets the header's
      // SaveStatusPill to "saved" whenever the wrapped function resolves
      // normally — a plain return here meant a rejected field showed a
      // green "Saved" pill directly next to this red error toast. Every
      // field EditProfileScreen actually renders (firstName/lastName/role/
      // company/bio) was previously always ok:true unconditionally, so
      // this path only became reachable once REQUIRED_FIELDS existed.
      throw new Error(error || "Validation failed");
    }
    const valueToSave = cleaned;
    // Every case below used to follow its store write with an immediate
    // direct API call for the same data — redundant with (and racing) the
    // store's own debounced sync, and the sole source of the toast/revert
    // this handler showed. The store write alone is sufficient; `touchedGroup`
    // records which SyncableField group it landed in so we can flush that
    // sync now and report its real outcome below instead of guessing.
    let touchedGroup: SyncableField | null = null;
    let savedMessage = "Profile updated.";
    const bioBefore = bio;
    try {
      switch (field) {
        case "firstName":
          setFirstName(valueToSave);
          setName(`${valueToSave} ${lastName}`.trim());
          await updatePersonal({
            firstName: valueToSave,
            fullName: `${valueToSave} ${lastName}`.trim(),
          });
          touchedGroup = "personal";
          break;
        case "lastName":
          setLastName(valueToSave);
          setName(`${firstName} ${valueToSave}`.trim());
          await updatePersonal({
            lastName: valueToSave,
            fullName: `${firstName} ${valueToSave}`.trim(),
          });
          touchedGroup = "personal";
          break;
        case "role":
        case "jobTitle":
          // `title` feeds the sponsor rolePayload (job_title); `currentRole`
          // feeds the applicant rolePayload (current_role) — two backend
          // fields for the same on-screen concept. The old code only ever
          // wrote `title` here and patched `current_role` via a direct call
          // that bypassed the store, so the store's cached `currentRole`
          // stayed stale and got re-sent (silently overwriting a newer
          // server value) the next time ANY other professional-group edit
          // synced. Writing both keeps them consistent going forward.
          setRole(valueToSave);
          setJobTitle(valueToSave);
          await updateProfessional({
            title: valueToSave,
            currentRole: valueToSave,
          });
          touchedGroup = "professional";
          break;
        case "company":
          // A verified sponsor's company is locked — the verified work email
          // vouches for it. Guard here too in case this is ever triggered
          // outside the (now hidden) inline editor.
          if (userType === "sponsor" && workEmailVerified) {
            setEditingField(null);
            setTempValue("");
            return;
          }
          setCompany(valueToSave);
          // How long they've been there was about the old company.
          await updateProfessional({ company: valueToSave, yearsAtCompany: "" });
          touchedGroup = "professional";
          savedMessage = "Saved. Now pick how long you've been there.";
          break;
        case "yearsAtCompany":
          await updateProfessional({ yearsAtCompany: valueToSave });
          touchedGroup = "professional";
          break;
        // email is read-only — changes require a dedicated change-email flow with verification
        case "bio":
        case "summary":
          setBio(valueToSave);
          setSummary(valueToSave);
          await updateProfessional({ summary: valueToSave });
          touchedGroup = "professional";
          break;
        case "achievements":
          setAchievements(valueToSave);
          await updateAchievements(valueToSave);
          touchedGroup = "achievements";
          break;
        case "yearsExperience":
          setYearsExperience(valueToSave);
          await updateProfessional({ yearsExperience: valueToSave });
          touchedGroup = "professional";
          break;
        case "degree":
          setDegree(valueToSave);
          await updateEducation({ degree: valueToSave });
          touchedGroup = "education";
          break;
        case "major":
          setMajor(valueToSave);
          await updateEducation({ major: valueToSave });
          touchedGroup = "education";
          break;
        case "university":
          setUniversity(valueToSave);
          await updateEducation({ university: valueToSave });
          touchedGroup = "education";
          break;
        case "graduationYear":
          setGraduationYear(valueToSave);
          await updateEducation({ graduationYear: valueToSave });
          touchedGroup = "education";
          break;
        case "gpa":
          setGpa(valueToSave);
          await updateEducation({ gpa: valueToSave });
          touchedGroup = "education";
          break;
        case "workAuthorization":
          setWorkAuthorization(valueToSave);
          await updatePreferences({ workAuthorization: valueToSave });
          touchedGroup = "preferences";
          break;
        case "willingToRelocate":
          setWillingToRelocate(valueToSave);
          await updatePreferences({ willingToRelocate: valueToSave });
          touchedGroup = "preferences";
          break;
        case "requiresSponsorship":
          setRequiresSponsorship(valueToSave);
          await updatePreferences({ requiresSponsorship: valueToSave });
          touchedGroup = "preferences";
          break;
        // city/state are saved as a combined "location" string —
        // see handleSaveLocation, used by EditProfileScreen's Location field.
        case "workEmail":
          // workEmail is now read-only in the editor — managed via onboarding.
          break;
      }
      setEditingField(null);
      setTempValue("");
    } catch (error) {
      console.warn("Failed to save field:", error);
      showToast("Couldn't save. Please try again.", "error");
      throw error;
    }
    if (!touchedGroup) return;
    if (await reportSyncOutcome(touchedGroup, savedMessage)) return;
    const { syncError } = useUserProfileStore.getState();
    if (touchedGroup === "professional" && /inappropriate/i.test(syncError || "")) {
      // The server will never take this bio (it's the only field screened),
      // and leaving it queued would fail every later edit with it and show
      // it on the card as if it were saved. The editor keeps their text.
      setRefusedBio(valueOverride ?? null);
      await updateProfessional({ summary: bioBefore });
    }
    // Thrown for the same reason as the validation failure above: the
    // caller's "Saved" indicator only knows what it's told.
    throw new Error(syncError || "Save failed");
  };

  // Location is a single "City, State" string, matching onboarding
  // (ApplicantQuestionnaire) exactly — the product only ever reads city for
  // matching/display (see utils/profileCompletion.ts), so there's no
  // separate street/zip/country to save here.
  const handleSaveLocation = async (value: string) => {
    // Canonical "City, ST" whether this came from a tapped Google
    // suggestion (long state name) or the manual text field.
    const trimmed = normalizeLocation(value);
    const [cityPart, statePart] = trimmed.split(",").map((s) => s.trim());
    // City is a required field (profileCompletion.ts's own required set —
    // it's the app's only location matching signal) and this is the one
    // path that actually writes it. Without this check, clearing the
    // field entirely and saving wrote an empty city straight through with
    // no validation — a silent, successful-looking save that quietly
    // broke matching until the user happened to notice and re-typed it.
    if (!cityPart) {
      showToast("City can't be left empty.", "error");
      // Thrown, not returned — see handleSaveField's identical fix above:
      // this is called through EditProfileScreen's run(), which needs the
      // rejection to flip the SaveStatusPill to "error" instead of "saved".
      throw new Error("City can't be left empty.");
    }
    // LOCATION is the column every reader uses (matching, public profiles,
    // our own fetch) and nothing retries it, so it goes first and the screen
    // only changes once the server has it. Writing the store before this
    // meant a dropped request still said "Saved", then the next fetch put the
    // old city back.
    try {
      await updateGeneralProfile({
        location: trimmed,
        city: cityPart,
        state: statePart || "",
      });
    } catch (error) {
      console.warn("Failed to save location:", error);
      if (!(error instanceof Error && error.name === "NetworkError")) {
        try {
          Sentry.captureException(error, {
            tags: { flow: "profile_location_sync" },
          });
        } catch {
          // Observability never blocks the save path.
        }
      }
      showToast("Couldn't save your location. Please try again.", "error");
      throw error;
    }

    setCity(cityPart);
    setState(statePart || "");
    setLocation(trimmed);
    // The store's address too: the profile UI re-seeds city/state/location
    // from the store on every data change.
    const currentAddress = useUserProfileStore.getState().data.personal.address;
    await updatePersonal({
      address: { ...currentAddress, city: cityPart, state: statePart || "" },
    });
    showToast("Profile updated.", "success");
  };

  const handleAddTag = async (
    type: "expertise" | "workPreferences" | "desiredRoles",
    skillValue?: string,
  ) => {
    const valueToAdd = skillValue || newTag.trim();
    if (!valueToAdd) return;

    switch (type) {
      case "expertise":
        // No max — résumé extraction during signup routinely produces 10+
        // skills, so a hard cap here just contradicted the user's own list.
        if (expertise.includes(valueToAdd)) {
          showToast("That skill has already been added.", "info");
          setNewTag("");
          return;
        }
        // Store update, its own debounced sync covers this field — but
        // unlike a text field's onBlur save, this had NO feedback path at
        // all, success or failure: a sync failure here used to mean the
        // skill silently vanished on the next full profile fetch with
        // nothing to explain why. reportSyncOutcome(..., null) stays quiet
        // on success (a toast per tag add would be chattier than this
        // light interaction warrants) but still surfaces a real failure.
        const newExpertise = [...expertise, valueToAdd];
        setExpertise(newExpertise);
        await updateSkills(newExpertise);
        await reportSyncOutcome("skills", null);
        break;
      case "workPreferences": {
        const newWorkPreferences = [...workPreferences, valueToAdd];
        setWorkPreferences(newWorkPreferences);
        await updateWorkPreferencesStore(newWorkPreferences);
        await reportSyncOutcome("workPreferences", null);
        break;
      }
      case "desiredRoles": {
        if (desiredRoles.length >= 3) {
          showToast("You can add a maximum of 3 desired roles.", "info");
          return;
        }
        if (desiredRoles.includes(valueToAdd)) {
          showToast("That role has already been added.", "info");
          setNewTag("");
          return;
        }
        const newDesiredRoles = [...desiredRoles, valueToAdd];
        setDesiredRoles(newDesiredRoles);
        await updateDesiredRolesStore(newDesiredRoles);
        await reportSyncOutcome("desiredRoles", null);
        break;
      }
    }
    setNewTag("");
  };

  const handleToggleWorkPreference = async (preference: string) => {
    const updated = workPreferences.includes(preference)
      ? workPreferences.filter((p) => p !== preference)
      : [...workPreferences, preference];
    setWorkPreferences(updated);
    await updateWorkPreferencesStore(updated);
    await reportSyncOutcome("workPreferences", null);
  };

  const handleRemoveTag = async (
    type: "expertise" | "workPreferences" | "desiredRoles",
    index: number,
  ) => {
    switch (type) {
      case "expertise": {
        const updatedExpertise = expertise.filter((_, i) => i !== index);
        setExpertise(updatedExpertise);
        await updateSkills(updatedExpertise);
        await reportSyncOutcome("skills", null);
        break;
      }
      case "workPreferences": {
        const updatedWorkPrefs = workPreferences.filter((_, i) => i !== index);
        setWorkPreferences(updatedWorkPrefs);
        await updateWorkPreferencesStore(updatedWorkPrefs);
        await reportSyncOutcome("workPreferences", null);
        break;
      }
      case "desiredRoles": {
        const updatedRoles = desiredRoles.filter((_, i) => i !== index);
        setDesiredRoles(updatedRoles);
        await updateDesiredRolesStore(updatedRoles);
        await reportSyncOutcome("desiredRoles", null);
        break;
      }
    }
  };

  // Single source of truth for the prompts editor — PromptsIntake hands back
  // the full array; the store is the sole writer (its own debounced sync
  // covers `insights` for both roles — see authApi.updateProfile's
  // rolePayload). This used to also fire a direct API call in parallel and
  // only reverted on THAT call's failure, which meant a slow/failed direct
  // call could wipe out an edit the store had already saved successfully.
  // flushProfileSync + reportSyncOutcome reports the store's own real
  // outcome instead, and never reverts a captured edit.
  const handleInsightsChange = async (next: ProfileInsight[]) => {
    setProfileInsights(next);
    await updateInsights(next);
    await reportSyncOutcome("insights", "Saved.");
  };

  /** Empty rows live on screen only. One an older version of the app did
   * save is in the store, and still needs deleting there. */
  const wasNeverSaved = (entry: object): boolean => {
    const { data } = useUserProfileStore.getState();
    const savedRows: object[] = [
      ...data.professional.experiences,
      ...data.education.entries,
      ...data.certifications,
      ...data.languages,
    ];
    return (
      isBlankEntry(entry) &&
      !savedRows.some((saved) => JSON.stringify(saved) === JSON.stringify(entry))
    );
  };

  /** Leaving the résumé editor drops rows that were added but never filled. */
  const closeResumeEditor = () => {
    setProfessionalExperiences(filledEntries);
    setEducationEntries(filledEntries);
    setCertifications(filledEntries);
    setLanguages(filledEntries);
    setExpandedExperience(null);
    setExpandedEducation(null);
    setExpandedCertification(null);
    setExpandedLanguage(null);
    setShowEditResume(false);
  };

  // Handlers for Professional Experiences
  const handleAddExperience = async () => {
    try {
      const newExperience: ProfessionalExperience = {
        id: Date.now().toString(),
        jobTitle: "",
        company: "",
        startDate: "",
        endDate: "",
        current: false,
        description: "",
      };
      // On screen only: an empty row isn't saved until something is typed.
      setProfessionalExperiences([...professionalExperiences, newExperience]);
      setExpandedExperience(newExperience.id);
      setEditingExperience(newExperience.id);
    } catch (error) {
      console.warn("Failed to add experience:", error);
      showToast("Failed to add experience. Please try again.", "error");
    }
  };

  // Store update only, on every keystroke — its own debounced sync covers
  // this field (authApi.updateProfile's rolePayload.professional_experiences),
  // coalescing rapid edits into one request 2s after typing stops. This used
  // to ALSO fire a direct API call per keystroke in parallel, racing the
  // debounced sync for the same data; a failure on either side showed a
  // jarring toast mid-typing even though the other path might already have
  // saved the same edit fine. No toast here — see handleSaveExperience
  // (the card's Save button) for the real, user-facing save checkpoint.
  const handleUpdateExperience = async (
    id: string,
    updates: Partial<ProfessionalExperience>,
  ) => {
    const updated = professionalExperiences.map((exp) =>
      exp.id === id ? { ...exp, ...updates } : exp,
    );
    setProfessionalExperiences(updated);
    await updateProfessionalExperiences(filledEntries(updated));
  };

  const handleDeleteExperience = async (id: string) => {
    const updated = professionalExperiences.filter((exp) => exp.id !== id);
    setProfessionalExperiences(updated);
    const removed = professionalExperiences.find((exp) => exp.id === id);
    if (removed && wasNeverSaved(removed)) return;
    await updateProfessionalExperiences(filledEntries(updated));
    await reportSyncOutcome("professional", "Experience removed.");
  };

  // Handlers for Education Entries
  const handleAddEducation = async () => {
    try {
      const newEducation: EducationEntry = {
        id: Date.now().toString(),
        degree: "",
        major: "",
        university: "",
        graduationYear: "",
        gpa: "",
      };
      setEducationEntries([...educationEntries, newEducation]);
      setExpandedEducation(newEducation.id);
      setEditingEducation(newEducation.id);
    } catch (error) {
      console.warn("Failed to add education:", error);
      showToast("Failed to add education. Please try again.", "error");
    }
  };

  // See handleUpdateExperience above — same reasoning, same fix.
  const handleUpdateEducation = async (
    id: string,
    updates: Partial<EducationEntry>,
  ) => {
    const updated = educationEntries.map((edu) =>
      edu.id === id ? { ...edu, ...updates } : edu,
    );
    setEducationEntries(updated);
    await updateEducationEntries(filledEntries(updated));
  };

  const handleDeleteEducation = async (id: string) => {
    const updated = educationEntries.filter((edu) => edu.id !== id);
    setEducationEntries(updated);
    const removed = educationEntries.find((edu) => edu.id === id);
    if (removed && wasNeverSaved(removed)) return;
    await updateEducationEntries(filledEntries(updated));
    await reportSyncOutcome("education", "Education removed.");
  };

  // Handlers for Certifications — each persists via updateCertifications
  // (dirty-tracked, debounced sync) at the mutation site; see the comment
  // where the old effect-based auto-save used to live.
  const handleAddCertification = () => {
    const newCert = { name: "", organization: "", year: "" };
    const updated = [...certifications, newCert];
    setCertifications(updated);
    setExpandedCertification(updated.length - 1);
  };

  const handleUpdateCertification = (
    index: number,
    updates: Partial<{ name: string; organization: string; year: string }>,
  ) => {
    const updated = certifications.map((cert, i) =>
      i === index ? { ...cert, ...updates } : cert,
    );
    setCertifications(updated);
    updateCertifications(filledEntries(updated));
  };

  const handleDeleteCertification = async (index: number) => {
    const updated = certifications.filter((_, i) => i !== index);
    setCertifications(updated);
    // Open cards are tracked by position, and the rest just moved up.
    if (expandedCertification !== null && expandedCertification >= index) {
      setExpandedCertification(
        expandedCertification === index ? null : expandedCertification - 1,
      );
    }
    if (wasNeverSaved(certifications[index])) return;
    await updateCertifications(filledEntries(updated));
    // Matches handleDeleteExperience/handleDeleteEducation's pattern — a
    // deletion had no feedback path at all before this, success or
    // failure, unlike its sibling entry types.
    await reportSyncOutcome("certifications", "Certification removed.");
  };

  // Handlers for Languages — same persist-at-the-mutation-site pattern.
  const handleAddLanguage = () => {
    const newLang = { language: "", proficiency: "" };
    const updated = [...languages, newLang];
    setLanguages(updated);
    setExpandedLanguage(updated.length - 1);
  };

  const handleUpdateLanguage = (
    index: number,
    updates: Partial<{ language: string; proficiency: string }>,
  ) => {
    const updated = languages.map((lang, i) =>
      i === index ? { ...lang, ...updates } : lang,
    );
    setLanguages(updated);
    updateLanguages(filledEntries(updated));
  };

  const handleDeleteLanguage = async (index: number) => {
    const updated = languages.filter((_, i) => i !== index);
    setLanguages(updated);
    if (expandedLanguage !== null && expandedLanguage >= index) {
      setExpandedLanguage(
        expandedLanguage === index ? null : expandedLanguage - 1,
      );
    }
    if (wasNeverSaved(languages[index])) return;
    await updateLanguages(filledEntries(updated));
    // See handleDeleteCertification above — same gap, same fix.
    await reportSyncOutcome("languages", "Language removed.");
  };

  // Render Certification Card
  const renderCertificationCard = (
    cert: { name: string; organization: string; year: string },
    index: number,
  ) => {
    const isExpanded = expandedCertification === index;

    // Validation for required fields
    const isNameMissing = !cert.name?.trim();
    const isOrgMissing = !cert.organization?.trim();
    const isYearMissing = !cert.year?.trim();
    const hasRequiredFields = !isNameMissing && !isOrgMissing && !isYearMissing;

    const handleSaveCertification = async () => {
      if (!hasRequiredFields) {
        showToast(
          "Add a name, organization and year before saving.",
          "error",
        );
        return;
      }
      setExpandedCertification(null);
      // Every edit already went to the store as it happened (see
      // handleUpdateCertification) — no need to re-send it here. This
      // used to ALSO fire a direct API call for the same data, racing
      // whichever debounced sync was already in flight from typing.
      await reportSyncOutcome("certifications", "Certification saved.");
    };

    return (
      <View key={index} style={styles.entryCard}>
        <TouchableOpacity
          style={styles.entryCardHeader}
          accessibilityRole="button"
          onPress={() => setExpandedCertification(isExpanded ? null : index)}
          activeOpacity={0.7}
        >
          <View style={styles.entryCardTitle}>
            <Text style={styles.entryCardMainText}>
              {cert.name || "New certification"}
            </Text>
            <Text style={styles.entryCardSubText}>
              {cert.organization || "Organization"}
              {cert.year && ` • ${cert.year}`}
            </Text>
          </View>
          <View style={styles.entryCardActions}>
            <TouchableOpacity
              onPress={(e) => {
                e.stopPropagation();
                handleDeleteCertification(index);
              }}
              style={{ padding: 4 }}
              hitSlop={hitSlopTo44(26, 26)}
              accessibilityRole="button"
              accessibilityLabel="Remove certification"
            >
              <Trash2 size={18} color={Colors.body} />
            </TouchableOpacity>
            <ChevronRight
              color={Colors.body}
              size={20}
              style={{ transform: [{ rotate: isExpanded ? "90deg" : "0deg" }] }}
            />
          </View>
        </TouchableOpacity>

        {isExpanded && (
          <View style={styles.entryCardContent}>
            <View style={styles.entryFieldRow}>
              <View
                style={{ flexDirection: "row", alignItems: "center", gap: 4 }}
              >
                <Text style={styles.entryFieldLabel}>CERTIFICATION NAME</Text>
                {isNameMissing && (
                  <Text
                    style={{
                      color: Colors.danger,
                      fontSize: 12,
                      fontFamily: Fonts.sansBold,
                    }}
                  >
                    *REQUIRED
                  </Text>
                )}
              </View>
              <TextInput
                accessibilityLabel="Certification name"
                style={[
                  styles.entryFieldInput,
                  isNameMissing && { borderColor: Colors.dangerLight, borderWidth: 2 },
                ]}
                value={cert.name}
                autoCapitalize="words"
                onChangeText={(text) =>
                  handleUpdateCertification(index, { name: text })
                }
                placeholder="e.g., AWS Solutions Architect"
                placeholderTextColor={Colors.muted}
              />
            </View>

            <View style={styles.entryFieldRow}>
              <View
                style={{ flexDirection: "row", alignItems: "center", gap: 4 }}
              >
                <Text style={styles.entryFieldLabel}>ORGANIZATION</Text>
                {isOrgMissing && (
                  <Text
                    style={{
                      color: Colors.danger,
                      fontSize: 12,
                      fontFamily: Fonts.sansBold,
                    }}
                  >
                    *REQUIRED
                  </Text>
                )}
              </View>
              <TextInput
                accessibilityLabel="Organization"
                style={[
                  styles.entryFieldInput,
                  isOrgMissing && { borderColor: Colors.dangerLight, borderWidth: 2 },
                ]}
                value={cert.organization}
                autoCapitalize="words"
                onChangeText={(text) =>
                  handleUpdateCertification(index, { organization: text })
                }
                placeholder="e.g., Amazon Web Services"
                placeholderTextColor={Colors.muted}
              />
            </View>

            <View style={styles.entryFieldRow}>
              <View
                style={{ flexDirection: "row", alignItems: "center", gap: 4 }}
              >
                <Text style={styles.entryFieldLabel}>YEAR OBTAINED</Text>
                {isYearMissing && (
                  <Text
                    style={{
                      color: Colors.danger,
                      fontSize: 12,
                      fontFamily: Fonts.sansBold,
                    }}
                  >
                    *REQUIRED
                  </Text>
                )}
              </View>
              <TextInput
                accessibilityLabel="Year obtained"
                style={[
                  styles.entryFieldInput,
                  isYearMissing && { borderColor: Colors.dangerLight, borderWidth: 2 },
                ]}
                value={cert.year}
                autoCapitalize="none"
                onChangeText={(text) =>
                  handleUpdateCertification(index, { year: text })
                }
                placeholder="e.g., 2023"
                placeholderTextColor={Colors.muted}
                keyboardType="numeric"
              />
            </View>

            <TouchableOpacity
              style={[
                styles.blackBtn,
                {
                  width: "100%",
                  justifyContent: "center",
                  borderWidth: 0,
                  marginTop: 8,
                },
              ]}
              onPress={handleSaveCertification}
            >
              <Check color={Colors.paper} size={18} />
              <Text style={styles.blackBtnText}>Save</Text>
            </TouchableOpacity>
          </View>
        )}
      </View>
    );
  };

  // Render Language Card
  const renderLanguageCard = (
    lang: { language: string; proficiency: string },
    index: number,
  ) => {
    const isExpanded = expandedLanguage === index;

    // Validation for required fields
    const isLanguageMissing = !lang.language?.trim();
    const isProficiencyMissing = !lang.proficiency?.trim();
    const hasRequiredFields = !isLanguageMissing && !isProficiencyMissing;

    const handleSaveLanguage = async () => {
      if (!hasRequiredFields) {
        showToast(
          "Add a language and proficiency level before saving.",
          "error",
        );
        return;
      }
      setExpandedLanguage(null);
      // Every edit already went to the store as it happened (see
      // handleUpdateLanguage) — no need to re-send it here. This used to
      // ALSO fire a direct API call for the same data, racing whichever
      // debounced sync was already in flight from typing.
      await reportSyncOutcome("languages", "Language saved.");
    };

    return (
      <View key={index} style={styles.entryCard}>
        <TouchableOpacity
          style={styles.entryCardHeader}
          accessibilityRole="button"
          onPress={() => setExpandedLanguage(isExpanded ? null : index)}
          activeOpacity={0.7}
        >
          <View style={styles.entryCardTitle}>
            <Text style={styles.entryCardMainText}>
              {lang.language || "New language"}
            </Text>
            <Text style={styles.entryCardSubText}>
              {lang.proficiency || "Proficiency level"}
            </Text>
          </View>
          <View style={styles.entryCardActions}>
            <TouchableOpacity
              onPress={(e) => {
                e.stopPropagation();
                handleDeleteLanguage(index);
              }}
              style={{ padding: 4 }}
              hitSlop={hitSlopTo44(26, 26)}
              accessibilityRole="button"
              accessibilityLabel="Remove language"
            >
              <Trash2 size={18} color={Colors.body} />
            </TouchableOpacity>
            <ChevronRight
              color={Colors.body}
              size={20}
              style={{ transform: [{ rotate: isExpanded ? "90deg" : "0deg" }] }}
            />
          </View>
        </TouchableOpacity>

        {isExpanded && (
          <View style={styles.entryCardContent}>
            <View style={styles.entryFieldRow}>
              <View
                style={{ flexDirection: "row", alignItems: "center", gap: 4 }}
              >
                <Text style={styles.entryFieldLabel}>LANGUAGE</Text>
                {isLanguageMissing && (
                  <Text
                    style={{
                      color: Colors.danger,
                      fontSize: 12,
                      fontFamily: Fonts.sansBold,
                    }}
                  >
                    *REQUIRED
                  </Text>
                )}
              </View>
              <TextInput
                accessibilityLabel="Language"
                style={[
                  styles.entryFieldInput,
                  isLanguageMissing && {
                    borderColor: Colors.dangerLight,
                    borderWidth: 2,
                  },
                ]}
                value={lang.language}
                autoCapitalize="words"
                onChangeText={(text) =>
                  handleUpdateLanguage(index, { language: text })
                }
                placeholder="e.g., Spanish"
                placeholderTextColor={Colors.muted}
              />
            </View>

            <View style={styles.entryFieldRow}>
              <View
                style={{ flexDirection: "row", alignItems: "center", gap: 4 }}
              >
                <Text style={styles.entryFieldLabel}>PROFICIENCY LEVEL</Text>
                {isProficiencyMissing && (
                  <Text
                    style={{
                      color: Colors.danger,
                      fontSize: 12,
                      fontFamily: Fonts.sansBold,
                    }}
                  >
                    *REQUIRED
                  </Text>
                )}
              </View>
              <TextInput
                accessibilityLabel="Proficiency level"
                style={[
                  styles.entryFieldInput,
                  isProficiencyMissing && {
                    borderColor: Colors.dangerLight,
                    borderWidth: 2,
                  },
                ]}
                value={lang.proficiency}
                autoCapitalize="words"
                onChangeText={(text) =>
                  handleUpdateLanguage(index, { proficiency: text })
                }
                placeholder="e.g., Native, Fluent, Conversational"
                placeholderTextColor={Colors.muted}
              />
            </View>

            <TouchableOpacity
              style={[
                styles.blackBtn,
                {
                  width: "100%",
                  justifyContent: "center",
                  borderWidth: 0,
                  marginTop: 8,
                },
              ]}
              onPress={handleSaveLanguage}
            >
              <Check color={Colors.paper} size={18} />
              <Text style={styles.blackBtnText}>Save</Text>
            </TouchableOpacity>
          </View>
        )}
      </View>
    );
  };

  // Image picker functions
  // Single entry point for opening the photo picker (used by both the avatar
  // and the FAB). Breadcrumbs the tap plus whether any OTHER modal is already
  // presented — that's the iOS "two modals at once" race that can silently
  // swallow the picker's presentation. If a tester reports the picker not
  // opening, this trail shows whether a stale modal was up at the time.
  const openImagePicker = () => {
    const otherModalOpen =
      showEditProfile ||
      showEditResume ||
      showLogoutModal ||
      showEditInsights ||
      showPrivacySecurity ||
      showNotifications;
    logBreadcrumb("profile_photo: open picker tapped", {
      hasPhoto: !!profileImage,
      pickerAlreadyOpen: showImagePickerModal,
      otherModalOpen,
    });
    setShowImagePickerModal(true);
  };

  // `inline`: started from the Up next card, so a cancel just returns
  // there instead of reopening the photo sheet.
  const pickImage = async (opts?: { inline?: boolean }) => {
    logBreadcrumb("profile_photo: pick from library");
    // Close the action sheet BEFORE presenting the native picker rather than
    // after — leaving it visible let two modals (the sheet + the system
    // picker) be on screen at once, an iOS race that can silently swallow
    // the picker's presentation. Reopened below on cancel/permission-denied/
    // error so the existing "sheet reopens if I cancel" behavior holds.
    setShowImagePickerModal(false);
    try {
      if (!opts?.inline) await sheetClosed();
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.8,
      });

      if (!result.canceled && result.assets[0]) {
        trackProfilePhotoUploaded({ source: "library" });
        handleImageSelected(result.assets[0].uri);
      } else {
        if (!opts?.inline) setShowImagePickerModal(true);
      }
    } catch (err) {
      // launchImageLibraryAsync can reject (e.g. no photo library access in
      // some sandboxed/simulator contexts) — this was previously an
      // unhandled promise rejection.
      console.warn("[ProfileImage] Failed to open photo library:", err);
      Sentry.captureException(err, {
        tags: { feature: "profile_photo_picker" },
      });
      showToast("Couldn't open your photo library. Please try again.", "error");
      if (!opts?.inline) setShowImagePickerModal(true);
    }
  };

  // `inline`: started from the Up next card, so a cancel just returns
  // there instead of reopening the photo sheet.
  const takePhoto = async (opts?: { inline?: boolean }) => {
    logBreadcrumb("profile_photo: take photo (camera)");
    // See pickImage above — same close-before-present fix.
    setShowImagePickerModal(false);
    try {
      if (!opts?.inline) await sheetClosed();
      const hasPermission = await requestCamera();
      if (!hasPermission) {
        if (!opts?.inline) setShowImagePickerModal(true);
        return;
      }

      const result = await ImagePicker.launchCameraAsync({
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.8,
      });

      if (!result.canceled && result.assets[0]) {
        trackProfilePhotoUploaded({ source: "camera" });
        handleImageSelected(result.assets[0].uri);
      } else {
        if (!opts?.inline) setShowImagePickerModal(true);
      }
    } catch (err) {
      // launchCameraAsync throws when no camera is available (iPad
      // Simulator, some Stage Manager/sandboxed contexts) — this was
      // previously an unhandled promise rejection.
      console.warn("[ProfileImage] Failed to open camera:", err);
      Sentry.captureException(err, {
        tags: { feature: "profile_photo_picker" },
      });
      showToast("Camera isn't available on this device.", "error");
      if (!opts?.inline) setShowImagePickerModal(true);
    }
  };

  const handleImageSelected = async (uri: string) => {
    // Guards the revert-on-failure below against a SECOND photo pick
    // superseding this one before it finishes uploading — without this, an
    // earlier (slow) attempt's failure could revert all the way back past
    // a LATER attempt that already succeeded: pick A (slow), pick B before
    // A settles (B uploads fine, store + UI now show B's CDN URL), then A
    // fails and its catch reverts to whatever profileImage was before A
    // started — discarding B's successful upload locally, with the backend
    // and the UI now disagreeing until the next full profile fetch.
    const myGeneration = ++imageUploadGenerationRef.current;
    // Signed out (or someone else signed in) while the photo was going up:
    // it isn't theirs.
    const session = currentAuthSession();
    const stillTheirs = () =>
      useAuthStore.getState().isAuthenticated &&
      currentAuthSession() === session;
    // Show local preview immediately so the UI feels responsive
    setPhotoPreview(uri);
    setShowImagePickerModal(false);
    try {
      console.log("[ProfileImage] 📤 Starting upload — local URI:", uri);
      const form = new FormData();
      form.append("image", {
        uri,
        name: "photo.jpg",
        type: "image/jpeg",
        // RN's FormData accepts {uri,name,type} file descriptors but the
        // web-typed lib.dom signature doesn't know that — cast required.
      } as any);
      // POST /api/upload/image/ → DigitalOcean Spaces CDN, always returns cdn_url
      const uploadResult = await uploadProfileImage(form);
      console.log(
        "[ProfileImage] ✅ Upload success — full response:",
        JSON.stringify(uploadResult, null, 2),
      );
      const { cdn_url } = uploadResult;
      if (!stillTheirs()) return;
      // Persist CDN URL to the DB and replace local preview with the permanent URL
      const patchResult = await updateGeneralProfile({ photo_url: cdn_url });
      console.log(
        "[ProfileImage] ✅ Profile PATCH success — updated_fields:",
        patchResult.updated_fields,
        "cdn_url saved:",
        cdn_url,
      );
      // Same generation guard as the catch block below: an older, slower
      // pick succeeding AFTER a newer one has already displayed ITS photo
      // would otherwise silently revert the display back to the stale
      // choice. (This only protects the CLIENT-side display — the two
      // updateGeneralProfile PATCH calls above aren't sequenced against
      // each other, so whichever one's request actually reaches the
      // backend last still wins there regardless of generation order. A
      // full fix would serialize these requests the way
      // notificationPrefsQueue does for notification preferences; picking
      // two photos within moments of each other is rare enough that this
      // wasn't judged worth that scope here.)
      if (imageUploadGenerationRef.current === myGeneration && stillTheirs()) {
        updatePersonal({ profileImage: cdn_url });
        setPhotoPreview(null);
        showToast("Profile photo updated.", "success");
      }
    } catch (err) {
      console.warn("[ProfileImage] ❌ Failed to upload profile photo:", err);
      Sentry.captureException(err, {
        tags: { feature: "profile_photo_upload" },
      });
      // Back to the saved photo rather than the one that failed — true whether the CDN upload itself failed or it
      // succeeded but the follow-up PATCH didn't: either way the backend
      // never actually got the new photo, so the display shouldn't imply
      // otherwise. (A partial success — upload landed, PATCH didn't — does
      // mean re-selecting the same photo re-uploads it; a wasted upload is
      // an acceptable tradeoff for not risking a permanently broken avatar
      // on a temp file that may not even survive to the next app launch.)
      // Only revert if no NEWER pick has superseded this one — otherwise
      // this (possibly much later) failure would stomp a later attempt's
      // already-successful, already-displayed photo.
      if (imageUploadGenerationRef.current === myGeneration && stillTheirs()) {
        setPhotoPreview(null);
        showToast("Couldn't upload that photo. Please try again.", "error");
      }
    }
  };


  // The invite link carries the account's id, which arrives with the first
  // profile fetch. Without it the share sheet has nothing to share and the
  // tap did nothing, so fetch once more, and say so if that fails too.
  const handleInvite = async () => {
    const readId = () => useUserProfileStore.getState().userId;
    if (!readId()) await fetchProfile();
    const id = readId();
    if (!id) {
      showToast(
        "Couldn't make your invite link. Check your connection and try again.",
        "error",
      );
      return;
    }
    await shareInvite(userType, id, "settings");
  };

  const handleLogout = () => {
    setShowLogoutModal(true);
  };

  const confirmLogout = async () => {
    if (loggingOut) return;
    // Logging out erases this phone's copy, so anything not saved yet goes
    // up first, and it's their call if it can't.
    const unsaved = () => useUserProfileStore.getState().dirtyFields.size > 0;
    if (unsaved()) {
      setLoggingOut("Saving your changes…");
      let timer: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([
        flushProfileSync().catch(() => {}),
        new Promise<void>((resolve) => {
          timer = setTimeout(resolve, LAST_SAVE_WAIT_MS);
        }),
      ]);
      clearTimeout(timer);
      if (unsaved()) {
        setLoggingOut(null);
        Alert.alert(
          "Some changes aren't saved",
          "Your latest profile edits haven't reached us yet. If you log out now, they'll be lost.",
          [
            {
              text: "Stay logged in",
              style: "cancel",
              onPress: () => setShowLogoutModal(false),
            },
            { text: "Log out anyway", style: "destructive", onPress: logOut },
          ],
        );
        return;
      }
    }
    await logOut();
  };

  const logOut = async () => {
    setLoggingOut("Logging out…");
    trackLogout();
    // While the tokens still work: this also stops push to this phone.
    await signOutOnServer();
    // Reset Mixpanel identity so subsequent events on this device aren't
    // attributed to the previous user.
    resetUser();
    // Log out of RevenueCat so the device reverts to an anonymous RC customer.
    rcReset();
    setShowLogoutModal(false);
    setLoggingOut(null);
    // Clear local auth state and user data
    await clearAuth();
    await clearUserProfileData();
    // Device-level per-user state (reminders, held/daily likes, free request,
    // pending signup flag, first-run intro, check-in stages) — see
    // sessionTeardown.
    await clearPerUserDeviceState();
    // Reset all user-specific store state so the next login starts fresh.
    // Without this, card index, job lists, and onboarding data from the
    // previous session bleed into the new user's experience.
    resetJobsStore();
    clearOnboarding();
    // The React Query cache + two AsyncStorage caches (check-in stage,
    // sponsor-request outcome) are cleared centrally in (tabs)/_layout.tsx's
    // isAuthenticated watcher now — that path also covers a reactive
    // session-expiry logout, which never ran any of this before. clearAuth()
    // above already flips isAuthenticated false, so that effect picks this
    // up without any call needed here.
    router.replace("/splash");
  };

  // Runs AFTER PrivacySecurityScreen's delete step has confirmed the
  // password and the backend has permanently purged the account (POST
  // /api/account/delete/ — the real deletion Apple 5.1.1(v) requires, not
  // the old reversible deactivate). Everything here is local teardown; the
  // server side — including the device-token rows and CDN files — is
  // already gone, so there's no session left to end there.
  const handleAccountDeleted = async () => {
    setShowPrivacySecurity(false);
    trackAccountDeleted();
    resetUser();
    rcReset();
    await clearAuth();
    await clearUserProfileData();
    await clearPerUserDeviceState();
    // Parity with logout — reset jobs store + onboarding data so a
    // re-registration on this device doesn't inherit deck state
    // (card index, session likes/matches) from the deleted account.
    resetJobsStore();
    clearOnboarding();
    // Same centralized cache-clearing as confirmLogout — see the comment
    // there. Arguably more important here: this account is gone for good,
    // so its data lingering in an unscoped cache for whoever uses this
    // device next is not just stale, it's the one copy of that data left
    // anywhere.
    router.replace("/splash");
  };

  // Helper to count missing fields by category
  const getMissingFieldsCount = (category: "personal" | "professional") => {
    if (!profileCompletion) return 0;
    return profileCompletion.missingFields.filter((f) => {
      if (category === "personal") {
        return f.category === "Personal Information";
      } else {
        return f.category !== "Personal Information";
      }
    }).length;
  };

  const personalMissingCount = getMissingFieldsCount("personal");
  const professionalMissingCount = getMissingFieldsCount("professional");

  // Helper to check if a specific field is missing
  const isFieldMissing = (fieldKey: string) => {
    if (!profileCompletion) return false;
    return profileCompletion.missingFields.some((f) => f.field === fieldKey);
  };

  // Render Professional Experience Entry Card
  const renderExperienceCard = (experience: ProfessionalExperience) => {
    const isExpanded = expandedExperience === experience.id;
    const isEditing = editingExperience === experience.id;

    // Validation for required fields
    const isJobTitleMissing = !experience.jobTitle?.trim();
    const isCompanyMissing = !experience.company?.trim();
    const isStartDateMissing = !experience.startDate?.trim();
    const hasRequiredFields =
      !isJobTitleMissing && !isCompanyMissing && !isStartDateMissing;

    const handleSaveExperience = async () => {
      if (!hasRequiredFields) {
        showToast(
          "Add a job title, company and start date before saving.",
          "error",
        );
        return;
      }
      setExpandedExperience(null);
      // Every field edit already reached the store as it was typed (see
      // handleUpdateExperience) — this used to just collapse the card with
      // no network activity at all, so tapping Save gave no real signal
      // that anything had (or hadn't) actually persisted. Flushing here
      // makes Save the real, user-facing checkpoint for this entry.
      await reportSyncOutcome("professional", "Experience saved.");
    };

    return (
      <View key={experience.id} style={styles.entryCard}>
        <TouchableOpacity
          style={styles.entryCardHeader}
          accessibilityRole="button"
          onPress={() =>
            setExpandedExperience(isExpanded ? null : experience.id)
          }
          activeOpacity={0.7}
        >
          <View style={styles.entryCardTitle}>
            <Text style={styles.entryCardMainText}>
              {experience.jobTitle || "New position"}
            </Text>
            <Text style={styles.entryCardSubText}>
              {experience.company || "Company name"}
              {experience.startDate && ` • ${experience.startDate}`}
              {experience.current && " - Present"}
              {!experience.current &&
                experience.endDate &&
                ` - ${experience.endDate}`}
            </Text>
          </View>
          <View style={styles.entryCardActions}>
            <TouchableOpacity
              onPress={(e) => {
                e.stopPropagation();
                handleDeleteExperience(experience.id);
              }}
              style={{ padding: 4 }}
              hitSlop={hitSlopTo44(26, 26)}
              accessibilityRole="button"
              accessibilityLabel="Remove experience"
            >
              <Trash2 size={18} color={Colors.body} />
            </TouchableOpacity>
            <ChevronRight
              color={Colors.body}
              size={20}
              style={{ transform: [{ rotate: isExpanded ? "90deg" : "0deg" }] }}
            />
          </View>
        </TouchableOpacity>

        {isExpanded && (
          <View style={styles.entryCardContent}>
            <View style={styles.entryFieldRow}>
              <View
                style={{ flexDirection: "row", alignItems: "center", gap: 4 }}
              >
                <Text style={styles.entryFieldLabel}>JOB TITLE</Text>
                {isJobTitleMissing && (
                  <Text
                    style={{
                      color: Colors.danger,
                      fontSize: 12,
                      fontFamily: Fonts.sansBold,
                    }}
                  >
                    *REQUIRED
                  </Text>
                )}
              </View>
              <TextInput
                accessibilityLabel="Job title"
                style={[
                  styles.entryFieldInput,
                  isJobTitleMissing && {
                    borderColor: Colors.dangerLight,
                    borderWidth: 2,
                  },
                ]}
                value={experience.jobTitle}
                autoCapitalize="words"
                onChangeText={(text) =>
                  handleUpdateExperience(experience.id, { jobTitle: text })
                }
                placeholder="e.g., Senior Product Manager"
                placeholderTextColor={Colors.muted}
              />
            </View>

            <View style={styles.entryFieldRow}>
              <View
                style={{ flexDirection: "row", alignItems: "center", gap: 4 }}
              >
                <Text style={styles.entryFieldLabel}>COMPANY</Text>
                {isCompanyMissing && (
                  <Text
                    style={{
                      color: Colors.danger,
                      fontSize: 12,
                      fontFamily: Fonts.sansBold,
                    }}
                  >
                    *REQUIRED
                  </Text>
                )}
              </View>
              <TextInput
                accessibilityLabel="Company"
                style={[
                  styles.entryFieldInput,
                  isCompanyMissing && {
                    borderColor: Colors.dangerLight,
                    borderWidth: 2,
                  },
                ]}
                value={experience.company}
                autoCapitalize="words"
                onChangeText={(text) =>
                  handleUpdateExperience(experience.id, { company: text })
                }
                placeholder="e.g., Google"
                placeholderTextColor={Colors.muted}
              />
            </View>

            <View style={styles.entryFieldRow}>
              <View
                style={{ flexDirection: "row", alignItems: "center", gap: 4 }}
              >
                <Text style={styles.entryFieldLabel}>START DATE</Text>
                {isStartDateMissing && (
                  <Text
                    style={{
                      color: Colors.danger,
                      fontSize: 12,
                      fontFamily: Fonts.sansBold,
                    }}
                  >
                    *REQUIRED
                  </Text>
                )}
              </View>
              <TextInput
                accessibilityLabel="Start date"
                style={[
                  styles.entryFieldInput,
                  isStartDateMissing && {
                    borderColor: Colors.dangerLight,
                    borderWidth: 2,
                  },
                ]}
                value={experience.startDate}
                autoCapitalize="words"
                onChangeText={(text) =>
                  handleUpdateExperience(experience.id, { startDate: text })
                }
                placeholder="e.g., Jan 2022"
                placeholderTextColor={Colors.muted}
              />
            </View>

            <View style={styles.checkboxRow}>
              <Switch
                value={experience.current}
                onValueChange={(value) =>
                  handleUpdateExperience(experience.id, {
                    current: value,
                    endDate: value ? "" : experience.endDate,
                  })
                }
                accessibilityLabel="I currently work here"
                {...SWITCH_COLORS}
              />
              <Text style={styles.checkboxLabel}>I currently work here</Text>
            </View>

            {!experience.current && (
              <View style={styles.entryFieldRow}>
                <Text style={styles.entryFieldLabel}>END DATE</Text>
                <TextInput
                accessibilityLabel="End date"
                  style={styles.entryFieldInput}
                  value={experience.endDate}
                  autoCapitalize="words"
                  onChangeText={(text) =>
                    handleUpdateExperience(experience.id, { endDate: text })
                  }
                  placeholder="e.g., Dec 2024"
                  placeholderTextColor={Colors.muted}
                />
              </View>
            )}

            <View style={styles.entryFieldRow}>
              <Text style={styles.entryFieldLabel}>JOB DESCRIPTION</Text>
              <TextInput
                accessibilityLabel="Job description"
                style={[
                  styles.entryFieldInput,
                  { minHeight: 100, textAlignVertical: "top" },
                ]}
                value={experience.description}
                autoCapitalize="sentences"
                onChangeText={(text) =>
                  handleUpdateExperience(experience.id, { description: text })
                }
                placeholder="Describe your responsibilities and achievements..."
                placeholderTextColor={Colors.muted}
                multiline
                numberOfLines={4}
              />
            </View>

            <TouchableOpacity
              style={[
                styles.blackBtn,
                {
                  width: "100%",
                  justifyContent: "center",
                  borderWidth: 0,
                  marginTop: 8,
                },
              ]}
              onPress={handleSaveExperience}
            >
              <Check color={Colors.paper} size={18} />
              <Text style={styles.blackBtnText}>Save</Text>
            </TouchableOpacity>
          </View>
        )}
      </View>
    );
  };

  // Render Education Entry Card
  const renderEducationCard = (education: EducationEntry) => {
    const isExpanded = expandedEducation === education.id;

    // Validation for required fields
    const isDegreeMissing = !education.degree?.trim();
    const isUniversityMissing = !education.university?.trim();
    const isGradYearMissing = !education.graduationYear?.trim();
    const hasRequiredFields =
      !isDegreeMissing && !isUniversityMissing && !isGradYearMissing;

    const handleSaveEducation = async () => {
      if (!hasRequiredFields) {
        showToast(
          "Please fill in Degree, University, and Graduation Year before saving.",
          "error",
        );
        return;
      }
      setExpandedEducation(null);
      // See handleSaveExperience above — same reasoning, same fix.
      await reportSyncOutcome("education", "Education saved.");
    };

    return (
      <View key={education.id} style={styles.entryCard}>
        <TouchableOpacity
          style={styles.entryCardHeader}
          accessibilityRole="button"
          onPress={() => setExpandedEducation(isExpanded ? null : education.id)}
          activeOpacity={0.7}
        >
          <View style={styles.entryCardTitle}>
            <Text style={styles.entryCardMainText}>
              {education.degree || "New Degree"}
            </Text>
            <Text style={styles.entryCardSubText}>
              {education.university || "University Name"}
              {education.major && ` • ${education.major}`}
              {education.graduationYear && ` • ${education.graduationYear}`}
            </Text>
          </View>
          <View style={styles.entryCardActions}>
            <TouchableOpacity
              onPress={(e) => {
                e.stopPropagation();
                handleDeleteEducation(education.id);
              }}
              style={{ padding: 4 }}
              hitSlop={hitSlopTo44(26, 26)}
              accessibilityRole="button"
              accessibilityLabel="Remove education"
            >
              <Trash2 size={18} color={Colors.body} />
            </TouchableOpacity>
            <ChevronRight
              color={Colors.body}
              size={20}
              style={{ transform: [{ rotate: isExpanded ? "90deg" : "0deg" }] }}
            />
          </View>
        </TouchableOpacity>

        {isExpanded && (
          <View style={styles.entryCardContent}>
            <View style={styles.entryFieldRow}>
              <View
                style={{ flexDirection: "row", alignItems: "center", gap: 4 }}
              >
                <Text style={styles.entryFieldLabel}>DEGREE</Text>
                {isDegreeMissing && (
                  <Text
                    style={{
                      color: Colors.danger,
                      fontSize: 12,
                      fontFamily: Fonts.sansBold,
                    }}
                  >
                    *REQUIRED
                  </Text>
                )}
              </View>
              <TextInput
                accessibilityLabel="Degree"
                style={[
                  styles.entryFieldInput,
                  isDegreeMissing && { borderColor: Colors.dangerLight, borderWidth: 2 },
                ]}
                value={education.degree}
                autoCapitalize="words"
                onChangeText={(text) =>
                  handleUpdateEducation(education.id, { degree: text })
                }
                placeholder="e.g., Bachelor of Science, MBA"
                placeholderTextColor={Colors.muted}
              />
            </View>

            <View style={styles.entryFieldRow}>
              <Text style={styles.entryFieldLabel}>MAJOR / FIELD OF STUDY</Text>
              <TextInput
                accessibilityLabel="Major / field of study"
                style={styles.entryFieldInput}
                value={education.major}
                autoCapitalize="words"
                onChangeText={(text) =>
                  handleUpdateEducation(education.id, { major: text })
                }
                placeholder="e.g., Computer Science"
                placeholderTextColor={Colors.muted}
              />
            </View>

            <View style={styles.entryFieldRow}>
              <View
                style={{ flexDirection: "row", alignItems: "center", gap: 4 }}
              >
                <Text style={styles.entryFieldLabel}>UNIVERSITY</Text>
                {isUniversityMissing && (
                  <Text
                    style={{
                      color: Colors.danger,
                      fontSize: 12,
                      fontFamily: Fonts.sansBold,
                    }}
                  >
                    *REQUIRED
                  </Text>
                )}
              </View>
              <TextInput
                accessibilityLabel="University"
                style={[
                  styles.entryFieldInput,
                  isUniversityMissing && {
                    borderColor: Colors.dangerLight,
                    borderWidth: 2,
                  },
                ]}
                value={education.university}
                autoCapitalize="words"
                onChangeText={(text) =>
                  handleUpdateEducation(education.id, { university: text })
                }
                placeholder="e.g., Stanford University"
                placeholderTextColor={Colors.muted}
              />
            </View>

            <View style={styles.entryFieldRow}>
              <View
                style={{ flexDirection: "row", alignItems: "center", gap: 4 }}
              >
                <Text style={styles.entryFieldLabel}>GRADUATION YEAR</Text>
                {isGradYearMissing && (
                  <Text
                    style={{
                      color: Colors.danger,
                      fontSize: 12,
                      fontFamily: Fonts.sansBold,
                    }}
                  >
                    *REQUIRED
                  </Text>
                )}
              </View>
              <TextInput
                accessibilityLabel="Graduation year"
                style={[
                  styles.entryFieldInput,
                  isGradYearMissing && {
                    borderColor: Colors.dangerLight,
                    borderWidth: 2,
                  },
                ]}
                value={education.graduationYear}
                autoCapitalize="none"
                onChangeText={(text) =>
                  handleUpdateEducation(education.id, { graduationYear: text })
                }
                placeholder="e.g., 2020"
                placeholderTextColor={Colors.muted}
                keyboardType="numeric"
              />
            </View>

            <View style={styles.entryFieldRow}>
              <Text style={styles.entryFieldLabel}>GPA (OPTIONAL)</Text>
              <TextInput
                accessibilityLabel="GPA"
                style={styles.entryFieldInput}
                value={education.gpa}
                autoCapitalize="none"
                onChangeText={(text) =>
                  handleUpdateEducation(education.id, { gpa: text })
                }
                placeholder="e.g., 3.9"
                placeholderTextColor={Colors.muted}
                keyboardType="decimal-pad"
              />
            </View>

            <TouchableOpacity
              style={[
                styles.blackBtn,
                {
                  width: "100%",
                  justifyContent: "center",
                  borderWidth: 0,
                  marginTop: 8,
                },
              ]}
              onPress={handleSaveEducation}
            >
              <Check color={Colors.paper} size={18} />
              <Text style={styles.blackBtnText}>Save</Text>
            </TouchableOpacity>
          </View>
        )}
      </View>
    );
  };

  // ── Profile tab (2026-12 redesign) ─────────────────────────────────────
  // Your card on top (edited by tapping the part you want to change), one
  // "Up next" step at a time until it's complete, then nothing but an
  // occasional freshness check. Order, copy and rules: profile/profileSteps.
  const missingKeys = profileCompletion.missingFields.map((f) => f.field);
  const hasResume = userType === "applicant" && resumeOnFile;
  const allSteps = profileSteps({
    role: userType,
    missing: missingKeys,
    promptsAnswered: profileInsights.length,
    hasResume,
  });
  const stepQueue = orderSteps(allSteps, snoozedSteps, pinnedStep);
  const frontStep: StepKey | undefined = stepQueue[0];
  const progress = profileProgress(
    userType,
    missingKeys.length,
    profileInsights.length,
  );
  const cardComplete = progress.done >= progress.total;
  // Only an upload from this session has a date of its own. Otherwise the
  // résumé is at least as old as the profile's last change.
  const resumeMs = isoToMs(resumeLastUpdated ?? resumeProfileChangedAt);
  const nudge =
    confirmedAt === undefined
      ? null
      : freshnessNudge({
          role: userType,
          isComplete: cardComplete,
          hasResume,
          resumeUpdatedAt: resumeMs,
          confirmedAt,
          now: mountedAt,
        });
  const validExperiences = professionalExperiences.filter(
    (e) => e.jobTitle?.trim() && e.company?.trim(),
  );
  const latestCompany =
    (validExperiences.find((e) => e.current) ?? validExperiences[0])?.company ||
    "";
  const bioDraft = bioStarter({
    role: userType,
    title: role,
    company,
    years: yearsExperience,
    latestCompany,
    skills: expertise,
  });
  const promptExample = (() => {
    const examples =
      userType === "applicant"
        ? APPLICANT_PROMPT_EXAMPLES
        : SPONSOR_PROMPT_EXAMPLES;
    const answered = new Set(
      profileInsights.map((p) => p.question.trim().toUpperCase()),
    );
    const q = Object.keys(examples).find((k) => !answered.has(k));
    return q ? { question: q, example: examples[q].replace(/^e\.g\.,\s*/, "") } : null;
  })();

  // Nothing real to show yet: a blank card would read as "your profile is
  // gone" (and invite them to fill it in again).
  const profileReady = profileLoaded || !!name.trim();

  /** Bring a step to the top (tapping a gap on the card). */
  const pinStep = (step: StepKey) => {
    const next = snoozedSteps.filter((k) => k !== step);
    snoozeSteps(next);
    setPinnedStep(step);
  };
  const notNowStep = (step: StepKey) => {
    const next = [...snoozedSteps.filter((k) => k !== step), step];
    snoozeSteps(next);
    if (pinnedStep === step) setPinnedStep(null);
  };
  /** A part of the card was tapped: finish it here if it's a gap, else edit. */
  const editCardPart = (step: StepKey, fallback: () => void) => {
    if (allSteps.includes(step)) pinStep(step);
    else fallback();
  };
  const confirmFresh = () => {
    const now = Date.now();
    setProfileConfirmedAt(profileStoreUserId, now).catch(() => {});
    setConfirmed({ uid: profileStoreUserId, at: now });
  };

  const onStepAction = (action: NextStepAction) => {
    switch (action) {
      case "takePhoto":
        takePhoto({ inline: true });
        return;
      case "pickPhoto":
        pickImage({ inline: true });
        return;
      case "uploadResume":
        trackProfileEditOpened({ section: "resume" });
        handleResumeUpload();
        return;
      case "resumeByHand":
        trackProfileEditOpened({ section: "resume" });
        setShowEditResume(true);
        return;
      case "openPrompts":
        trackProfileEditOpened({ section: "insights" });
        setShowEditInsights(true);
        return;
      case "openBasics":
      case "openSkills":
        trackProfileEditOpened({ section: "personal" });
        setShowEditProfile(true);
        return;
      case "freshConfirm":
        confirmFresh();
        showToast("Thanks. We'll check again in a few months.", "success");
        return;
      case "freshUpdate":
        confirmFresh();
        setShowEditProfile(true);
        return;
    }
  };

  const nextStepKind: NextStepKind | null = frontStep
    ? frontStep
    : nudge === "resume"
      ? "fresh-resume"
      : nudge === "role"
        ? "fresh-role"
        : null;
  const nextStepCopy =
    nextStepKind === "fresh-resume"
      ? {
          eyebrow: "Keep it fresh",
          headline: "Is your résumé still current?",
          facts: `Your profile last changed ${ageInWords(resumeMs, mountedAt)}`,
          explain:
            "If anything changed, upload the new one and we'll update your experience and skills. If not, one tap and we won't ask again for months.",
        }
      : nextStepKind === "fresh-role"
        ? {
            eyebrow: "Keep it fresh",
            headline: role
              ? `Still ${role}${userType === "sponsor" && company ? ` at ${company}` : ""}?`
              : "Is your card still accurate?",
            facts:
              userType === "sponsor"
                ? "Applicants see this on your card"
                : "Sponsors see this on your card",
            explain:
              userType === "sponsor"
                ? "If you've moved, update it so applicants ask the right person. If not, one tap and we'll leave you alone."
                : "If anything changed, update it so sponsors see the real you. If not, one tap and we'll leave you alone.",
          }
        : frontStep
          ? stepCopy(frontStep, userType, {
              promptsAnswered: profileInsights.length,
              missingBasics: profileCompletion.missingFields
                .filter((f) =>
                  ["firstName", "lastName", "role", "email"].includes(f.field),
                )
                .map((f) => f.label),
            })
          : null;

  // Résumé upload/replace pipeline — lives INSIDE the résumé editor now
  // (the hub's ledger RÉSUMÉ row is the single entry point; the old
  // standalone hub section duplicated it). All state/handlers stay in
  // this component (useResumePipeline above); only the JSX moved.
  const resumeUploadSection =
    userType === "applicant" ? (
      <View style={styles.resumeSection}>
                <Text style={styles.resumeSectionLabel}>RÉSUMÉ</Text>

                {/* Idle — document card (on file) or dropzone (none) */}
                {resumeUploadStep === "idle" &&
                  (resumeOnFile ? (
                    <>
                      <View style={styles.docCard}>
                        <View style={styles.docGlyph}>
                          <FileText size={22} color={Colors.ink} strokeWidth={1.75} />
                        </View>
                        <View style={styles.docInfo}>
                          <Text style={styles.docTitle}>Your résumé</Text>
                          <Text style={styles.docMeta}>
                            {resumeLastUpdated
                              ? `Updated ${formatRelativeTime(resumeLastUpdated)}`
                              : "On file"}
                          </Text>
                        </View>
                      </View>
                      <Text style={styles.docCaption}>
                        AI keeps your profile in sync with your résumé.
                      </Text>
                      <View style={styles.docActions}>
                        <TouchableOpacity
                          style={styles.docReplaceBtn}
                          accessibilityRole="button"
                          onPress={handleResumeUpload}
                          activeOpacity={0.75}
                          hitSlop={hitSlopTo44(100, 39)}
                        >
                          <Upload size={15} color={Colors.ink} strokeWidth={2} />
                          <Text style={styles.docReplaceText}>Replace</Text>
                        </TouchableOpacity>
                      </View>
                    </>
                  ) : (
                    <>
                      <TouchableOpacity
                        style={styles.dropzone}
                        accessibilityRole="button"
                        onPress={handleResumeUpload}
                        activeOpacity={0.75}
                      >
                        <View style={styles.dropzoneIcon}>
                          <Upload size={24} color={Colors.ink} strokeWidth={2} />
                        </View>
                        <Text style={styles.dropzoneTitle}>Upload your résumé</Text>
                        <Text style={styles.dropzoneSub}>
                          AI auto-fills your profile · PDF
                        </Text>
                      </TouchableOpacity>
                      <Text style={styles.docCaption}>
                        Or enter your details manually below.
                      </Text>
                    </>
                  ))}

                {/* Uploading state */}
                {resumeUploadStep === "uploading" && (
                  <View style={styles.resumeProgressCard}>
                    <View style={styles.resumeProgressRow}>
                      <ActivityIndicator color={Colors.ink} size="small" />
                      <View style={styles.resumeProgressTextCol}>
                        <Text style={styles.resumeProgressTitle}>
                          Uploading your résumé…
                        </Text>
                        <Text style={styles.resumeProgressSub}>
                          {resumeElapsedSecs < 6
                            ? "Reading your file..."
                            : resumeElapsedSecs < 20
                              ? "Extracting text..."
                              : "Taking a bit longer than usual..."}
                        </Text>
                      </View>
                      <Text style={styles.resumeElapsedText}>
                        {resumeElapsedSecs}s
                      </Text>
                    </View>
                    <TouchableOpacity
                      style={styles.resumeCancelBtn}
                      accessibilityRole="button"
                      onPress={cancelResumeUpload}
                      activeOpacity={0.7}
                      hitSlop={hitSlopTo44(100, 27)}
                    >
                      <X size={12} color={Colors.body} strokeWidth={2.5} />
                      <Text style={styles.resumeCancelText}>Cancel</Text>
                    </TouchableOpacity>
                  </View>
                )}

                {/* Analyzing state */}
                {resumeUploadStep === "analyzing" && (
                  <View style={styles.resumeProgressCard}>
                    <View style={styles.resumeProgressRow}>
                      <ActivityIndicator color={Colors.ink} size="small" />
                      <View style={styles.resumeProgressTextCol}>
                        <Text style={styles.resumeProgressTitle}>
                          AI is reading your résumé…
                        </Text>
                        <Text style={styles.resumeProgressSub}>
                          {resumeElapsedSecs < 10
                            ? "Auto-filling your profile..."
                            : resumeElapsedSecs < 30
                              ? "Classifying your experience..."
                              : resumeElapsedSecs < 60
                                ? "Almost done..."
                                : "Hang tight, deep analysis takes a moment..."}
                        </Text>
                      </View>
                      <Text style={styles.resumeElapsedText}>
                        {resumeElapsedSecs}s
                      </Text>
                    </View>
                    <TouchableOpacity
                      style={styles.resumeCancelBtn}
                      accessibilityRole="button"
                      onPress={cancelResumeUpload}
                      activeOpacity={0.7}
                      hitSlop={hitSlopTo44(100, 27)}
                    >
                      <X size={12} color={Colors.body} strokeWidth={2.5} />
                      <Text style={styles.resumeCancelText}>Cancel</Text>
                    </TouchableOpacity>
                  </View>
                )}

                {/* Done state */}
                {resumeUploadStep === "done" && (
                  <Animated.View
                    entering={FadeInUp.duration(400)}
                    style={styles.resumeSuccessCard}
                  >
                    <View style={styles.resumeSuccessHeader}>
                      <CheckCircle2 size={20} color={Colors.ink} strokeWidth={2.5} />
                      <Text style={styles.resumeSuccessTitle}>Profile updated</Text>
                    </View>
                    {resumeFieldsUpdated.length > 0 && (
                      <>
                        <Text style={styles.resumeSuccessSubtitle}>
                          AI filled in {resumeFieldsUpdated.length} field
                          {resumeFieldsUpdated.length !== 1 ? "s" : ""}:
                        </Text>
                        <View style={styles.resumeUpdatedFields}>
                          {resumeFieldsUpdated.map((field) => (
                            <View key={field} style={styles.resumeFieldPill}>
                              <Text style={styles.resumeFieldPillText}>
                                {formatFieldName(field)}
                              </Text>
                            </View>
                          ))}
                        </View>
                      </>
                    )}
                    <TouchableOpacity
                      style={styles.resumeUploadAgainBtn}
                      accessibilityRole="button"
                      onPress={() => setResumeUploadStep("idle")}
                      hitSlop={hitSlopTo44(100, 20)}
                    >
                      <RefreshCw size={14} color={Colors.body} strokeWidth={2} />
                      <Text style={styles.resumeUploadAgainText}>Upload again</Text>
                    </TouchableOpacity>
                  </Animated.View>
                )}

                {/* Error state */}
                {resumeUploadStep === "error" && (
                  <View style={styles.resumeErrorCard}>
                    <AlertCircle size={18} color={Colors.ink} strokeWidth={2} />
                    <View style={{ flex: 1 }}>
                      <Text style={styles.resumeErrorTitle}>Upload failed</Text>
                      <Text style={styles.resumeErrorSub}>{resumeUploadError}</Text>
                    </View>
                    <TouchableOpacity
                      style={styles.resumeRetryBtn}
                      accessibilityRole="button"
                      onPress={() => setResumeUploadStep("idle")}
                      hitSlop={hitSlopTo44(100, 31)}
                    >
                      <Text style={styles.resumeRetryText}>Retry</Text>
                    </TouchableOpacity>
                  </View>
                )}
              </View>
    ) : null;

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.scrollContent}
      showsVerticalScrollIndicator={false}
      keyboardShouldPersistTaps="always"
    >
      {/* Page head — serif title + the full-card preview */}
      <PageHeader
        lead="Your"
        em="profile."
        subtitle={
          userType === "applicant"
            ? "Your card as sponsors see it. Tap any part to edit."
            : "Your card as applicants see it. Tap any part to edit."
        }
        action={
          !profileReady ? undefined : <HeaderPill
            icon={<Eye size={15} color={Colors.ink} strokeWidth={2} />}
            label="Preview"
            onPress={() => setPreviewOpen(true)}
            accessibilityLabel={
              userType === "applicant"
                ? "Preview your card as sponsors see it"
                : "Preview your card as applicants see it"
            }
          />
        }
      />
      {!profileReady ? (
        <View style={styles.loadNotice}>
          {profileLoadError ? (
            <LoadProblem
              title="Couldn't load your profile"
              body={
                profileLoadError === "offline"
                  ? "You seem to be offline. Your profile is safe, and it'll be here once you're connected."
                  : "Something went wrong on our end. Your profile is safe."
              }
              onRetry={() => {
                ensureProfileLoaded().catch(() => {});
              }}
            />
          ) : (
            <ActivityIndicator
              color={Colors.ink}
              accessibilityLabel="Loading your profile"
            />
          )}
        </View>
      ) : (
      <>
      <ProfileCardHero
        name={profileData.name}
        photoUrl={profileImage}
        roleLine={
          userType === "sponsor"
            ? [role, company].filter((x) => !!x && x.trim()).join(" · ")
            : role
        }
        location={city ? location : ""}
        bio={bio}
        chips={expertise.slice(0, 3)}
        audience={userType === "applicant" ? "sponsors" : "applicants"}
        progress={progress}
        onPhoto={openImagePicker}
        onBasics={() => {
          trackProfileEditOpened({ section: "personal" });
          setShowEditProfile(true);
        }}
        onLocation={() => editCardPart("city", () => setShowEditProfile(true))}
        onBio={() => editCardPart("bio", () => setShowEditProfile(true))}
        onChips={() => editCardPart("skills", () => setShowEditProfile(true))}
        onPreview={() => setPreviewOpen(true)}
      />

      {nextStepKind && nextStepCopy && (
        <ProfileNextStep
          // Remount per step so drafts and inputs start fresh.
          key={nextStepKind}
          kind={nextStepKind}
          role={userType}
          copy={nextStepCopy}
          remaining={frontStep ? stepQueue.length : 1}
          bioDraft={refusedBio ?? bioDraft}
          promptExample={promptExample}
          resume={{
            step: resumeUploadStep,
            elapsedSecs: resumeElapsedSecs,
            error: resumeUploadError,
          }}
          onAction={onStepAction}
          onSaveBio={(text) => handleSaveField("bio", text)}
          onSaveCity={handleSaveLocation}
          onNotNow={frontStep ? () => notNowStep(frontStep) : undefined}
        />
      )}

      {/* The rest of the card, shown as what's there — not as to-do rows. */}
      {userType === "sponsor" && (
        <ProfileSection
          title="Roles you refer for"
          meta={myJobs.length ? String(myJobs.length) : null}
          editLabel={myJobs.length ? "Manage" : "Add"}
          onEdit={() => router.navigate("/(tabs)/jobs")}
        >
          {myJobs.length ? (
            myJobs.slice(0, 3).map((j) => (
              <SectionItem
                key={j.id}
                tile={j.company}
                title={j.title}
                detail={j.company}
                onPress={() => router.navigate("/(tabs)/jobs")}
              />
            ))
          ) : (
            <SectionGap
              text="+ Add a role you can refer for"
              onPress={() => router.navigate("/(tabs)/jobs")}
            />
          )}
          {myJobs.length > 3 ? (
            <Text style={styles.sectionMore}>{`+ ${myJobs.length - 3} more in My Roles`}</Text>
          ) : null}
        </ProfileSection>
      )}
      {userType === "applicant" && (
        <ProfileSection
          title="Experience"
          meta={validExperiences.length ? null : "Missing"}
          metaMissing={!validExperiences.length}
          onEdit={() => {
            trackProfileEditOpened({ section: "resume" });
            setShowEditResume(true);
          }}
        >
          {validExperiences.length ? (
            validExperiences.slice(0, 3).map((e) => (
              <SectionItem
                key={e.id}
                tile={e.company}
                title={e.jobTitle}
                detail={e.current ? `${e.company} · Now` : e.company}
                onPress={() => {
                  trackProfileEditOpened({ section: "resume" });
                  setShowEditResume(true);
                }}
              />
            ))
          ) : (
            <SectionGap
              text="+ Add where you've worked. Sponsors look here before they vouch."
              onPress={() => {
                trackProfileEditOpened({ section: "resume" });
                setShowEditResume(true);
              }}
            />
          )}
        </ProfileSection>
      )}
      {userType === "applicant" && (
        <ProfileSection
          title="Education"
          // A school with no degree or year still counts as missing on the
          // card's progress, so say which it is.
          meta={
            !missingKeys.includes("entries")
              ? null
              : educationEntries.some((e) => e.university?.trim())
                ? "Add degree and year"
                : "Missing"
          }
          metaMissing={missingKeys.includes("entries")}
          onEdit={() => {
            trackProfileEditOpened({ section: "resume" });
            setShowEditResume(true);
          }}
        >
          {educationEntries.some((e) => e.university?.trim()) ? (
            educationEntries
              .filter((e) => e.university?.trim())
              .slice(0, 2)
              .map((e) => (
                <SectionItem
                  key={e.id}
                  tile={e.university}
                  title={e.university}
                  detail={[e.degree, e.major, e.graduationYear].filter((x) => !!x && x.trim()).join(" · ")}
                  onPress={() => {
                    trackProfileEditOpened({ section: "resume" });
                    setShowEditResume(true);
                  }}
                />
              ))
          ) : (
            <SectionGap
              text="+ Add your school"
              onPress={() => {
                trackProfileEditOpened({ section: "resume" });
                setShowEditResume(true);
              }}
            />
          )}
        </ProfileSection>
      )}
      <ProfileSection
        title="Prompts"
        meta={`${Math.min(profileInsights.length, 3)} of 3`}
        metaMissing={profileInsights.length < PROMPTS_NEEDED}
        onEdit={() => {
          trackProfileEditOpened({ section: "insights" });
          setShowEditInsights(true);
        }}
      >
        {profileInsights.slice(0, 3).map((p) => (
          <PromptItem
            key={p.question}
            question={p.question}
            answer={p.answer}
            onPress={() => {
              trackProfileEditOpened({ section: "insights" });
              setShowEditInsights(true);
            }}
          />
        ))}
        {profileInsights.length < PROMPTS_NEEDED ? (
          <SectionGap
            text={
              PROMPTS_NEEDED - profileInsights.length === 1
                ? "+ Answer one more. It fills your card."
                : "+ Answer two prompts. They're how people get to know you."
            }
            onPress={() => {
              trackProfileEditOpened({ section: "insights" });
              setShowEditInsights(true);
            }}
          />
        ) : null}
      </ProfileSection>
      {userType === "applicant" && (
        <ProfileSection
          title="Résumé"
          meta={
            resumeLastUpdated
              ? `Updated ${formatRelativeTime(resumeLastUpdated)}`
              : resumeOnFile
                ? "On file"
                : null
          }
          editLabel={resumeOnFile ? "Update" : "Upload"}
          onEdit={() => {
            trackProfileEditOpened({ section: "resume" });
            setShowEditResume(true);
          }}
        >
          {resumeOnFile ? (
            <Text style={styles.sectionNote}>Keeps your experience and education in sync.</Text>
          ) : (
            <SectionGap
              text="+ Upload your résumé. It fills in the rest for you."
              onPress={() => {
                trackProfileEditOpened({ section: "resume" });
                setShowEditResume(true);
              }}
            />
          )}
        </ProfileSection>
      )}
      <SoftGroup title="Contact">
        <SoftRow
          icon={<User color={Colors.ink} size={17} strokeWidth={1.9} />}
          label="Name, title & contact"
          value={
            personalMissingCount > 0
              ? `${personalMissingCount} missing`
              : userType === "sponsor" && workEmailVerified
                ? "Work email verified"
                : email || "Name, title, email and city"
          }
          missing={personalMissingCount > 0}
          onPress={() => {
            trackProfileEditOpened({ section: "personal" });
            setShowEditProfile(true);
          }}
        />
      </SoftGroup>
      </>
      )}

      {/* Invite, with the reason it helps you. */}
      <PressableScale
        pressedScale={0.985}
        style={styles.inviteCard}
        onPress={() => {
          handleInvite().catch(() => {});
        }}
        accessibilityRole="button"
      >
        <View style={styles.inviteIcon}>
          <UserPlus color={Colors.ink} size={18} strokeWidth={1.9} />
        </View>
        <View style={styles.inviteText}>
          <Text style={styles.inviteTitle}>
            {userType === "applicant"
              ? "Know someone who could refer you?"
              : "Bring a colleague."}
          </Text>
          <Text style={styles.inviteBody}>
            {userType === "applicant"
              ? "Invite them. Once they join as a sponsor, they can refer you right here."
              : `Every sponsor${company ? ` at ${company}` : ""} is one more way in for someone you'd vouch for.`}
          </Text>
        </View>
        <View style={styles.inviteCta}>
          <Text style={styles.inviteCtaText}>Invite</Text>
        </View>
      </PressableScale>

      <Text style={styles.accountTitle} accessibilityRole="header">
        Account
      </Text>
      {/* One account, two sides (docs/DUAL_SIDES.md): switch between them,
          or add the one this account doesn't have yet. */}
      {DUAL_SIDES_ENABLED && authRole ? (
        <AccountSideCard
          roles={authRoles}
          activeRole={authRole}
          company={sponsorData.company}
          canAdd={serverSupportsSides || DUAL_SIDES_PREVIEW}
          onSwitch={(to) => {
            router.navigate("/(tabs)/home");
            switchSide(to, queryClient, "account").catch(() => {});
          }}
          onAdd={() => router.push("/add-side")}
        />
      ) : null}
      <View style={styles.accountGroup}>
        <SoftGroup flush>
          <SoftRow
            tile={false}
            icon={<Bell color={Colors.ink} size={18} strokeWidth={1.9} />}
            label="Notifications"
            value="Matches, messages, referral updates"
            onPress={() => setShowNotifications(true)}
          />
          <SoftRow
            tile={false}
            icon={<Lock color={Colors.ink} size={18} strokeWidth={1.9} />}
            label="Privacy & security"
            value="Sign-in, email, delete account"
            onPress={() => setShowPrivacySecurity(true)}
          />
          <SoftRow
            tile={false}
            icon={<Mail color={Colors.ink} size={18} strokeWidth={1.9} />}
            label="Help & feedback"
            value="Write to the team"
            onPress={async () => {
              trackSupportOpened();
              // false = no mail app configured (fresh phone) — show the plain
              // address instead of a button that silently does nothing.
              const opened = await contactSupport("feedback", profileStoreUserId);
              if (!opened) {
                showToast(`Email us at ${SUPPORT_EMAIL}`, "info");
              }
            }}
          />
          {PREMIUM_ENABLED && (
            <SoftRow
              tile={false}
              icon={<Star color={Colors.ink} size={18} strokeWidth={1.9} />}
              label={isPremium ? "Manage subscription" : "Upgrade to Premium"}
              disabled={isTogglingPremium}
              onPress={async () => {
                if (!isPremium) {
                  setShowPremiumSheet(true);
                  return;
                }
                // Guarded so a fast double-tap can't open two Customer
                // Center sheets before the row reacts.
                setIsTogglingPremium(true);
                try {
                  await presentCustomerCenter();
                } finally {
                  setIsTogglingPremium(false);
                }
              }}
            />
          )}
          {PREMIUM_ENABLED && (
            <SoftRow
              tile={false}
              icon={<RefreshCw color={Colors.ink} size={18} strokeWidth={1.9} />}
              label="Restore purchases"
              disabled={isRestoringPurchases}
              onPress={async () => {
                setIsRestoringPurchases(true);
                try {
                  const restored = await restorePurchases();
                  showToast(
                    restored
                      ? "Subscription restored."
                      : "No active subscription found to restore.",
                    restored ? "success" : "info",
                  );
                } finally {
                  setIsRestoringPurchases(false);
                }
              }}
            />
          )}
        </SoftGroup>
      </View>
      {PREMIUM_ENABLED && (
        <PremiumSheet
          visible={showPremiumSheet}
          trigger="profile_upgrade_row"
          onClose={() => setShowPremiumSheet(false)}
          onUnlocked={() => {}}
        />
      )}
      <TouchableOpacity
        style={styles.logoutLink}
        onPress={handleLogout}
        hitSlop={hitSlopTo44(120, 44)}
        accessibilityRole="button"
      >
        <Text style={styles.logoutText}>Log out</Text>
      </TouchableOpacity>

      {/* Full card, as the other side sees it. */}
      <EditorScreen
        visible={previewOpen}
        onClose={() => setPreviewOpen(false)}
        title={userType === "applicant" ? "How sponsors see you" : "How applicants see you"}
        column="content"
      >
        <ProfilePreview
          userType={userType}
          userId={profileStoreUserId}
          bleed={PREVIEW_BLEED}
          name={name}
          photoUrl={profileImage || ""}
          location={profileData.location}
          bio={bio}
          prompts={profileInsights}
          skills={expertise}
          desiredRole={desiredRoles[0] || ""}
          experiences={professionalExperiences}
          education={educationEntries}
          certifications={certifications}
          languages={languages}
          achievements={achievements}
          jobTitle={role}
          company={company}
        />
      </EditorScreen>

      {/* IMAGE PICKER MODAL */}
      <ProfileActionSheet
        visible={showImagePickerModal}
        title="Profile photo"
        subtitle="Choose how you'd like to add your profile photo"
        primaryLabel="Take photo"
        primaryIcon={<Camera color={Colors.paper} size={18} />}
        onPrimary={() => takePhoto()}
        secondaryLabel="Choose from library"
        secondaryIcon={<ImageIcon color={Colors.ink} size={18} />}
        onSecondary={() => pickImage()}
        onClose={() => setShowImagePickerModal(false)}
      >
        {/* Sponsors only ever see an applicant's photo in the hero card —
            tell them how it's framed BEFORE they crop, not after. */}
        {userType === "applicant" ? <PhotoFramingGuide /> : null}
      </ProfileActionSheet>

      {/* LOGOUT CONFIRMATION MODAL */}
      <ProfileActionSheet
        visible={showLogoutModal}
        title="Log out"
        subtitle="Are you sure you want to log out? You'll need to sign in again to access your account."
        primaryLabel="Log out"
        primaryIcon={<LogOut color={Colors.paper} size={18} />}
        onPrimary={confirmLogout}
        busyLabel={loggingOut}
        secondaryLabel="Cancel"
        onSecondary={() => setShowLogoutModal(false)}
        onClose={() => setShowLogoutModal(false)}
      />

      {/* EDIT PROFILE SCREEN */}
      <EditProfileScreen
        visible={showEditProfile}
        onClose={() => setShowEditProfile(false)}
        userType={userType}
        isFieldMissing={isFieldMissing}
        personalMissingCount={personalMissingCount}
        missingFieldLabels={
          profileCompletion.missingFields
            .filter((f) => f.category === "Personal Information")
            .map((f) => f.label)
        }
        firstName={firstName}
        lastName={lastName}
        role={role}
        company={company}
        yearsAtCompany={userProfileData.professional.yearsAtCompany ?? ""}
        workEmailVerified={workEmailVerified}
        email={email}
        workEmail={workEmail}
        bio={bio}
        location={location}
        expertise={expertise}
        workPreferences={workPreferences}
        desiredRoles={desiredRoles}
        onSaveField={handleSaveField}
        onSaveLocation={handleSaveLocation}
        onAddTag={handleAddTag}
        onRemoveTag={handleRemoveTag}
        onToggleWorkPreference={handleToggleWorkPreference}
      />

      {/* EDIT INSIGHTS MODAL */}
      <EditInsightsModal
        visible={showEditInsights}
        onClose={() => setShowEditInsights(false)}
        insights={profileInsights}
        onChange={handleInsightsChange}
        userType={userType}
      />

      {/* EDIT RESUME SCREEN */}
      <ResumeScreen
        visible={showEditResume}
        onClose={closeResumeEditor}
        uploadSection={resumeUploadSection}
        professionalMissingCount={professionalMissingCount}
        missingFieldLabels={
          profileCompletion.missingFields
            .filter((f) => f.category !== "Personal Information")
            .map((f) => f.label)
        }
        professionalExperiences={professionalExperiences}
        educationEntries={educationEntries}
        certifications={certifications}
        languages={languages}
        achievements={achievements}
        editingField={editingField}
        tempValue={tempValue}
        setTempValue={setTempValue}
        handleEditField={handleEditField}
        handleSaveField={handleSaveField}
        renderExperienceCard={renderExperienceCard}
        renderEducationCard={renderEducationCard}
        renderCertificationCard={renderCertificationCard}
        renderLanguageCard={renderLanguageCard}
        handleAddExperience={handleAddExperience}
        handleAddEducation={handleAddEducation}
        handleAddCertification={handleAddCertification}
        handleAddLanguage={handleAddLanguage}
      />

      {/* PRIVACY & SECURITY SCREEN */}
      <PrivacySecurityScreen
        visible={showPrivacySecurity}
        onClose={() => setShowPrivacySecurity(false)}
        onAccountDeleted={handleAccountDeleted}
      />

      {/* NOTIFICATIONS SCREEN */}
      <NotificationsScreen
        visible={showNotifications}
        onClose={() => setShowNotifications(false)}
        userType={userType}
      />

    </ScrollView>
  );
}

// Edit Insights Modal Component
function EditInsightsModal({
  visible,
  onClose,
  insights,
  onChange,
  userType,
}: {
  visible: boolean;
  onClose: () => void;
  insights: ProfileInsight[];
  onChange: (next: ProfileInsight[]) => void;
  userType: "applicant" | "sponsor";
}) {
  const categories =
    userType === "applicant"
      ? APPLICANT_PROMPT_CATEGORIES
      : SPONSOR_PROMPT_CATEGORIES;
  const examples =
    userType === "applicant"
      ? APPLICANT_PROMPT_EXAMPLES
      : SPONSOR_PROMPT_EXAMPLES;

  return (
    <EditorScreen visible={visible} onClose={onClose} title="Profile prompts">
      <PromptsIntake
        value={insights}
        onChange={onChange}
        categories={categories}
        examples={examples}
        min={2}
        max={3}
        subtitle="Pick prompts that show your personality. Edit or swap anytime."
      />
    </EditorScreen>
  );
}

/** The page column's side padding. */
const PAGE_GUTTER = 28;
/** EditorScreen's content padding — the Preview cancels it so its card
 * gets the deck's own 16pt gutters. */
const PREVIEW_BLEED = 20;


const styles = StyleSheet.create({
  loadNotice: { minHeight: 260, justifyContent: "center" },
  container: {
    flex: 1,
    backgroundColor: Colors.paper,
  },
  scrollContent: {
    // Caps the hub column at 640pt and centers it — on an iPad this used to
    // stretch the rows and résumé cards to the full ~1024pt window width.
    ...contentColumn,
    paddingHorizontal: PAGE_GUTTER,
    paddingTop: 20,
    paddingBottom: 140,
  },
  inviteCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    marginTop: 14,
    padding: 16,
    borderRadius: 20,
    backgroundColor: Glass.group,
  },
  inviteIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: Colors.paper,
  },
  inviteText: { flex: 1 },
  inviteTitle: {
    fontFamily: Fonts.sansSemiBold,
    fontSize: 15,
    color: Colors.ink,
  },
  inviteBody: {
    marginTop: 2,
    fontFamily: Fonts.sans,
    fontSize: 13,
    lineHeight: 18,
    color: Colors.muted,
  },
  inviteCta: {
    minHeight: 32,
    paddingHorizontal: 14,
    borderRadius: 16,
    justifyContent: "center",
    borderWidth: 1,
    borderColor: Colors.borderStrong,
  },
  inviteCtaText: {
    fontFamily: Fonts.sansSemiBold,
    fontSize: 13,
    color: Colors.ink,
  },
  // Title → rows is the same 10pt every other SoftGroup section uses (the
  // group's own marginTop). It used to stack this marginBottom, a wrapper
  // margin and SoftGroup's section margin: ~56pt of air under "Account".
  sectionMore: { fontFamily: Fonts.sansMedium, fontSize: 13, color: Colors.muted, marginTop: 4 },
  sectionNote: { fontFamily: Fonts.sans, fontSize: 14, lineHeight: 20, color: Colors.muted },
  accountTitle: {
    marginTop: 30,
    marginBottom: 0,
    fontFamily: Fonts.sansSemiBold,
    fontSize: 12,
    letterSpacing: 2,
    textTransform: "uppercase",
    color: Colors.muted,
  },
  accountGroup: {},
  logoutLink: {
    alignSelf: "center",
    marginTop: 26,
    minHeight: 44,
    justifyContent: "center",
  },
  logoutText: {
    fontFamily: Fonts.sansMedium,
    fontSize: 15,
    color: Colors.danger,
  },
  blackBtn: {
    flexDirection: "row",
    backgroundColor: Colors.ink,
    paddingVertical: 12,
    paddingHorizontal: 20,
    borderRadius: 25,
    alignItems: "center",
    gap: 8,
    position: "relative",
  },
  blackBtnText: {
    color: Colors.paper,
    fontFamily: Fonts.sansBold,
    fontSize: 14,
  },
  entryCard: {
    backgroundColor: Colors.offWhite,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.border,
    marginBottom: 16,
    overflow: "hidden",
  },
  entryCardHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    padding: 16,
    backgroundColor: Colors.paper,
  },
  entryCardTitle: {
    flex: 1,
    gap: 4,
  },
  entryCardMainText: {
    fontSize: 16,
    fontFamily: Fonts.sansBold,
    color: Colors.ink,
  },
  entryCardSubText: {
    fontSize: 13,
    fontFamily: Fonts.sansSemiBold,
    color: Colors.body,
  },
  entryCardActions: {
    flexDirection: "row",
    gap: 8,
    alignItems: "center",
  },
  entryCardContent: {
    padding: 16,
    paddingTop: 8,
    gap: 16,
  },
  entryFieldRow: {
    gap: 6,
  },
  entryFieldLabel: {
    fontSize: 12,
    fontFamily: Fonts.sansBold,
    color: Colors.body,
    letterSpacing: 0.5,
    textTransform: "uppercase",
    marginBottom: 4,
  },
  entryFieldInput: {
    backgroundColor: Colors.paper,
    padding: 12,
    borderRadius: 10,
    fontFamily: Fonts.sans,
    fontSize: 14,
    color: Colors.ink,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  checkboxRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    paddingVertical: 8,
  },
  checkboxLabel: {
    fontSize: 14,
    fontFamily: Fonts.sansSemiBold,
    color: Colors.ink,
  },
  resumeSection: {
    marginBottom: 24,
  },
  resumeSectionLabel: {
    fontSize: 12,
    fontFamily: Fonts.sansBold,
    color: Colors.muted,
    letterSpacing: 0.8,
    textTransform: "uppercase",
    marginBottom: 14,
  },
  docCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    backgroundColor: Colors.offWhite,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: 16,
  },
  docGlyph: {
    width: 48,
    height: 48,
    borderRadius: 12,
    backgroundColor: Colors.paper,
    borderWidth: 1,
    borderColor: Colors.border,
    alignItems: "center",
    justifyContent: "center",
  },
  docInfo: { flex: 1, gap: 3 },
  docTitle: { fontSize: 16, fontFamily: Fonts.sansBold, color: Colors.ink },
  docMeta: { fontSize: 13, color: Colors.muted, fontFamily: Fonts.sansMedium },
  docCaption: {
    fontFamily: Fonts.sans,
    fontSize: 13,
    color: Colors.body,
    lineHeight: 18,
    marginTop: 12,
  },
  docActions: {
    flexDirection: "row",
    alignItems: "center",
    marginTop: 14,
  },
  docReplaceBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderWidth: 1,
    borderColor: Colors.ink,
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 16,
  },
  docReplaceText: { fontSize: 14, fontFamily: Fonts.sansBold, color: Colors.ink },
  dropzone: {
    borderWidth: 1.5,
    borderStyle: "dashed",
    borderColor: Colors.borderStrong,
    borderRadius: 18,
    paddingVertical: 32,
    paddingHorizontal: 24,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: Colors.offWhite,
  },
  dropzoneIcon: {
    width: 56,
    height: 56,
    borderRadius: 16,
    backgroundColor: Colors.border,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 14,
  },
  dropzoneTitle: { fontSize: 16, fontFamily: Fonts.sansBold, color: Colors.ink },
  dropzoneSub: { fontFamily: Fonts.sans, fontSize: 13, color: Colors.muted, marginTop: 6 },
  resumeProgressCard: {
    flexDirection: "column",
    gap: 12,
    backgroundColor: Colors.offWhite,
    padding: 16,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  resumeProgressRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
  },
  resumeProgressTextCol: {
    flex: 1,
    gap: 4,
  },
  resumeProgressTitle: {
    fontSize: 14,
    fontFamily: Fonts.sansBold,
    color: Colors.ink,
  },
  resumeProgressSub: {
    fontSize: 12,
    color: Colors.muted,
    fontFamily: Fonts.sansSemiBold,
  },
  resumeElapsedText: {
    fontSize: 12,
    fontFamily: Fonts.sansBold,
    color: Colors.faint,
    minWidth: 28,
    textAlign: "right",
  },
  resumeCancelBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    alignSelf: "flex-start",
    paddingVertical: 5,
    paddingHorizontal: 10,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    backgroundColor: Colors.paper,
  },
  resumeCancelText: {
    fontSize: 12,
    fontFamily: Fonts.sansSemiBold,
    color: Colors.body,
  },
  resumeSuccessCard: {
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 14,
    padding: 16,
    gap: 10,
  },
  resumeSuccessHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
  },
  resumeSuccessTitle: {
    fontSize: 15,
    fontFamily: Fonts.sansBold,
    color: Colors.ink,
  },
  resumeSuccessSubtitle: {
    fontSize: 13,
    color: Colors.body,
    fontFamily: Fonts.sansSemiBold,
  },
  resumeUpdatedFields: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 6,
  },
  resumeFieldPill: {
    backgroundColor: Colors.surface,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  resumeFieldPillText: {
    fontSize: 11,
    fontFamily: Fonts.sansBold,
    color: Colors.ink,
  },
  resumeUploadAgainBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    alignSelf: "flex-start",
    paddingTop: 4,
  },
  resumeUploadAgainText: {
    fontSize: 13,
    color: Colors.body,
    fontFamily: Fonts.sansSemiBold,
  },
  resumeErrorCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    backgroundColor: Colors.offWhite,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 14,
    padding: 14,
  },
  resumeErrorTitle: {
    fontSize: 13,
    fontFamily: Fonts.sansBold,
    color: Colors.ink,
    marginBottom: 2,
  },
  resumeErrorSub: {
    fontSize: 12,
    color: Colors.body,
    fontFamily: Fonts.sansSemiBold,
  },
  resumeRetryBtn: {
    backgroundColor: Colors.ink,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
  },
  resumeRetryText: {
    color: Colors.paper,
    fontSize: 12,
    fontFamily: Fonts.sansBold,
  },
});
