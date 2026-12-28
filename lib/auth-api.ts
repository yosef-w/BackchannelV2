import { api } from "./api";
import type {
  AutofillData,
  SyncableField,
} from "@/stores/useUserProfileStore";

/**
 * The username sent at registration. Nobody ever sees or types it, but the
 * backend requires it to be unique, and two people can share the part of
 * their email before the @ (jane.doe@gmail.com, jane.doe@yahoo.com): sent
 * bare, the second one could never sign up. So: that part, kept to the
 * characters the backend uses for its own usernames, plus a random suffix.
 */
export function usernameForEmail(email: string): string {
  const base =
    email
      .trim()
      .split("@")[0]
      .replace(/[^A-Za-z0-9._-]/g, "")
      .slice(0, 30) || "user";
  let suffix = "";
  while (suffix.length < 8) suffix += Math.random().toString(36).slice(2);
  return `${base}_${suffix.slice(0, 8)}`;
}

/**
 * 🔐 Authentication API Response Types
 */
export interface LoginResponse {
  user_id: string;
  email: string;
  access_token: string;
  refresh_token: string;
  /** The side to open on. */
  role: "Applicant" | "Sponsor";
  /** Every side the account holds (docs/DUAL_SIDES.md); absent on a
   * backend that predates dual sides. */
  roles?: string[] | null;
}

export interface RegisterResponse {
  user_id: string;
  profile_id: string;
  email: string;
  username: string;
  access_token: string;
  refresh_token: string;
  role: "Applicant" | "Sponsor";
}

export interface CreateProfileRequest {
  userType: "applicant" | "sponsor";
  firstName: string;
  lastName: string;
  email: string;
  password: string;
  /** Role-specific questionnaire blob — echoed back by the register
   * endpoints; shape varies by role and questionnaire version. */
  profileData: Record<string, unknown>;
}

/**
 * SSO — response from `POST /api/auth/sso/`. Shape verified against the
 * implemented backend (`services/sso.py` on their develop branch, PR #152;
 * frontend contract doc: their `docs/FRONTEND_SSO_HANDOFF_2026-08-04.md`).
 * Deliberately login-shaped (same token pair `LoginResponse` carries) plus
 * routing flags: `is_new_user` distinguishes "just created" from "found
 * and logged in" (analytics only); `needs_onboarding` is what the app
 * actually routes on — true for a role-less account, false once a role is
 * attached. `has_password` drives the Privacy & Security screen's
 * "Set a Password" UX (a pure-SSO account can't use the password-gated
 * change-email/change-password/delete flows until one is set via the
 * forgot-password flow).
 */
export interface SsoLoginResponse {
  user_id: string;
  email: string;
  /** Null for a role-less (needs_onboarding: true) account. */
  role: "Applicant" | "Sponsor" | null;
  access_token: string;
  refresh_token: string;
  is_new_user: boolean;
  needs_onboarding: boolean;
  has_password: boolean;
  /** Every side the account holds (docs/DUAL_SIDES.md); may be absent. */
  roles?: string[] | null;
}

/**
 * Payload for `POST /api/auth/complete-onboarding/` — verified against the
 * implemented backend (`services/sso.py:complete_onboarding`, PR #152).
 * `role` is CAPITALIZED (the backend rejects anything but exactly
 * 'Applicant'/'Sponsor'), and the sponsor answer fields use the SAME wire
 * conventions `createProfile()` below already sends to
 * `/api/register-sponsor/`: `open_to_referrals`/`referral_experience` are
 * booleans, `financial_reward` is the literal string "yes"/"no" (the
 * backend compares `== 'yes'`). `first_name`/`last_name` are optional
 * top-ups: the SSO exchange usually stored them already, but Apple only
 * sends the name once ever, so anything captured in the questionnaire is
 * worth forwarding. Sponsor `company` + `job_title` are REQUIRED (400
 * without them).
 */
export type CompleteSsoOnboardingRequest =
  | {
      role: "Applicant";
      first_name?: string;
      last_name?: string;
      industry?: string;
      current_role?: string;
      positions?: string[];
      skills?: string[];
      insights?: { question: string; answer: string }[];
      work_preferences?: string[];
    }
  | {
      role: "Sponsor";
      first_name?: string;
      last_name?: string;
      company: string;
      job_title: string;
      duration?: string;
      open_to_referrals?: boolean;
      referral_experience?: boolean;
      financial_reward?: "yes" | "no";
      insights?: { question: string; answer: string }[];
      work_email?: string;
    };

