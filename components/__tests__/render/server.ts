/**
 * A stand-in for the backend, at the fetch layer. Row shapes come from the
 * server's own SELECTs (bc_microservices/queries/*.py), not the app's types:
 *   - columns UPPERCASE; JSONB arrives as TEXT except on /profile/ and
 *     /profiles/<id>/public/, which decode it
 *   - user/job/match/referral timestamps have no zone; messaging ones do
 *   - pandas turns a missing timestamp in a mixed column into "NaT"
 *   - a missing FIRST_NAME arrives as null, a missing job column as null
 */
/* eslint-disable @typescript-eslint/no-explicit-any */

export type Role = "applicant" | "sponsor";
export type DatasetName = "typical" | "sparse" | "messy" | "scraped" | "empty" | "failed";
export const DATASETS: DatasetName[] = ["typical", "sparse", "messy", "scraped", "empty", "failed"];
export const NOW = "2026-12-28T18:00:00.000Z";

export const ME = "11111111-1111-4111-8111-111111111111";
const THEM = "22222222-2222-4222-8222-222222222222";
const ago = (days: number, hours = 0) =>
  new Date(Date.parse(NOW) - days * 86_400_000 - hours * 3_600_000).toISOString().slice(0, 19);
const zoned = (days: number, hours = 0) => `${ago(days, hours)}.123456Z`;

const LONG_TITLE =
  "Senior Staff Machine Learning Infrastructure Engineer, Trust & Safety Platform (Remote, Americas)";
const LONG_COMPANY = "The Very Long Company Name of International Business Solutions and Partners, Incorporated";
const LONG_NAME = "Maximiliana-Alexandrina Constantinopolous";

/** "scraped": an ordinary person, but listings an older app saved from a
 * pasted link: markup left in the text, an hourly rate stored as the pay. */
type Kind = "typical" | "sparse" | "messy" | "scraped";
const ok = (k: Kind) => k === "typical" || k === "scraped";

/** The free-form columns, once per dataset. */
const ROWS = {
  typical: {
    title: "Product Designer",
    company: "Duolingo",
    location: "Pittsburgh, Pennsylvania, United States",
    description:
      "You will lead design for the learning path. You will work with research and engineering every week.",
    requirements: "5+ years in product design. A portfolio of shipped work. Comfort with prototyping.",
    responsibilities: "Own the learning path end to end. Run weekly critiques. Mentor two designers.",
    skills: '["Figma", "Prototyping", "User Research", "Design Systems"]',
    benefits: '["Health insurance", "401k match"]',
    level: "5-10",
    postingLevel: "Senior",
    types: "FULL_TIME",
    postingType: "Full-time",
    arrangement: "Hybrid",
    min: 120000,
    max: 150000,
    currency: "USD",
    first: "Maya",
    last: "Ramirez",
    otherTitle: "Engineering Manager",
    photo: "https://cdn.example.com/p.jpg",
    logo: "https://cdn.example.com/l.png",
    url: "https://careers.duolingo.com/jobs/1",
    message: "Hi! Happy to refer you. Can you send me your resume?",
    duration: "3-5 years",
  },
  sparse: {
    title: "Product Designer",
    company: "Duolingo",
    location: null,
    description: null,
    requirements: null,
    responsibilities: null,
    skills: null,
    benefits: null,
    level: null,
    postingLevel: "",
    types: null,
    postingType: "",
    arrangement: null,
    min: null,
    max: null,
    currency: null,
    first: null,
    last: null,
    otherTitle: "",
    photo: null,
    logo: null,
    url: null,
    message: null,
    duration: null,
  },
  messy: {
    title: LONG_TITLE,
    company: LONG_COMPANY,
    location: "São Paulo",
    description: "Join us & build.\n\n\n• Ship things\n• Learn fast\n\nYou'll love it.",
    requirements: "5+ years' experience\nR&D background",
    responsibilities: "Design & build.\n\nMentor.",
    skills: '["R&D", "Bachelor\'s degree", "C++", ""]',
    benefits: '["401(k)", "Coeur d\'Alene office", "Relocation, visas and housing"]',
    level: "0-2",
    postingLevel: "0-2",
    types: "FULL_TIME, CONTRACTOR",
    postingType: "FULL_TIME, CONTRACTOR",
    arrangement: "Remote Solely",
    min: 80000,
    max: null,
    currency: "EUR",
    first: LONG_NAME,
    last: null,
    otherTitle: "Head of People & Culture",
    photo: null,
    logo: "",
    url: "https://www.careers.example.com/jobs/1?gh_src=abc",
    message: "Tom & Jerry <3 & more\n\nsecond line",
    duration: "< 1 year",
  },
} as const;
const V: Record<Kind, Record<keyof (typeof ROWS)["typical"], any>> = {
  ...ROWS,
  scraped: {
    ...ROWS.typical,
    title: "Trust &amp; Safety Designer",
    location: "",
    description: "<p>Join us &amp; build.</p><ul><li>Ship things</li><li>Learn&nbsp;fast</li></ul><p>You&#39;ll love it.</p>",
    requirements: "<ul><li>5+ years of experience</li><li>R&amp;D background</li></ul>",
    responsibilities: "",
    skills: "Figma, Prototyping",
    benefits: "Health insurance, 401k match",
    postingLevel: "",
    postingType: '["FULL_TIME"]',
    arrangement: "Remote OK",
    min: 45,
    max: 60,
    first: "Ana",
    last: "Li",
    duration: "1-3 years",
  },
};

