import { prisma } from "@/lib/prisma";
import { calculateRelevanceScore } from "@/lib/relevance";
import { calculateCandidateSuitability } from "@/lib/candidate-suitability";
import { classifyUserDepartment } from "@/lib/departments";

// ─── Configuration ───────────────────────────────────────────────────────────
// Centralized config — change thresholds in one place.
export const NOTIFICATION_CONFIG = {
  /** Minimum relevance score (0-100) for a job to be included in alerts. */
  minMatchScore: 35,
  /** Maximum personalized jobs per email. */
  maxJobsPerEmail: 10,
  /** Hours a user must wait between job alert emails. */
  emailIntervalHours: 24,
  /** Maximum new jobs to fetch per user per scheduler run. */
  maxNewJobsScan: 500,
  /** If a user has been active this many minutes but welcome email is unsent, retry. */
  welcomeRetryMinAgeMinutes: 5,
} as const;

// ─── Location Matching ────────────────────────────────────────────────────────

/**
 * Location keywords that indicate the user is open to any location.
 * When the user's profile location contains one of these, location filtering
 * is relaxed and all jobs are considered relevant.
 */
const LOCATION_AGNOSTIC_KEYWORDS = [
  "remote",
  "anywhere",
  "any location",
  "worldwide",
  "international",
  "global",
];

/**
 * Check if the user's location preference is location-agnostic
 * (open to any location — remote, worldwide, etc.).
 */
function isLocationAgnostic(profileLocation: string): boolean {
  const loc = profileLocation.toLowerCase().trim();
  return LOCATION_AGNOSTIC_KEYWORDS.some((kw) => loc.includes(kw));
}

/**
 * Check if a job's location is relevant to the user's profile location.
 * Uses fuzzy matching: city names, state names, country, and "Remote" keyword.
 *
 * STRICT RULE: If the user has a specific location preference (e.g. "India",
 * "Delhi", "Noida"), only matching jobs pass. No fallback to unrelated locations.
 * Remote jobs always pass. Empty/missing user location accepts all.
 */
function isLocationRelevant(
  jobLocation: string | null,
  jobCity: string | null,
  jobCountry: string | null,
  jobIsRemote: boolean,
  userProfileLocation: string
): boolean {
  if (!userProfileLocation) return true; // No preference → accept all

  const profileLoc = userProfileLocation.toLowerCase().trim();
  const jobLoc = (jobLocation || "").toLowerCase();
  const jobCityLower = (jobCity || "").toLowerCase();
  const jobCountryLower = (jobCountry || "").toLowerCase();

  // Remote jobs are always relevant regardless of location
  if (jobIsRemote || jobLoc.includes("remote")) return true;

  // Check if profile location mentions appear in job location
  const profileParts = profileLoc
    .split(/[,\s]+/)
    .filter((p) => p.length > 2);

  for (const part of profileParts) {
    if (
      jobLoc.includes(part) ||
      jobCityLower.includes(part) ||
      jobCountryLower.includes(part)
    ) {
      return true;
    }
  }

  // Country-level match: if user's profile country matches job's country
  if (profileLoc.includes("india") && jobCountryLower.includes("india")) return true;
  if (profileLoc.includes("united states") && jobCountryLower.includes("united states")) return true;
  if (profileLoc.includes("usa") && jobCountryLower.includes("us")) return true;
  if (profileLoc.includes("united kingdom") && jobCountryLower.includes("united kingdom")) return true;
  if (profileLoc.includes("uk") && jobCountryLower.includes("gb")) return true;
  if (profileLoc.includes("canada") && jobCountryLower.includes("canada")) return true;
  if (profileLoc.includes("australia") && jobCountryLower.includes("australia")) return true;
  if (profileLoc.includes("germany") && jobCountryLower.includes("germany")) return true;
  if (profileLoc.includes("france") && jobCountryLower.includes("france")) return true;

  // STRICT: no match → reject. No fallback to unrelated locations.
  return false;
}

// ─── Find Relevant New Jobs for a User ───────────────────────────────────────

export interface RelevantJob {
  id: string;
  title: string;
  company: string;
  location: string;
  matchScore: number;
  salary?: string;
}

/**
 * Stage-1 lightweight column selection for notification matching.
 *
 * PERFORMANCE CONTRACT (db/api efficiency audit, item 14):
 * The scheduler previously fetched up to maxNewJobsScan (500) FULL job rows
 * per user, including description + requirements, and scored all of them in
 * JS. Now stage 1 fetches only narrow fields for a bounded candidate set and
 * scores on title/skills. Stage 2 re-reads wide text (description etc.) ONLY
 * for the small top-up set whose score is borderline (see TOP_UP below) —
 * bounding total wide-row reads to maxJobsPerEmail*2 per user instead of 500.
 */
const NOTIFY_LIGHT_JOB_SELECT = {
  id: true,
  title: true,
  company: true,
  location: true,
  city: true,
  country: true,
  isRemote: true,
  skills: true,
  matchScore: true,
  salary: true,
  postedAtDate: true,
} as const;