/** `POST /api/auth/complete-onboarding/`'s 201 body. */
export interface CompleteSsoOnboardingResponse {
  user_id: string;
  profile_id: string;
  role: "Applicant" | "Sponsor";
  message: string;
}

/**
 * Payload for `POST /api/profile/roles/` — adds the OTHER side to an
 * account that already has one (docs/DUAL_SIDES.md). Deliberately the same
 * shape as CompleteSsoOnboardingRequest: the backend can reuse that
 * endpoint's validation and profile-row creation, minus the "one-shot"
 * guard.
 */
export type AddRoleRequest = CompleteSsoOnboardingRequest;

/** `POST /api/profile/roles/`'s body (201 created, 200 already held). */
export interface AddRoleResponse {
  role: "Applicant" | "Sponsor";
  /** Every side the account now holds. */
  roles: ("Applicant" | "Sponsor")[];
  profile_id?: string;
  message?: string;
}

export interface UpdateProfileRequest {
  personal?: {
    firstName?: string;
    lastName?: string;
    email?: string;
    phone?: string;
    portfolio?: string;
    address?: {
      street?: string;
      city?: string;
      state?: string;
      zip?: string;
      country?: string;
    };
  };
  professional?: {
    title?: string;
    currentRole?: string;
    yearsExperience?: string;
    summary?: string;
    desiredSalary?: string;
    availableStartDate?: string;
    targetIndustry?: string;
    seekingPosition?: string;
  };
  education?: {
    degree?: string;
    major?: string;
    university?: string;
    graduationYear?: string;
    gpa?: string;
  };
  preferences?: {
    workAuthorization?: string;
    willingToRelocate?: string;
    requiresSponsorship?: string;
    securityClearance?: string;
  };
  demographics?: {
    gender?: string;
    ethnicity?: string;
    veteran?: string;
    disability?: string;
  };
  skills?: string[];
  insights?: { question: string; answer: string }[];
  resumeUrl?: string | null;
}

/**
 * A raw resume entry as the backend stores it. App-saved entries carry the
 * camelCase fields directly; AI-classified entries use the legacy
 * title/school/year/dates variants — loadFromProfile's mappers normalize
 * both.
 */
export interface RawExperienceRow {
  id?: string;
  jobTitle?: string;
  /** Legacy AI-classified variant of jobTitle. */
  title?: string;
  company?: string;
  startDate?: string;
  endDate?: string;
  current?: boolean;
  /** Legacy combined range, e.g. "2022 – Present". */
  dates?: string;
  description?: string;
}

export interface RawEducationRow {
  id?: string;
  degree?: string;
  major?: string;
  university?: string;
  /** Legacy AI-classified variant of university. */
  school?: string;
  graduationYear?: string;
  /** Legacy AI-classified variant of graduationYear. */
  year?: string;
  gpa?: string;
}

/**
 * GET /api/profile/ as the backend ACTUALLY returns it — UPPERCASE columns
 * from the Postgres adapter plus role-specific sub-objects whose JSONB
 * fields may arrive as JSON-encoded strings (pg_utils casts JSONB → TEXT,
 * PR #25); consumers parse them tolerantly. This replaced an aspirational
 * camelCase interface that never matched the wire format (every consumer
 * was reading through `as any`).
 */