/** Listings from the ATS feed are always plain text and yearly pay. */
const feed = (k: Kind) => V[k === "scraped" ? "typical" : k];

/** /api/jobs/browse/ (ats.silver_jobs), and /api/jobs/silver/<id>/'s row. */
const silver = (k: Kind, id: string, over = {}) => {
  const v = feed(k);
  return {
    JOB_ID: id,
    TITLE: v.title,
    ORGANIZATION: v.company,
    FULL_LOCATION: v.location,
    DESCRIPTION_TEXT: v.description ?? "Text.",
    EMPLOYMENT_TYPES: v.types,
    IS_REMOTE: k === "messy" ? true : k === "sparse" ? null : false,
    SALARY_ANNUAL_MIN: v.min,
    SALARY_ANNUAL_MAX: v.max,
    SALARY_CURRENCY: v.currency,
    EXPERIENCE_LEVEL: v.level,
    SKILLS: k === "messy" ? '["R&D", "Bachelor\'s degree", "C++"]' : v.skills,
    DATE_POSTED: k === "sparse" ? null : "2026-12-20",
    ORGANIZATION_LOGO: v.logo,
    _TOTAL_COUNT: 3,
    ...over,
  };
};

/** GET /api/jobs/silver/<id>/: format_job_for_ui over the UPPERCASE frame,
 * whose columns get_ats_job_detail lowercases. */
const silverDetail = (k: Kind, id: string) => {
  const v = feed(k);
  return {
    id,
    title: v.title,
    organization: v.company,
    description_text: v.description,
    date_posted: k === "sparse" ? null : "2026-12-20",
    locations_derived: v.location,
    employment_type: v.types,
    // CONCAT() of nulls
    salary_raw: `$${v.min ?? ""} - $${v.max ?? ""}`,
    remote_derived: k === "messy" ? true : null,
    url: v.url,
    ai_salary_minvalue: v.min,
    ai_salary_maxvalue: v.max,
    ai_salary_currency: v.currency,
    ai_experience_level: v.level,
    ai_work_arrangement: v.arrangement,
    ai_key_skills: v.skills,
    ai_job_highlights: v.benefits,
    ai_job_summary: v.requirements,
    organization_logo: v.logo,
    key_skills: v.skills ? ["Figma", "Prototyping"] : [],
    ai_key_skills_array: v.skills ? ["Figma", "Prototyping"] : [],
    responsibilities: v.description,
    requirements: v.description,
    benefits: v.benefits ? v.benefits.split(",").map((b: string) => b.trim()) : [],
    salary_display: v.min && v.max ? "$120k - $150k" : v.min ? "$80k+" : null,
    job_type: "ats",
    description: v.description,
    interview_process: null,
  };
};

/** jobs.job_postings, as /api/jobs/mine/ and /api/jobs/ send it. */
const posting = (k: Kind, id: string, over = {}) => {
  const v = V[k];
  return {
    JOB_ID: id,
    SPONSOR_ID: ME,
    TITLE: v.title,
    COMPANY: v.company,
    LOCATION: k === "sparse" ? "" : v.location,
    DESCRIPTION: v.description ?? "",
    SALARY_MIN: v.min,
    SALARY_MAX: v.max,
    SALARY_CURRENCY: v.currency,
    REQUIREMENTS: v.requirements ?? "",
    EXPERIENCE_LEVEL: v.postingLevel,
    EMPLOYMENT_TYPE: v.postingType,
    REMOTE_OPTION: k === "messy",
    CREATED_AT: ago(5),
    EXPIRES_AT: ago(-25),
    IS_ACTIVE: true,
    REFERENCE_JOB_ID: k === "sparse" ? null : "900",
    RELATIONSHIP: k === "sparse" ? null : "Team Member",
    CAN_REFER: true,
    LOGO_URL: v.logo,
    URL: v.url,
    DAY_TO_DAY: k === "sparse" ? null : "Mornings are design reviews.",
    TEAM_CULTURE: null,
    IDEAL_CANDIDATE: null,
    INSIDER_INSIGHTS: null,
    KEY_SKILLS: v.skills,
    BENEFITS: v.benefits,
    RESPONSIBILITIES: v.responsibilities ?? "",
    WORK_ARRANGEMENT: v.arrangement ?? "",
    LIKES_COUNT: 3,
    PENDING_LIKES_COUNT: 1,
    _TOTAL_COUNT: 2,
    ...over,
  };
};