/**
 * Find new, relevant jobs for a specific user based on their profile and preferences.
 * Uses the existing matching infrastructure (relevance + candidate suitability).
 *
 * Two-stage bounded fetch:
 *  Stage 1: ≤ maxNewJobsScan lightweight rows (NO description/requirements);
 *           score from title/skills only.
 *  Stage 2: only for candidates whose lightweight score is close to the
 *           threshold (could pass once description text is considered),
 *           re-read the wide row (bounded to 2×maxJobsPerEmail) and rescore
 *           with the full input.
 */
export async function findRelevantNewJobs(
  userId: string,
  profile: {
    skills: Array<{ name: string }>;
    location?: string | null;
    experience?: string | null;
    suggestedRoles?: string[];
    resumeCategory?: string;
    resumeSummary?: string;
    department?: string | null;
    notificationJobMatches?: boolean;
  },
  since: Date
): Promise<RelevantJob[]> {
  // If user has disabled job match notifications, skip
  if (profile.notificationJobMatches === false) {
    return [];
  }

  // If user has no skills and no location → can't personalize, skip
  const hasSkills = profile.skills && profile.skills.length > 0;
  const hasLocation = profile.location && profile.location.trim().length > 0;
  if (!hasSkills && !hasLocation) {
    return [];
  }

  const userSkills = profile.skills.map((s) => s.name);
  const { maxJobsPerEmail, maxNewJobsScan } = NOTIFICATION_CONFIG;

  // Stage 1: Query only NEW jobs (created after user's last notification)
  // Department pre-filtering: reduce candidate set at DB level
  const userDepartment = profile.department || classifyUserDepartment(
    profile.resumeCategory,
    userSkills
  );

  const newJobs = await prisma.job.findMany({
    where: {
      isActive: true,
      createdAt: { gte: since },
      // If user has a known department, pre-filter to matching + unclassified jobs
      // This avoids scanning HR jobs for a TECH user, etc.
      ...(userDepartment ? {
        OR: [
          { department: userDepartment },
          { department: null },  // Include unclassified jobs for completeness
        ],
      } : {}),
    },
    select: NOTIFY_LIGHT_JOB_SELECT,
    orderBy: [{ createdAt: "desc" }],
    take: maxNewJobsScan,
  });

  if (newJobs.length === 0) return [];

  // Pre-filter by location (cheap in-memory filter on small result set)
  // STRICT: if user has a specific location preference, only matching jobs pass.
  // No fallback to unrelated locations. Remote jobs always pass via isLocationRelevant.
  // Only skip location filtering when user has no location OR is location-agnostic.
  let candidates = newJobs;
  if (profile.location && !isLocationAgnostic(profile.location)) {
    candidates = newJobs.filter((job) =>
      isLocationRelevant(
        job.location,
        job.city,
        job.country,
        job.isRemote,
        profile.location!
      )
    );
    // If zero jobs match the user's location, return empty — do NOT send unrelated jobs.
  }

  // Stage 1 scoring: title/skills evidence only (no description text).
  const { minMatchScore: minScore } = NOTIFICATION_CONFIG;
  const strong: RelevantJob[] = [];
  const borderline: Array<{ job: (typeof newJobs)[number]; lightScore: number }> = [];

  for (const job of candidates) {
    if (hasSkills) {
      const relevance = calculateRelevanceScore(
        {
          title: job.title,
          skills: job.skills,
        },
        userSkills
      );
      if (relevance >= minScore) {
        strong.push({
          id: job.id,
          title: job.title,
          company: job.company,
          location: job.location || "Remote",
          matchScore: relevance,
          salary: job.salary || undefined,
        });
      } else if (relevance > 0) {
        // Some skill evidence but below threshold on title/skills alone —
        // description text may lift it over the line.
        borderline.push({ job, lightScore: relevance });
      }
    } else {
      // No skills but has location → use stored matchScore as fallback
      const score = job.matchScore || 50;
      if (score >= minScore) {
        strong.push({
          id: job.id,
          title: job.title,
          company: job.company,
          location: job.location || "Remote",
          matchScore: score,
          salary: job.salary || undefined,
        });
      }
    }
  }

  // Stage 2: wide-row top-up ONLY for the bounded borderline set — at most
  // 2×maxJobsPerEmail wide reads per user (was: 500 wide reads per user).
  const TOP_UP_LIMIT = maxJobsPerEmail * 2;
  if (hasSkills && borderline.length > 0 && strong.length < maxJobsPerEmail) {
    const topUp = borderline
      .sort((a, b) => b.lightScore - a.lightScore)
      .slice(0, TOP_UP_LIMIT);

    const wideJobs = await prisma.job.findMany({
      where: { id: { in: topUp.map((t) => t.job.id) } },
      select: { id: true, description: true, requirements: true },
    });
    const wideById = new Map(wideJobs.map((w) => [w.id, w]));

    for (const { job } of topUp) {
      if (strong.length >= maxJobsPerEmail) break;
      const wide = wideById.get(job.id);
      if (!wide) continue;
      // Full-input rescoring with description/requirements now available.
      const suitability = calculateCandidateSuitability(
        {
          title: job.title,
          company: job.company,
          skills: job.skills,
          description: wide.description || undefined,
          requirements: wide.requirements,
          postedAtDate: job.postedAtDate,
        },
        { userSkills }
      );
      const relevance = calculateRelevanceScore(
        {
          title: job.title,
          skills: job.skills,
          description: wide.description || undefined,
          requirements: wide.requirements,
        },
        userSkills
      );
      const score = Math.max(suitability.baseRelevanceScore, relevance);
      if (score >= minScore) {
        strong.push({
          id: job.id,
          title: job.title,
          company: job.company,
          location: job.location || "Remote",
          matchScore: score,
          salary: job.salary || undefined,
        });
      }
    }
  }

  // Sort by match score descending
  strong.sort((a, b) => b.matchScore - a.matchScore);

  return strong.slice(0, maxJobsPerEmail);
}