export interface ProfileResponse {
  USER_ID?: string;
  IS_SPONSOR?: boolean;
  /** The account's role. Null until an Apple/Google sign-up picks one —
   * IS_SPONSOR is false then too, so it can't tell the two apart. */
  ROLE_TYPE?: string | null;
  /** Every side the account holds (docs/DUAL_SIDES.md). Absent on a
   * backend that predates dual sides — then IS_SPONSOR is the one role. */
  ROLES?: string[] | null;
  /** Server-side entitlement from the RevenueCat webhook (audit record;
   *  the app's premium state still comes from the RevenueCat SDK). */
  IS_PREMIUM?: boolean;
  PREMIUM_EXPIRES_AT?: string | null;
  FIRST_NAME?: string | null;
  LAST_NAME?: string | null;
  EMAIL?: string | null;
  PHONE_NUMBER?: string | null;
  PHOTO_URL?: string | null;
  PORTFOLIO_URL?: string | null;
  BIO?: string | null;
  STREET?: string | null;
  /** Combined "City, ST" string. */
  LOCATION?: string | null;
  ZIP?: string | null;
  COUNTRY?: string | null;
  ACHIEVEMENTS?: string | null;
  NOTIFICATION_PREFERENCES?: string | Record<string, boolean> | null;
  applicant_profile?: {
    INDUSTRY?: string | null;
    CURRENT_ROLE?: string | null;
    YEARS_EXPERIENCE?: string | null;
    SKILLS?: string | string[] | null;
    DESIRED_ROLES?: string | string[] | null;
    /** The position(s) given at sign-up; what matching reads. */
    POSITIONS?: string | string[] | null;
    WORK_PREFERENCES?: string | string[] | null;
    PROFESSIONAL_EXPERIENCES?: string | RawExperienceRow[] | null;
    EDUCATION_ENTRIES?: string | RawEducationRow[] | null;
    CERTIFICATIONS?:
      | string
      | { name: string; organization: string; year: string }[]
      | null;
    LANGUAGES?:
      | string
      | { language: string; proficiency: string }[]
      | null;
    INSIGHTS?: string | { question?: string; answer?: string }[] | null;
    ACHIEVEMENTS?: string | null;
    /** This side's own bio (docs/DUAL_SIDES.md §7). Present only on a
     * backend with dual sides; the top-level BIO is used otherwise. */
    BIO?: string | null;
  };
  sponsor_profile?: {
    COMPANY?: string | null;
    JOB_TITLE?: string | null;
    WORK_EMAIL?: string | null;
    WORK_EMAIL_VERIFIED?: boolean;
    /** Time at COMPANY as answered at sign-up, e.g. "1-3 years". */
    DURATION?: string | null;
    SKILLS?: string | string[] | null;
    COMPANIES_CAN_REFER_TO?: string | string[] | null;
    INSIGHTS?: string | { question?: string; answer?: string }[] | null;
    /** This side's own bio — see applicant_profile.BIO. */
    BIO?: string | null;
  };
}

/**
 * 🔐 Authentication API Calls
 */