/** /api/jobs/pack/: format_job_for_frontend_api. */
const packJob = (k: Kind, id: string | number, sponsored: boolean) => {
  const v = sponsored ? V[k] : feed(k);
  const s = (x: unknown) => (x ? String(x) : "");
  return {
    ID: id,
    TITLE: v.title,
    ORGANIZATION: v.company,
    DESCRIPTION_TEXT: s(v.description),
    DATE_POSTED: sponsored ? `${ago(3)}.123456` : k === "sparse" ? "" : "2026-12-20",
    LOCATIONS_DERIVED: v.location ? JSON.stringify([v.location]) : "[]",
    EMPLOYMENT_TYPE: (sponsored ? v.postingType : v.types) || null,
    SALARY_RAW: null,
    REMOTE_DERIVED: k === "messy",
    URL: s(v.url),
    AI_SALARY_MINVALUE: v.min,
    AI_SALARY_MAXVALUE: v.max,
    AI_SALARY_CURRENCY: v.currency ?? "USD",
    AI_EXPERIENCE_LEVEL: s(sponsored ? v.postingLevel : v.level),
    AI_WORK_ARRANGEMENT: s(v.arrangement),
    AI_KEY_SKILLS: k === "sparse" ? "[]" : JSON.stringify(["Figma", "R&D", "Bachelor's degree"]),
    AI_JOB_HIGHLIGHTS: k === "sparse" ? "[]" : JSON.stringify(["Health insurance", "401(k)"]),
    AI_JOB_SUMMARY: s(v.description),
    REQUIREMENTS_SUMMARY: s(v.requirements),
    CORE_RESPONSIBILITIES: s(v.responsibilities || v.description),
    LOGO_URL: s(v.logo),
    ...(sponsored && k !== "sparse" ? { insights: { dayToDay: "Mornings are design reviews." } } : {}),
    card_index: 1,
    total_cards: 3,
    job_type: sponsored ? "sponsored" : "ats",
    relevance_score: k === "sparse" ? 0 : 0.82,
    ...(sponsored
      ? {
          sponsor: {
            user_id: THEM,
            // An f-string over a null column reads "None".
            name: ok(k) ? `${v.first} ${v.last}` : k === "messy" ? `${LONG_NAME} None` : "None None",
            first_name: v.first,
            last_name: v.last,
            job_title: v.otherTitle,
            photo_url: v.photo,
            years_at_company: ok(k) ? 3 : k === "messy" ? 1 : null,
            duration: v.duration ?? "",
            can_provide_direct_referral: ok(k),
          },
        }
      : {}),
  };
};

const EXPERIENCES = {
  typical: [
    { id: "e1", jobTitle: "Senior Designer", company: "Indeed", startDate: "2022-04", endDate: "", current: true, description: "Own the design system. Cut review time by 35%." },
    { id: "e2", jobTitle: "Designer", company: "Atlassian", startDate: "2019-08", endDate: "2022-03", current: false, description: "Editor work." },
  ],
  sparse: null,
  // What the résumé parser stores.
  messy: [
    { title: "Designer", company: "", dates: "2022 - Present", description: "" },
    { title: "", company: "Acme & Co", dates: "", description: "R&D\nSecond bullet" },
    { title: LONG_TITLE, company: LONG_COMPANY, dates: "Jan 2010 – Mar 2012", description: "Line." },
  ],
};
const EDUCATION = {
  typical: [{ id: "d1", degree: "B.S.", major: "Design", university: "Carnegie Mellon University", graduationYear: "2017", gpa: "" }],
  sparse: null,
  messy: [{ degree: "Bachelor's", school: "", year: "2012 - 2016" }, { degree: "", school: "MIT", year: "" }],
};
const INSIGHTS = {
  typical: [{ question: "What motivates you at work?", answer: "Shipping things people use every day." }],
  sparse: null,
  messy: [{ question: "What motivates you at work?", answer: "Tom & Jerry" }, { question: "A fun fact", answer: "I like R&D & <3" }],
};