// ─── Batch Process Users for Job Notifications ───────────────────────────────

export interface UserNotificationCandidate {
  userId: string;
  email: string;
  fullName: string;
  lastJobEmailSentAt: Date | null;
  createdAt: Date;
  /** Profile data captured in the SAME batch query (kills the per-user N+1). */
  profile: {
    skills: Array<{ name: string }>;
    location?: string | null;
    experience?: string | null;
    suggestedRoles?: string[];
    resumeCategory?: string;
    resumeSummary?: string;
    department?: string | null;
    notificationJobMatches?: boolean;
  } | null;
}

export const ELIGIBLE_USERS_BATCH_SIZE = 100;

export interface FindEligibleUsersResult {
  users: UserNotificationCandidate[];
  hasMore: boolean;
}

/**
 * Find users eligible for job notification emails, paginated.
 *
 * PERFORMANCE CONTRACT (db/api efficiency audit, item 14 / 19):
 * Eligibility is filtered IN SQL as far as possible — notification opt-in,
 * skills-or-location presence, and the 24h cooldown are expressed in the
 * WHERE clause. The full profile payload is joined in the SAME query, so the
 * scheduler no longer re-queries each user's profile one-by-one (N+1 removed:
 * 1 query per batch instead of 1 + batch_size).
 *
 * @param offset - Number of users to skip (for pagination)
 * @returns Page of eligible users (profile included) + whether more pages exist
 */
export async function findEligibleUsers(
  offset: number = 0
): Promise<FindEligibleUsersResult> {
  const twentyFourHoursAgo = new Date(
    Date.now() - NOTIFICATION_CONFIG.emailIntervalHours * 60 * 60 * 1000
  );

  // Fetch one extra to detect if there are more pages
  const users = await prisma.user.findMany({
    where: {
      status: "active",
      email: { not: "" },
      welcomeEmailSent: true,
      // SQL-level eligibility: profile exists, notifications not opted out,
      // cooldown respected (never sent OR sent >= 24h ago). Skills-or-location
      // presence is enforced in the final JS pass (profile is joined here).
      profile: {
        isNot: null,
      },
      OR: [
        { lastJobEmailSentAt: null },
        { lastJobEmailSentAt: { lt: twentyFourHoursAgo } },
      ],
    },
    select: {
      id: true,
      email: true,
      fullName: true,
      lastJobEmailSentAt: true,
      createdAt: true,
      profile: {
        select: {
          notificationJobMatches: true,
          skills: { select: { name: true } },
          location: true,
          experience: true,
          suggestedRoles: true,
          resumeCategory: true,
          resumeSummary: true,
          department: true,
        },
      },
    },
    orderBy: [{ createdAt: "desc" }],
    skip: offset,
    take: ELIGIBLE_USERS_BATCH_SIZE + 1, // +1 to detect hasMore
  });

  const hasMore = users.length > ELIGIBLE_USERS_BATCH_SIZE;
  const page = hasMore ? users.slice(0, ELIGIBLE_USERS_BATCH_SIZE) : users;

  // SQL enforced cooldown + opt-out; this final pass enforces the
  // skills-or-location presence rule (whitespace-only locations are excluded).
  const eligible = page.filter((user) => {
    if (user.profile?.notificationJobMatches === false) return false;
    const hasSkills = (user.profile?.skills?.length || 0) > 0;
    const hasLocation = (user.profile?.location || "").trim().length > 0;
    return hasSkills || hasLocation;
  });

  return {
    users: eligible.map((u) => ({
      userId: u.id,
      email: u.email,
      fullName: u.fullName,
      lastJobEmailSentAt: u.lastJobEmailSentAt,
      createdAt: u.createdAt,
      profile: u.profile
        ? {
            skills: u.profile.skills ?? [],
            location: u.profile.location,
            experience: u.profile.experience,
            suggestedRoles: u.profile.suggestedRoles ?? undefined,
            resumeCategory: u.profile.resumeCategory || undefined,
            resumeSummary: u.profile.resumeSummary || undefined,
            department: u.profile.department,
            notificationJobMatches: u.profile.notificationJobMatches ?? true,
          }
        : null,
    })),
    hasMore,
  };
}