export const authApi = {
  /**
   * Login with email and password
   */
  login: async (email: string, password: string): Promise<LoginResponse> => {
    const response = await api.post<LoginResponse>(
      "/api/login/",
      { email, password },
      true,
    ); // Skip auth header
    return response;
  },

  /**
   * SSO sign-in/sign-up. `identityToken` is the provider's JWT/OIDC token
   * from the native SDK (never anything we construct client-side — the
   * backend verifies it against the provider's public keys before trusting
   * any claim in it). `fullName` is Apple-only, and only ever populated on
   * a user's FIRST authorization with this app — always forwarded when
   * present since it cannot be recovered later. `authorizationCode` is
   * Apple-only but sent on EVERY sign-in: the backend exchanges it for a
   * refresh token so it can honor Apple's mandated credential revoke when
   * the user deletes their account.
   *
   * Error statuses worth knowing (all bodies are `{error: string}`, which
   * lib/api.ts surfaces as the thrown Error's message): 400 Apple-shared-
   * no-email (message contains recovery steps), 401 bad token, 409 email
   * exists but provider didn't verify it (log in with password instead),
   * 503 provider not configured server-side.
   */
  ssoLogin: async (
    provider: "apple" | "google",
    identityToken: string,
    apple?: {
      fullName?: { givenName?: string | null; familyName?: string | null };
      authorizationCode?: string | null;
    },
  ): Promise<SsoLoginResponse> => {
    return api.post<SsoLoginResponse>(
      "/api/auth/sso/",
      {
        provider,
        identity_token: identityToken,
        ...(apple?.fullName ? { full_name: apple.fullName } : {}),
        ...(apple?.authorizationCode
          ? { authorization_code: apple.authorizationCode }
          : {}),
      },
      true, // Skip auth header — this call IS the auth
    );
  },

  /**
   * Attaches a role + role-profile to an already-authenticated, role-less
   * SSO account (built backend-side in PR #152). One-shot: returns 400
   * ("Onboarding is already complete for this account") once a role is
   * set. Authenticated (no skipAuth) — the tokens from ssoLogin() are
   * already in the store by the time this is called. No token refresh
   * needed afterward: the backend reads roles server-side per request.
   */
  completeSsoOnboarding: async (
    payload: CompleteSsoOnboardingRequest,
  ): Promise<CompleteSsoOnboardingResponse> => {
    return api.post<CompleteSsoOnboardingResponse>(
      "/api/auth/complete-onboarding/",
      payload,
    );
  },

  /**
   * Adds the other side to an account that already has one — a sponsor
   * starting a job search, or an applicant who can now refer people
   * (docs/DUAL_SIDES.md). Authenticated; no new tokens are issued, since
   * every request already names its side in the X-Active-Role header.
   * 201 when the side is created, 200 when it already existed (a retry
   * after a lost response); 404 while the backend's DUAL_SIDES_ENABLED is
   * off, 403 for an applicant or any role other than "Applicant".
   */
  addRole: async (payload: AddRoleRequest): Promise<AddRoleResponse> => {
    return api.post<AddRoleResponse>("/api/profile/roles/", payload);
  },

  /**
   * What's waiting on EACH side the account holds — feeds the counts in
   * the side switcher (docs/DUAL_SIDES.md). Unlike every other read this
   * is not scoped to the active side. Returned raw: lib/sides'
   * parseSidesSummary tolerates the shape. 404 while the backend's
   * DUAL_SIDES_ENABLED is off (the query is only enabled once the profile
   * carries ROLES, so that doesn't happen in practice).
   */
  getSidesSummary: async (): Promise<unknown> => {
    return api.get<unknown>("/api/profile/roles/summary/");
  },

  /**
   * completeSsoOnboarding, treating the backend's 400 "Onboarding is
   * already complete" as success. The endpoint is one-shot: if the server
   * attached the role but the response was lost (timeout, flaky signal),
   * every retry returns that 400 — and without this the user is stuck on
   * the step for good, with nothing but killing the app to get out.
   * `userId` fills the synthesized response (the real one carries it).
   */
  completeSsoOnboardingIdempotent: async (
    payload: CompleteSsoOnboardingRequest,
    userId: string,
  ): Promise<CompleteSsoOnboardingResponse> => {
    try {
      return await authApi.completeSsoOnboarding(payload);
    } catch (err) {
      if (err instanceof Error && /already complete/i.test(err.message)) {
        return {
          user_id: userId,
          profile_id: "",
          role: payload.role,
          message: err.message,
        };
      }
      throw err;
    }
  },

  /**
   * Register new applicant (used during questionnaire)
   */
  register: async (
    firstName: string,
    lastName: string,
    email: string,
    password: string,
  ): Promise<RegisterResponse> => {
    const username = usernameForEmail(email);
    return api.post<RegisterResponse>(
      "/api/register/",
      {
        username,
        first_name: firstName,
        last_name: lastName,
        email,
        password,
        role: "Applicant",
      },
      true,
    );
  },

  /**
   * Register new sponsor
   */
  registerSponsor: async (
    firstName: string,
    lastName: string,
    email: string,
    password: string,
  ): Promise<RegisterResponse> => {
    const username = usernameForEmail(email);
    return api.post<RegisterResponse>(
      "/api/register-sponsor/",
      {
        username,
        first_name: firstName,
        last_name: lastName,
        email,
        password,
        role: "Sponsor",
      },
      true,
    );
  },

  /**
   * Create complete user profile with onboarding data
   * Maps frontend questionnaire data to backend registration endpoints
   */
  createProfile: async (
    data: CreateProfileRequest,
  ): Promise<RegisterResponse> => {
    const username = usernameForEmail(data.email);

    const basePayload = {
      username,
      first_name: data.firstName,
      last_name: data.lastName,
      email: data.email,
      password: data.password,
    };

    if (data.userType === "applicant") {
      // Call applicant registration endpoint
      return api.post<RegisterResponse>(
        "/api/register/",
        {
          ...basePayload,
          role: "Applicant",
          industry: data.profileData?.targetIndustry,
          current_role: data.profileData?.currentRole,
          positions: data.profileData?.seekingPosition
            ? [data.profileData.seekingPosition]
            : [],
          skills: data.profileData?.skills || [],
          insights: data.profileData?.insights || [],
          work_preferences: data.profileData?.workPreferences || [],
        },
        true,
      );
    } else {
      // Call sponsor registration endpoint
      return api.post<RegisterResponse>(
        "/api/register-sponsor/",
        {
          ...basePayload,
          role: "Sponsor",
          company: data.profileData?.company,
          job_title: data.profileData?.jobTitle,
          duration: data.profileData?.yearsAtCompany,
          open_to_referrals:
            data.profileData?.openToReferrals === "Yes, absolutely",
          referral_experience: data.profileData?.pastReferrals === "Frequently",
          financial_reward:
            data.profileData?.referralBonus === "Yes" ? "yes" : "no",
          insights: data.profileData?.insights || [],
          work_email: data.profileData?.workEmail,
        },
        true,
      );
    }
  },

  /**
   * Logout current session
   */
  logout: async (): Promise<void> => {
    return api.post<void>("/api/logout/");
  },

  /**
   * Refresh access token using refresh token
   */
  refreshToken: async (
    refreshToken: string,
  ): Promise<{ access: string; refresh?: string }> => {
    return api.post<{ access: string; refresh?: string }>(
      "/api/token/refresh/",
      {
        refresh: refreshToken,
      },
      true,
    ); // Skip auth header for token refresh
  },

  /**
   * Permanently delete the current account and ALL its data (Apple 5.1.1(v)).
   * Distinct from POST /api/profile/deactivate/ (reversible hide) — this runs
   * the backend's full per-table purge and removes uploaded files from CDN
   * storage. Requires the user's current password; the backend returns 401
   * "Password is incorrect" on a mismatch (note: the API client's
   * refresh-on-401 interceptor will burn one token refresh + retry before
   * that error surfaces — harmless, and the retry returns the same message).
   * Passing the refresh token lets the backend blacklist it.
   */
  deleteAccount: async (
    password: string,
    refreshToken?: string | null,
  ): Promise<{ message: string }> => {
    return api.post<{ message: string }>("/api/account/delete/", {
      password,
      ...(refreshToken ? { refresh_token: refreshToken } : {}),
    });
  },

  /**
   * Deletes an account that has no password (Apple/Google-only) — the
   * password form has nothing to confirm against. Backend contract per
   * docs/BACKEND_CHANGES_NEEDED.md §W #3 (Apple Guideline 5.1.1(v)):
   * re-verifies against a FRESH identity token from the same provider
   * (must resolve to the same sso_identities row as the caller's
   * user_id), then runs the same purge as the password path. Live in
   * production since backend PR #158. Errors: 401 invalid token, 403 the
   * token belongs to a different account, 503 provider unavailable.
   */
  deleteAccountWithSso: async (
    provider: "apple" | "google",
    identityToken: string,
    refreshToken?: string | null,
  ): Promise<{ message: string }> => {
    return api.post<{ message: string }>("/api/account/delete/", {
      provider,
      identity_token: identityToken,
      ...(refreshToken ? { refresh_token: refreshToken } : {}),
    });
  },

  /**
   * Request password reset
   */
  forgotPassword: async (email: string): Promise<{ message: string }> => {
    return api.post<{ message: string }>("/api/forgot-password/", { email });
  },

  /**
   * Reset password with token
   */
  resetPassword: async (
    token: string,
    newPassword: string,
  ): Promise<{ message: string }> => {
    return api.post<{ message: string }>("/api/reset-password/", {
      token,
      newPassword,
    });
  },

  /**
   * Verify a user's email using the JWT token from the verification email link.
   * Idempotent — verifying twice returns success both times.
   * No auth header required (the token in the body carries identity).
   * PR #38 (2026-04-30).
   */
  verifyEmail: async (token: string): Promise<{ message: string }> => {
    return api.post<{ message: string }>(
      "/api/auth/verify-email/",
      { token },
      true,
    );
  },

  /**
   * Re-send the verification email. Always returns 200 regardless of whether
   * the email exists or is already verified (anti-enumeration). Rate-limited
   * to 5 requests/hour per IP.
   * PR #38 (2026-04-30).
   */
  resendVerificationEmail: async (
    email: string,
  ): Promise<{ message: string }> => {
    return api.post<{ message: string }>(
      "/api/auth/resend-verification/",
      { email },
      true,
    );
  },

  /**
   * Send a work-email verification link to a sponsor's claimed company email.
   * Distinct from the login-email verification — this proves "Jane actually
   * works at Stripe" by emailing the address she claims. The verify-email
   * endpoint then branches on the JWT's `purpose` claim to flip
   * `sponsor_profiles.work_email_verified`.
   *
   * Auth: required (sponsor session). Rate-limited 5/hour per user.
   * PR #42.
   */
  sendWorkEmailVerification: async (
    workEmail: string,
  ): Promise<{ message: string }> => {
    return api.post<{ message: string }>(
      "/api/auth/verify-work-email/send/",
      { work_email: workEmail },
    );
  },
  /**
   * Persist a sponsor's work email to `sponsor_profiles.work_email` and mark
   * `work_email_verified = FALSE` server-side. Separate from the
   * verification-link send because the send endpoint only embeds the email
   * in a JWT — the DB column itself isn't written until the user clicks the
   * verification link. Call this in tandem with `sendWorkEmailVerification`
   * when the user updates their work email from the verification modal so
   * the backend reflects the new address immediately (unverified), and on
   * link-click it gets re-saved as verified.
   *
   * Backend: PATCH /api/profile/sponsor/update/ (accepts `work_email`).
   */
  updateWorkEmail: async (
    workEmail: string,
  ): Promise<{ message: string; updated_fields: string[] }> => {
    return api.patch<{ message: string; updated_fields: string[] }>(
      "/api/profile/sponsor/update/",
      { work_email: workEmail },
    );
  },
  /**
   * Fetch current user's profile
   * Backend endpoint: GET /api/profile/
   */
  getProfile: async (): Promise<ProfileResponse> => {
    const response = await api.get<ProfileResponse>("/api/profile/");
    return response;
  },

  /**
   * Update user profile (partial update)
   * Routes to the correct backend endpoint(s) based on user role:
   *   - PATCH /api/profile/update/            → general fields (name, phone, bio, address…)
   *   - PATCH /api/profile/applicant/update/  → applicant-specific fields
   *   - PATCH /api/profile/sponsor/update/    → sponsor-specific fields
   *
   * `dirtyFields` gates which top-level groups are included. Each group is
   * sent IN FULL (every subfield, even now-empty ones) rather than only the
   * truthy ones — the previous version guarded every field with `if (x)`,
   * so clearing a field to "" or [] never reached the backend and
   * fetchFromBackend's merge would resurrect the "deleted" value on the
   * next profile fetch. Since `dirtyFields` already scopes this call to
   * fields the user actually just edited, sending them unconditionally is
   * safe — an untouched field's group is simply omitted from the payload,
   * so it can't be accidentally blanked out by an unrelated sync.
   */
  updateProfile: async (
    data: AutofillData,
    dirtyFields: Set<SyncableField>,
  ): Promise<{ message: string }> => {
    // ── 1. Build the general-user-profile payload ─────────────────────────
    const basePayload: Record<string, unknown> = {};
    if (dirtyFields.has("personal")) {
      // Names are the one exception to "send dirty groups in full": there is
      // no clear-your-name flow, so an empty value here is never a deletion —
      // it means the local store hasn't been populated yet (fresh install,
      // pre-fetch race). Sending it would erase the user's real name
      // server-side, which is exactly what happened when login seeded a
      // blank personal group and the sync pushed it. Every other field in
      // this group IS legitimately clearable and stays unconditional.
      if (data.personal.firstName?.trim()) {
        basePayload.first_name = data.personal.firstName;
      }
      if (data.personal.lastName?.trim()) {
        basePayload.last_name = data.personal.lastName;
      }
      basePayload.portfolio_url = data.personal.portfolio;
      basePayload.city = data.personal.address?.city ?? "";
      basePayload.state = data.personal.address?.state ?? "";
      // phone_number/street/zip/country deliberately NOT sent — there's no
      // UI anywhere in the app that populates them (BACKEND_CHANGES_NEEDED
      // §L), so they'd only ever go out as empty strings. Read-side support
      // (loadFromProfile picking them up from an existing backend value)
      // stays intact — this only stops the outgoing PATCH from clobbering
      // them with blanks on every unrelated "personal" group sync.
    }
    // The bio is per side for an account that holds both (a sponsor's
    // "about me" must never show a job-search summary, or the reverse —
    // docs/DUAL_SIDES.md §7): it goes in the active side's payload below.
    // Everyone else keeps the one shared bio on the general endpoint.
    const { useAuthStore } = await import("../stores/useAuthStore");
    const perSideBio = useAuthStore.getState().roles.length > 1;
    if (dirtyFields.has("professional") && !perSideBio) {
      basePayload.bio = data.professional.summary;
    }

    // ── 2. Determine the side from the auth store ────────────────────────
    // Not from the onboarding store alone: its userType is null at every
    // cold start and right after sign-up, which sent sponsors' edits to the
    // applicant endpoint (404). It's only the fallback now.
    const { useOnboardingStore } = await import("../stores/useOnboardingStore");
    const authRole = useAuthStore.getState().role;
    const userType = authRole
      ? authRole === "Sponsor"
        ? "sponsor"
        : "applicant"
      : useOnboardingStore.getState().userType;

    // ── 3. Build the role-specific payload ────────────────────────────────
    const rolePayload: Record<string, any> = {};
    if (perSideBio && dirtyFields.has("professional")) {
      rolePayload.bio = data.professional.summary;
    }

    if (userType === "sponsor") {
      if (dirtyFields.has("professional")) {
        // Like the names above: neither can be cleared in the app, so an
        // empty value only means the local copy isn't filled in yet.
        // Sending it erased new sponsors' job titles.
        if (data.professional.company?.trim()) {
          rolePayload.company = data.professional.company;
        }
        if (data.professional.title?.trim()) {
          rolePayload.job_title = data.professional.title;
        }
        // Blank only goes out beside a company: changing that clears it.
        const { company, yearsAtCompany } = data.professional;
        if (
          yearsAtCompany?.trim() ||
          (yearsAtCompany !== undefined && company?.trim())
        ) {
          rolePayload.duration = yearsAtCompany;
        }
      }
      if (dirtyFields.has("skills")) rolePayload.skills = data.skills;
      if (dirtyFields.has("insights")) rolePayload.insights = data.insights;
    } else {
      // Default to applicant
      if (dirtyFields.has("skills")) rolePayload.skills = data.skills;
      if (dirtyFields.has("insights")) rolePayload.insights = data.insights;
      if (dirtyFields.has("professional")) {
        rolePayload.current_role = data.professional.currentRole;
        rolePayload.industry = data.professional.targetIndustry;
        // `positions` is NOT sent here: seekingPosition is never read back
        // from the server, so any résumé or bio edit used to erase the
        // position given at sign-up. It goes out with desiredRoles below.
        rolePayload.years_experience = data.professional.yearsExperience;
        rolePayload.professional_experiences = data.professional.experiences;
      }
      if (dirtyFields.has("achievements"))
        rolePayload.achievements = data.achievements;
      if (dirtyFields.has("education"))
        rolePayload.education_entries = data.education.entries;
      if (dirtyFields.has("certifications"))
        rolePayload.certifications = data.certifications;
      if (dirtyFields.has("languages")) rolePayload.languages = data.languages;
      if (dirtyFields.has("preferences")) {
        rolePayload.work_authorization = data.preferences.workAuthorization;
        rolePayload.willing_to_relocate = data.preferences.willingToRelocate;
        rolePayload.requires_sponsorship = data.preferences.requiresSponsorship;
      }
      if (dirtyFields.has("workPreferences"))
        rolePayload.work_preferences = data.workPreferences;
      if (dirtyFields.has("desiredRoles")) {
        // Both: the profile shows desired_roles, but matching and the card
        // sponsors see read positions.
        rolePayload.desired_roles = data.desiredRoles;
        rolePayload.positions = data.desiredRoles;
      }
    }

    // ── 4. Fire the PATCH requests in parallel ────────────────────────────
    const calls: Promise<unknown>[] = [];
    if (Object.keys(basePayload).length > 0) {
      calls.push(api.patch("/api/profile/update/", basePayload));
    }
    if (Object.keys(rolePayload).length > 0) {
      const roleEndpoint =
        userType === "sponsor"
          ? "/api/profile/sponsor/update/"
          : "/api/profile/applicant/update/";
      calls.push(api.patch(roleEndpoint, rolePayload));
    }
    if (calls.length > 0) {
      await Promise.all(calls);
    }

    return { message: "Profile updated successfully" };
  },
};