const applicantSide = (k: Kind) => ({
  INDUSTRY: ok(k) ? "Technology" : null,
  POSITIONS: k === "sparse" ? null : ["Product Designer", "UX Lead"],
  SKILLS: k === "sparse" ? null : ["Figma", "Prototyping", "C++"],
  CURRENT_ROLE: k === "sparse" ? null : k === "messy" ? LONG_TITLE : "Senior Designer",
  YEARS_EXPERIENCE: ok(k) ? "5-8" : k === "messy" ? "1" : null,
  ACHIEVEMENTS: ok(k) ? "Rebuilt checkout, lifting conversion 12%." : null,
  DESIRED_ROLES: ok(k) ? ["Staff Designer"] : null,
  WORK_PREFERENCES: ok(k) ? ["Remote", "Hybrid"] : k === "messy" ? [] : null,
  PROFESSIONAL_EXPERIENCES: EXPERIENCES[k === "scraped" ? "typical" : k],
  EDUCATION_ENTRIES: EDUCATION[k === "scraped" ? "typical" : k],
  // The résumé parser stores plain strings; the app's editor, objects.
  CERTIFICATIONS: ok(k) ? [{ name: "CPUX", organization: "UXQB", year: "2020" }] : k === "messy" ? ["AWS Certified"] : null,
  LANGUAGES: ok(k) ? [{ language: "Spanish", proficiency: "Fluent" }] : k === "messy" ? ["Spanish"] : null,
  INSIGHTS: INSIGHTS[k === "scraped" ? "typical" : k],
});
const sponsorSide = (k: Kind) => ({
  COMPANY: V[k].company,
  JOB_TITLE: V[k].otherTitle,
  LINKED_IN: null,
  DURATION: V[k].duration,
  WORK_EMAIL_VERIFIED: ok(k),
  COMPANIES_CAN_REFER_TO: ok(k) ? ["Duolingo"] : null,
  SKILLS: k === "sparse" ? null : ["Hiring"],
  INSIGHTS: INSIGHTS[k === "scraped" ? "typical" : k],
});

const person = (k: Kind, id: string) => ({
  USER_ID: id,
  FIRST_NAME: V[k].first,
  LAST_NAME: V[k].last,
  PHOTO_URL: V[k].photo,
  LOCATION: ok(k) ? "Austin, TX" : k === "messy" ? "Austin" : null,
  BIO: ok(k) ? "Designer with seven years building consumer apps." : k === "messy" ? "R&D person" : null,
  CITY: ok(k) ? "Austin" : null,
  STATE: ok(k) ? "TX" : null,
  COUNTRY: null,
  LINKED_IN: null,
  PORTFOLIO_URL: ok(k) ? "https://maya.dev" : null,
});

/** /api/profile/. The signed-in person always has a name and a company
 * (sign-up requires them); everything else can be missing. */
const profile = (k: Kind, role: Role) => ({
  ...person(k, ME),
  FIRST_NAME: k === "messy" ? LONG_NAME : "Jordan",
  LAST_NAME: "Lee",
  USERNAME: "jordan_x",
  EMAIL: "jordan@example.com",
  IS_ACTIVE: true,
  CREATED_AT: ago(90),
  LAST_LOGIN: ago(0),
  ROLE_TYPE: role === "sponsor" ? "Sponsor" : "Applicant",
  IS_SPONSOR: role === "sponsor",
  IS_JOB_SEEKER: role !== "sponsor",
  PHONE_NUMBER: null,
  NOTIFICATION_PREFERENCES: ok(k) ? { match: true, message: false } : null,
  ...(role === "sponsor"
    ? {
        sponsor_profile: {
          ...sponsorSide(k),
          WORK_EMAIL: k === "sparse" ? null : "jordan@duolingo.com",
          WORK_EMAIL_VERIFIED: k !== "sparse",
        },
      }
    : { applicant_profile: applicantSide(k) }),
  IS_PREMIUM: false,
  PREMIUM_EXPIRES_AT: null,
});

const publicProfile = (k: Kind, viewer: Role) => ({
  ...person(k, THEM),
  ROLE_TYPE: viewer === "sponsor" ? "Applicant" : "Sponsor",
  ...(viewer === "sponsor" ? { applicant_profile: applicantSide(k) } : { sponsor_profile: sponsorSide(k) }),
});

const text = (v: unknown) => (v == null ? null : JSON.stringify(v));
/** /api/profiles/pack/ */
const packPerson = (k: Kind, i: number, liked: boolean) => {
  const a = applicantSide(k);
  return {
    APPLICANT_PROFILE_ID: `ap${i}`,
    USER_ID: i === 0 ? THEM : `person-${i}`,
    PROFILE_ID: `pr${i}`,
    INDUSTRY: a.INDUSTRY,
    RANGE_MILES: null,
    REASON: null,
    POSITIONS: text(a.POSITIONS),
    SKILLS: text(a.SKILLS),
    INSIGHTS: text(a.INSIGHTS),
    YEARS_EXPERIENCE: a.YEARS_EXPERIENCE,
    CURRENT_ROLE: a.CURRENT_ROLE,
    WORK_PREFERENCES: text(a.WORK_PREFERENCES),
    FIRST_NAME: V[k].first,
    LAST_NAME: V[k].last,
    LOCATION: ok(k) ? "Austin, TX" : null,
    PHOTO_URL: V[k].photo,
    ROLE_TYPE: "Applicant",
    BIO: person(k, THEM).BIO,
    HAS_LIKED_JOB: liked,
    LIKED_JOB_AT: liked ? ago(1) : "NaT",
    LIKE_SOURCE: liked ? "app" : null,
    LIKE_NOTE: null,
    RELEVANCE_SCORE: k === "sparse" ? 0 : 0.71,
    card_index: i + 1,
    total_cards: 2,
  };
};

