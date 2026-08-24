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
 * Find new, relevant jobs for a specific user based on their profile and preferences.
 * Uses the existing matching infrastructure (relevance + candidate suitability).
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
  const { minMatchScore, maxJobsPerEmail, maxNewJobsScan } = NOTIFICATION_CONFIG;

  // Step 1: Query only NEW jobs (created after user's last notification)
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
    select: {
      id: true,
      title: true,
      company: true,
      location: true,
      city: true,
      country: true,
      isRemote: true,
      skills: true,
      description: true,
      requirements: true,
      matchScore: true,
      salary: true,
      postedAtDate: true,
      category: true,
      department: true,
    },
    orderBy: [{ createdAt: "desc" }],
    take: maxNewJobsScan,
  });

  if (newJobs.length === 0) return [];

  // Step 2: Pre-filter by location (cheap in-memory filter on small result set)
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

  // Step 3: Score each candidate using existing matching logic
  const scored: RelevantJob[] = [];

  for (const job of candidates) {
    if (scored.length >= maxJobsPerEmail) break;

    let score: number;

    if (hasSkills) {
      // Use the existing candidate suitability scoring
      const suitability = calculateCandidateSuitability(
        {
          title: job.title,
          company: job.company,
          skills: job.skills,
          description: job.description || undefined,
          requirements: job.requirements,
          postedAtDate: job.postedAtDate,
        },
        { userSkills }
      );
      score = suitability.baseRelevanceScore;

      // Also check relevance score for a secondary signal
      const relevance = calculateRelevanceScore(
        {
          title: job.title,
          skills: job.skills,
          description: job.description || undefined,
          requirements: job.requirements,
        },
        userSkills
      );

      // Take the better of the two scores
      score = Math.max(score, relevance);
    } else {
      // No skills but has location → use stored matchScore as fallback
      score = job.matchScore || 50;
    }

    if (score >= minMatchScore) {
      scored.push({
        id: job.id,
        title: job.title,
        company: job.company,
        location: job.location || "Remote",
        matchScore: score,
        salary: job.salary || undefined,
      });
    }
  }

  // Sort by match score descending
  scored.sort((a, b) => b.matchScore - a.matchScore);

  return scored.slice(0, maxJobsPerEmail);
}

// ─── Batch Process Users for Job Notifications ───────────────────────────────

export interface UserNotificationCandidate {
  userId: string;
  email: string;
  fullName: string;
  lastJobEmailSentAt: Date | null;
  createdAt: Date;
}

export const ELIGIBLE_USERS_BATCH_SIZE = 100;

export interface FindEligibleUsersResult {
  users: UserNotificationCandidate[];
  hasMore: boolean;
}

/**
 * Find users eligible for job notification emails, paginated.
 * Criteria:
 * - Active user with valid email
 * - Welcome email already sent
 * - Job match notifications enabled (or default true)
 * - Has a profile with skills or location for personalization
 * - Either never received a job email OR last one was >= 24 hours ago
 *
 * @param offset - Number of users to skip (for pagination)
 * @returns Page of eligible users + whether more pages exist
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
      profile: {
        isNot: null,
      },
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
        },
      },
    },
    orderBy: [{ createdAt: "desc" }],
    skip: offset,
    take: ELIGIBLE_USERS_BATCH_SIZE + 1, // +1 to detect hasMore
  });

  const hasMore = users.length > ELIGIBLE_USERS_BATCH_SIZE;
  const page = hasMore ? users.slice(0, ELIGIBLE_USERS_BATCH_SIZE) : users;

  // Filter: only include users who have skills or location for personalization
  // and who haven't received a job email in the last 24 hours
  const eligible = page.filter((user) => {
    // Must have notification enabled (default true)
    if (user.profile?.notificationJobMatches === false) return false;

    // Must have some personalization data
    const hasSkills = (user.profile?.skills?.length || 0) > 0;
    const hasLocation = (user.profile?.location || "").trim().length > 0;
    if (!hasSkills && !hasLocation) return false;

    // Check timing: never sent OR last sent >= 24 hours ago
    if (!user.lastJobEmailSentAt) return true;
    return user.lastJobEmailSentAt < twentyFourHoursAgo;
  });

  return {
    users: eligible.map((u) => ({
      userId: u.id,
      email: u.email,
      fullName: u.fullName,
      lastJobEmailSentAt: u.lastJobEmailSentAt,
      createdAt: u.createdAt,
    })),
    hasMore,
  };
}