const likedJob = (k: Kind, id: string, status: string) => {
  const v = V[k];
  return {
    LIKE_ID: `like-${id}`,
    LIKED_AT: ago(2),
    NOTES: "",
    STATUS: status,
    SOURCE: "app",
    JOB_ID: id,
    TITLE: v.title,
    COMPANY: v.company,
    LOCATION: v.location ?? "",
    REMOTE_OPTION: k === "messy",
    SALARY_MIN: v.min,
    SALARY_MAX: k === "messy" ? 95000 : v.max,
    SALARY_CURRENCY: v.currency,
    EXPERIENCE_LEVEL: v.postingLevel,
    DESCRIPTION: v.description ?? "",
    URL: v.url,
    KEY_SKILLS: v.skills,
    BENEFITS: v.benefits,
    RESPONSIBILITIES: v.responsibilities ?? "",
    WORK_ARRANGEMENT: v.arrangement ?? "",
    SPONSOR_FIRST_NAME: v.first,
    SPONSOR_LAST_NAME: v.last,
    SPONSOR_PHOTO_URL: v.photo,
    SPONSOR_JOB_TITLE: v.otherTitle,
  };
};

const referral = (k: Kind, id: string, role: Role, stage: string | null, days: number, over = {}) => {
  const v = V[k];
  const who = role === "sponsor" ? "APPLICANT" : "SPONSOR";
  return {
    REFERRAL_ID: id,
    ...(role === "sponsor"
      ? { APPLICANT_USER_ID: THEM, REFERRAL_NOTE: ok(k) ? "Great craft." : null, APPLICANT_EMAIL: "maya@example.com" }
      : { SPONSOR_ID: THEM }),
    JOB_ID: "p1",
    STATUS: "REFERRED",
    CREATED_AT: ago(days),
    [`${who}_FIRST_NAME`]: v.first,
    [`${who}_LAST_NAME`]: v.last,
    [`${who}_PHOTO_URL`]: v.photo,
    JOB_TITLE: v.title,
    JOB_COMPANY: v.company,
    CHECKIN_STAGE: stage,
    CHECKIN_UPDATED_AT: stage ? ago(Math.max(0, days - 3)) : null,
    ...over,
  };
};

const conversation = (k: Kind, id: string, jobId: string, role: Role, over = {}) => {
  const v = V[k];
  const mine = { FIRST_NAME: "Jordan", LAST_NAME: "Lee", PHOTO_URL: null };
  const theirs = { FIRST_NAME: v.first, LAST_NAME: v.last, PHOTO_URL: v.photo };
  const [a, s] = role === "sponsor" ? [theirs, mine] : [mine, theirs];
  return {
    CONVERSATION_ID: id,
    JOB_ID: jobId,
    APPLICANT_USER_ID: role === "sponsor" ? THEM : ME,
    SPONSOR_USER_ID: role === "sponsor" ? ME : THEM,
    STATUS: "ACTIVE",
    APPLICANT_HAS_UNREAD: true,
    SPONSOR_HAS_UNREAD: true,
    TITLE: v.title,
    COMPANY: v.company,
    LAST_BODY: v.message,
    LAST_AT: v.message ? zoned(0, 3) : "NaT",
    APPLICANT_FIRST_NAME: a.FIRST_NAME,
    APPLICANT_LAST_NAME: a.LAST_NAME,
    APPLICANT_PHOTO_URL: a.PHOTO_URL,
    APPLICANT_POSITIONS: k === "sparse" ? null : '["Product Designer", "UX Lead"]',
    SPONSOR_FIRST_NAME: s.FIRST_NAME,
    SPONSOR_LAST_NAME: s.LAST_NAME,
    SPONSOR_PHOTO_URL: s.PHOTO_URL,
    SPONSOR_JOB_TITLE: v.otherTitle,
    SPONSOR_COMPANY: v.company,
    _TOTAL_COUNT: 2,
    ...over,
  };
};

const NOTIFICATIONS = (k: Kind, role: Role) => {
  const v = V[k];
  const name = [v.first, v.last].filter(Boolean).join(" ");
  // checkins.py f-strings the raw columns; the others fall back.
  const raw = `${v.first ?? "None"} ${v.last ?? "None"}`;
  const row = (type: string, title: string, body: string, i: number, over = {}) => ({
    NOTIFICATION_ID: `n-${type}-${i}`,
    USER_ID: ME,
    TYPE: type,
    TITLE: title,
    BODY: body,
    IS_READ: i % 2 === 1,
    RELATED_USER_ID: THEM,
    RELATED_JOB_ID: "p1",
    RELATED_CONVERSATION_ID: null,
    ROLE: role === "sponsor" ? "Sponsor" : "Applicant",
    CREATED_AT: `${ago(i)}.5`,
    RELATED_USER_NAME: name,
    RELATED_USER_PHOTO_URL: v.photo,
    RELATED_JOB_TITLE: k === "sparse" ? null : v.title,
    RELATED_JOB_COMPANY: k === "sparse" ? null : v.company,
    ...over,
  });
  const both = v.first && v.last ? name : null;
  const common = [
    row("match", "New Match!", `You matched with ${both ?? (role === "sponsor" ? "an applicant" : "a sponsor")}`, 0),
    row("message", "New Message", v.message ?? "Hi", 1, { RELATED_JOB_ID: null, RELATED_CONVERSATION_ID: "c1", RELATED_JOB_TITLE: null, RELATED_JOB_COMPANY: null }),
  ];
  return role === "sponsor"
    ? [
        ...common,
        row("job_like", "New Applicant Interest", `A new applicant is interested in your job "${v.title}"`, 2, { RELATED_USER_ID: null, RELATED_USER_NAME: "", RELATED_USER_PHOTO_URL: null }),
        row("referral", "Referral Update", `${raw} updated their status to "HM Interview"`, 3),
        row("sponsor_request", `Sponsor request for ${v.title}`, `${name || "An applicant"} is hoping someone at ${v.company} will sponsor ${v.title}`, 8),
      ]
    : [
        ...common,
        row("profile_like", "Someone's interested in you", `A sponsor at ${v.company} liked your profile`, 2),
        row("referral", "You've been referred!", `${name || "A sponsor"} submitted a referral for you`, 3),
        row("referral", "Referral Update", `${raw} updated your referral status to "Final Round"`, 9),
        row("waitlist", "A job you saved now has a sponsor!", `"${v.title}" has been sponsored. Check it out!`, 40, { RELATED_USER_ID: null, RELATED_USER_NAME: "", RELATED_USER_PHOTO_URL: null }),
      ];
};

export interface Call {
  method: string;
  path: string;
  body: any;
}

export function createServer(name: DatasetName, role: Role) {
  const calls: Call[] = [];
  const unknown: string[] = [];
  const k: Kind = name === "sparse" || name === "messy" || name === "scraped" ? name : "typical";
  const none = name === "empty";
  const list = <T,>(...rows: T[]): T[] => (none ? [] : rows);

  const answer = (method: string, path: string, query: URLSearchParams, body: any): any => {
    const at = `${method} ${path}`;
    const id = path.split("/")[3];
    switch (at) {
      case "GET /api/profile/":
        return profile(k, role);
      case "GET /api/profile/basic/": {
        const { USER_ID, USERNAME, EMAIL, FIRST_NAME, LAST_NAME, ROLE_TYPE, PHOTO_URL } = profile(k, role);
        return { USER_ID, USERNAME, EMAIL, FIRST_NAME, LAST_NAME, ROLE_TYPE, PHOTO_URL };
      }
      case "GET /api/app-config/":
        return { min_version: null, maintenance_message: null, flags: {} };
      case "GET /api/jobs/pack/": {
        const jobs = list(packJob(k, 101, false), packJob(k, "p1", true), packJob(k, "p2", true));
        return { jobs, total_count: jobs.length };
      }
      case "GET /api/profiles/pack/": {
        const profiles = list(packPerson(k, 0, true), packPerson(k, 1, false));
        return { profiles, total_count: profiles.length };
      }
      case "GET /api/jobs/browse/": {
        const jobs = list(silver(k, "900", {}), silver(k, "901"), silver(k, "902", { TITLE: "Data Lead" }));
        return { jobs, total_count: jobs.length, limit: 50, offset: 0 };
      }
      case "GET /api/jobs/mine/": {
        const jobs = list(posting(k, "p1"), posting(k, "p2", { TITLE: "Data Lead", REFERENCE_JOB_ID: null, LIKES_COUNT: 0, PENDING_LIKES_COUNT: 0 }));
        return { jobs, total_count: jobs.length, limit: 200, offset: 0 };
      }
      case "GET /api/jobs/": {
        const jobs = list(posting(k, "p1"), posting(k, "p2"));
        return { jobs, total_count: jobs.length };
      }
      case "GET /api/jobs/waitlist/mine/": {
        const v = V[k];
        const row = (n: string, days: number, sponsored: boolean) => ({
          waitlist_id: `w${n}`, job_id: n, status: "ACTIVE", waitlisted_at: ago(days),
          title: v.title, organization: v.company, location: v.location, employment_type: v.types,
          is_remote: k === "messy", experience_level: v.level,
          is_now_sponsored: sponsored, sponsored_job_id: sponsored ? "p9" : null,
        });
        const jobs = list(row("903", 1, false), row("904", 12, true));
        return { jobs, total_count: jobs.length };
      }
      case "GET /api/likes/jobs/":
        return list(likedJob(k, "p1", "MATCHED"), likedJob(k, "p3", "ACTIVE"));
      case "GET /api/likes/profiles/received/":
        return list({
          LIKE_ID: "rl1", LIKED_AT: ago(1), SPONSOR_USER_ID: THEM, JOB_ID: k === "sparse" ? null : "p4",
          SPONSOR_FIRST_NAME: V[k].first, SPONSOR_LAST_NAME: V[k].last, SPONSOR_PHOTO_URL: V[k].photo,
          SPONSOR_JOB_TITLE: V[k].otherTitle, SPONSOR_COMPANY: V[k].company,
          JOB_TITLE: k === "sparse" ? null : V[k].title, JOB_COMPANY: k === "sparse" ? null : V[k].company,
        });
      case "GET /api/matches/": {
        const row = (n: string, days: number) => ({
          LIKE_ID: `m-${n}`, MATCHED_AT: ago(days), JOB_ID: n, TITLE: V[k].title, COMPANY: V[k].company,
          LOCATION: V[k].location ?? "", SPONSOR_USER_ID: THEM, SPONSOR_USERNAME: "maya",
          SPONSOR_FIRST_NAME: V[k].first, SPONSOR_LAST_NAME: V[k].last, SPONSOR_PHOTO_URL: V[k].photo,
          SPONSOR_JOB_TITLE: V[k].otherTitle, SPONSOR_COMPANY: V[k].company,
        });
        return { job_matches: list(row("p1", 20), row("p5", 0)), profile_matches: [] };
      }
      case "GET /api/matches/sponsor/": {
        const a = applicantSide(k);
        const row = (n: string, days: number) => ({
          LIKE_ID: `m-${n}`, MATCHED_AT: ago(days), APPLICANT_USER_ID: THEM, JOB_ID: n, TITLE: V[k].title,
          COMPANY: V[k].company, LOCATION: "", FIRST_NAME: V[k].first, LAST_NAME: V[k].last,
          PHOTO_URL: V[k].photo, APPLICANT_LOCATION: null, SKILLS: text(a.SKILLS), POSITIONS: text(a.POSITIONS),
          INDUSTRY: a.INDUSTRY, RESUME_DATA: null,
        });
        return { matches: list(row("p1", 20), row("p2", 0)) };
      }
      case "GET /api/jobs/sponsor-requests/": {
        const requests = list({
          REQUEST_ID: "q1", APPLICANT_USER_ID: "person-9", JOB_ID: "905", COMPANY: V[k].company, STATUS: "ACTIVE",
          CREATED_AT: ago(4), FIRST_NAME: V[k].first, LAST_NAME: V[k].last, PHOTO_URL: V[k].photo,
          JOB_TITLE: V[k].title, JOB_COMPANY: V[k].company, _TOTAL_COUNT: 1,
        });
        return { requests, total_count: requests.length };
      }
      case "GET /api/referrals/": {
        const referrals = list(
          referral(k, "r1", role, "HM Interview", 20),
          referral(k, "r2", role, null, 9, { JOB_ID: "p6" }),
          referral(k, "r3", role, role === "sponsor" ? "No Longer Active" : "Didn't move forward", 60, { JOB_ID: "p7" }),
          referral(k, "r4", role, "Hired", 30, { JOB_ID: "p8" }),
          referral(k, "r5", role, null, 15, { JOB_ID: "p10", STATUS: "WITHDRAWN" }),
        );
        return { referrals, total_count: referrals.length };
      }
      case "GET /api/messages/conversations/": {
        const conversations = list(
          conversation(k, "c1", "p1", role),
          conversation(k, "c2", role === "sponsor" ? "p2" : "p5", role, { LAST_BODY: null, LAST_AT: "NaT", APPLICANT_HAS_UNREAD: false, SPONSOR_HAS_UNREAD: false }),
          conversation(k, "c3", "p11", role, { STATUS: "CLOSED", LAST_AT: zoned(200), APPLICANT_HAS_UNREAD: false, SPONSOR_HAS_UNREAD: false }),
        );
        return { conversations, total_count: conversations.length, limit: 100, offset: 0 };
      }
      case "GET /api/messages/history/": {
        if (query.get("conversation_id") !== "c1" || query.get("before")) return { messages: [] };
        const m = (n: number, who: string, at: string, b: string) => ({
          MESSAGE_ID: `msg${n}`, SENDER_USER_ID: who, BODY: b, CREATED_AT: at,
          SENDER_FIRST_NAME: V[k].first, SENDER_LAST_NAME: V[k].last, SENDER_PHOTO_URL: V[k].photo,
        });
        return {
          messages: [
            m(1, THEM, zoned(400), V[k].message ?? "Hello"),
            m(2, ME, zoned(1), "https://example.com/a and more"),
            m(3, THEM, zoned(0, 3), V[k].message ?? "Hello"),
          ],
        };
      }
      case "GET /api/notifications/": {
        const notifications = list(...NOTIFICATIONS(k, role));
        return { notifications, total_count: notifications.length };
      }
      case "GET /api/notifications/unread-count/":
        return { unread_count: none ? 0 : 3 };
      case "GET /api/ats/organizations/":
        return { organizations: list({ ORGANIZATION: V[k].company, JOB_COUNT: 1, ORGANIZATION_LOGO: V[k].logo }), total_count: 1 };
      case "GET /api/resume/extracted-text/":
        if (k === "sparse" || none) return { __status: 404, error: "No resume found" };
        return { extracted_resume_text: "MAYA RAMIREZ\nDesigner", updated_at: ago(30), message: "ok" };
      // Writes: the server's own success bodies.
      case "POST /api/jobs/like/":
        return { like_id: "l1", matched: body?.job_id === "p1", message: "Job liked successfully" };
      case "POST /api/profiles/like/":
        return { job_id: "p1", applicant_user_id: body?.applicant_user_id, matched: body?.applicant_user_id === THEM };
      case "POST /api/jobs/waitlist/":
        return { waitlist_id: "w", user_id: ME, job_id: body?.job_id, status: "ACTIVE", message: "You have been added to the waitlist for this job." };
      case "POST /api/messages/send/":
        return { message_id: "new" };
      case "POST /api/messages/conversations/get-or-create/":
        return { conversation_id: "c1", job_id: body?.job_id, applicant_user_id: ME, sponsor_user_id: THEM, status: "ACTIVE" };
      case "POST /api/referrals/submit/":
        return { referral_id: "r9", status: "REFERRED", message: "Referral submitted successfully" };
      case "POST /api/referrals/checkin/batch/":
        return { checkin_ids: ["x"], count: 1, message: "1 check-in(s) submitted successfully" };
      case "DELETE /api/notifications/clear/":
        return { deleted_count: 2 };
      case "GET /api/profile/roles/summary/":
        return { __status: 404, error: "Not found" };
    }
    if (method === "GET" && /^\/api\/profiles\/[^/]+\/public\/$/.test(path)) return publicProfile(k, role);
    if (method === "GET" && path.startsWith("/api/jobs/silver/")) return silverDetail(k, path.split("/")[4]);
    if (method === "GET" && /^\/api\/jobs\/[^/]+\/likes\/applicants\/$/.test(path)) {
      const a = applicantSide(k);
      const row = (n: string, st: string) => ({
        APPLICANT_USER_ID: n, LIKED_AT: ago(1), STATUS: st, FIRST_NAME: V[k].first, LAST_NAME: V[k].last,
        LOCATION: null, ROLE_TYPE: "Applicant", PHOTO_URL: V[k].photo, SKILLS: text(a.SKILLS),
        POSITIONS: text(a.POSITIONS), INDUSTRY: a.INDUSTRY, RESUME_DATA: null, LIKE_SOURCE: "app", LIKE_NOTE: null,
      });
      return { job_id: id, applicants: list(row("person-3", "ACTIVE"), row(THEM, "MATCHED")) };
    }
    if (method === "GET" && /^\/api\/referrals\/[^/]+\/checkins\/$/.test(path)) {
      return {
        checkins: list(
          { CHECKIN_ID: "k2", REFERRAL_ID: id, SUBMITTED_BY: THEM, ROLE: "Sponsor", STAGE: "HM Interview", NOTE: null, CREATED_AT: ago(2), SUBMITTED_BY_NAME: "maya_x" },
          { CHECKIN_ID: "k1", REFERRAL_ID: id, SUBMITTED_BY: ME, ROLE: "Applicant", STAGE: "Recruiter Screen", NOTE: null, CREATED_AT: ago(10), SUBMITTED_BY_NAME: null },
        ),
      };
    }
    if (method === "GET" && /^\/api\/referrals\/[^/]+\/$/.test(path))
      return referral(k, id, role, "HM Interview", 20);
    if (method === "POST" && /\/request-sponsor\/$/.test(path))
      return { job_id: id, notified_count: 1, message: `Request sent to 1 sponsor at ${V[k].company}` };
    if (method === "POST" && /^\/api\/jobs\/[^/]+\/sponsor\/$/.test(path))
      return { job_id: "p99", title: V[k].title, company: V[k].company, message: "Job successfully sponsored", expires_at: ago(-30) };
    if (method === "POST" && /\/accept\/$/.test(path))
      return { matched: true, like_id: "rl1", job_id: "p4", message: `It's a match! You've been connected for ${V[k].title}` };
    if (method !== "GET") return { message: "ok" };
    unknown.push(at);
    return { __status: 404, error: "Not found" };
  };

  const fetchMock = jest.fn(async (url: string, init: any = {}) => {
    const u = new URL(url);
    const method = init.method ?? "GET";
    const body = typeof init.body === "string" ? JSON.parse(init.body) : init.body;
    calls.push({ method, path: u.pathname, body });
    let payload = answer(method, u.pathname, u.searchParams, body);
    // Everything fails except who you are (already cached on a real phone).
    if (name === "failed" && u.pathname !== "/api/profile/" && u.pathname !== "/api/profile/basic/")
      payload = { __status: 500, error: "Internal server error" };
    const { __status = 200, ...rest } = Array.isArray(payload) ? { __status: 200 } : payload;
    const raw = JSON.stringify(Array.isArray(payload) ? payload : rest);
    return { ok: __status < 400, status: __status, text: async () => raw, json: async () => JSON.parse(raw) };
  });
  return { calls, unknown, fetchMock };
}
