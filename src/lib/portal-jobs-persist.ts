import { JobSourceCategory, JobType, ExperienceLevel, LocationType } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { classifySourceCategory } from "@/lib/source-category";
import { calculateRelevanceScore } from "@/lib/relevance";
import { canonicalizeUrl } from "@/lib/url-cleaner";
import { markExpiredJobsInactive } from "@/lib/job-freshness";
import {
  buildJobIdentity,
  buildContentHash,
  JobIdentity,
} from "@/lib/job-identity";
import { identityColumnsAvailable } from "@/lib/identity-support";
import { classifyJobDepartment } from "@/lib/departments";
import { normalizeCompanyName } from "@/lib/startup-radar/company-normalizer";

export interface PersistMetrics {
  jobsDiscovered: number;
  jobsInserted: number;
  jobsUpdated: number;
  /** Existing rows that were unchanged → skipped WITHOUT a DB write. */
  jobsSkippedKnown: number;
  /** Duplicates within the same crawl run (same fingerprint seen twice). */
  duplicatesSkipped: number;
  expiredJobsDeactivated: number;
  /** Inserted/updated jobs with no reliable source posting date. */
  datelessJobs: number;
}

// Fields needed for identity resolution + change detection.
const EXISTING_SELECT = {
  id: true,
  title: true,
  company: true,
  location: true,
  locationType: true,
  applyUrl: true,
  sourceUrl: true,
  description: true,
  postedAtDate: true,
  salary: true,
  salaryMin: true,
  salaryMax: true,
  experience: true,
  experienceLevel: true,
  category: true,
  skills: true,
  isActive: true,
  fetchedAt: true,
  type: true,
  jobType: true,
  isRemote: true,
  city: true,
  country: true,
  sourceJobKey: true,
  canonicalUrlKey: true,
  fingerprint: true,
  department: true,
} as const;

import { classifyEmploymentType } from "@/lib/utils/classifyEmploymentType";

function mapToExperienceLevel(rawExp: string | null | undefined, title?: string | null, jobType?: JobType): ExperienceLevel {
  const normalized = String(rawExp || "").toLowerCase().trim();
  const lowerTitle = String(title || "").toLowerCase();

  if (jobType === JobType.internship) {
    return ExperienceLevel.entry;
  }
  if (
    normalized === "entry" ||
    normalized.includes("entry") ||
    normalized.includes("junior") ||
    normalized.includes("fresher") ||
    lowerTitle.includes("junior") ||
    lowerTitle.includes("jr.") ||
    lowerTitle.includes("fresher") ||
    lowerTitle.includes("entry level") ||
    lowerTitle.includes("entry-level") ||
    lowerTitle.includes("graduate") ||
    /\b(intern|interns|internship|internships)\b/i.test(lowerTitle)
  ) {
    return ExperienceLevel.entry;
  }
  if (
    normalized === "lead" ||
    normalized.includes("lead") ||
    normalized.includes("principal") ||
    normalized.includes("staff") ||
    normalized.includes("director") ||
    normalized.includes("head") ||
    lowerTitle.includes("lead") ||
    lowerTitle.includes("principal") ||
    lowerTitle.includes("staff")
  ) {
    return ExperienceLevel.lead;
  }
  if (
    normalized === "executive" ||
    lowerTitle.includes("vp") ||
    lowerTitle.includes("chief") ||
    lowerTitle.includes("cto") ||
    lowerTitle.includes("ceo")
  ) {
    return ExperienceLevel.executive;
  }
  if (
    normalized === "senior" ||
    normalized.includes("senior") ||
    normalized.includes("sr") ||
    lowerTitle.includes("senior") ||
    lowerTitle.includes("sr.") ||
    lowerTitle.includes("sr ")
  ) {
    return ExperienceLevel.senior;
  }
  return ExperienceLevel.mid;
}

function formatExperienceString(rawExp: string | null | undefined, expLevel: ExperienceLevel): string {
  if (rawExp && typeof rawExp === "string") {
    const trimmed = rawExp.trim();
    if (trimmed && !["entry", "mid", "senior", "lead", "executive"].includes(trimmed.toLowerCase())) {
      return trimmed;
    }
  }
  switch (expLevel) {
    case ExperienceLevel.entry:
      return "Entry Level";
    case ExperienceLevel.senior:
      return "Senior (5+ yrs)";
    case ExperienceLevel.lead:
      return "Lead / Principal";
    case ExperienceLevel.executive:
      return "Executive";
    case ExperienceLevel.mid:
    default:
      return "Mid Level";
  }
}

function mapToLocationType(isRemote: boolean, location?: string | null, rawLocationType?: string | null): LocationType {
  if (rawLocationType) {
    const lower = rawLocationType.toLowerCase().trim();
    if (lower === "remote") return LocationType.remote;
    if (lower === "hybrid") return LocationType.hybrid;
    if (lower === "onsite" || lower === "on-site") return LocationType.onsite;
  }
  if (isRemote) return LocationType.remote;
  const loc = (location || "").toLowerCase();
  if (loc.includes("remote") || loc.includes("wfh") || loc.includes("anywhere")) {
    return LocationType.remote;
  }
  if (loc.includes("hybrid")) {
    return LocationType.hybrid;
  }
  return LocationType.onsite;
}

function formatSalary(rawSalary?: string | null, salaryMin?: number | null, salaryMax?: number | null): string {
  if (rawSalary && rawSalary.trim() && rawSalary !== "Not disclosed") {
    return rawSalary.trim();
  }
  if (typeof salaryMin === "number" && typeof salaryMax === "number" && salaryMin > 0 && salaryMax > 0) {
    return `₹${Math.round(salaryMin / 100000)}L – ₹${Math.round(salaryMax / 100000)}L`;
  }
  return rawSalary || "Not disclosed";
}

interface PreparedJob {
  job: any;
  classified: { category: JobSourceCategory; provider: string; isVerified: boolean };
  identity: JobIdentity;
  canonicalApplyUrl: string | null;
  parsedPostedDate: Date | null;
  matchScore: number;
  contentHash: string;
}

function prepareJob(job: any, userSkills: string[]): PreparedJob | null {
  if (!job || !job.title || !job.company) return null;

  const rawSource = job.source || "linkedin";
  const classified = classifySourceCategory(rawSource, job.sourceProvider);

  // Enforce JOB_PORTAL category
  if (classified.category !== JobSourceCategory.JOB_PORTAL) {
    return null;
  }

  const matchScore = calculateRelevanceScore(
    {
      title: job.title,
      skills: job.skills,
      description: job.description,
      requirements: job.requirements,
    },
    userSkills
  );

  const canonicalApplyUrl = canonicalizeUrl(job.applyUrl);
  const identity = buildJobIdentity({
    source: rawSource,
    sourceJobId: job.sourceId,
    sourceUrl: job.sourceUrl,
    applyUrl: job.applyUrl,
    company: job.company,
    title: job.title,
    location: job.location,
    employmentType: job.employmentType ?? job.jobType ?? job.type,
  });

  // Real posting date from the source — NEVER crawl time.
  let parsedPostedDate: Date | null = null;
  if (job.postedDate || job.postedAt || job.postedAtDate || job.postedAtISO) {
    const candidate = job.postedDate || job.postedAtISO || job.postedAt || job.postedAtDate;
    const d = new Date(candidate);
    if (!isNaN(d.getTime())) parsedPostedDate = d;
  }

  const contentHash = buildContentHash({
    title: job.title,
    company: job.company,
    location: job.location,
    applyUrl: job.applyUrl,
    sourceUrl: job.sourceUrl,
    description: job.description,
    postedAtDate: parsedPostedDate,
    salary: job.salary || job.salaryText,
    employmentType: job.employmentType ?? job.jobType ?? job.type,
    isRemote: job.isRemote,
  });

  return {
    job,
    classified,
    identity,
    canonicalApplyUrl,
    parsedPostedDate,
    matchScore,
    contentHash,
  };
}

/**
 * Multi-level existing-job lookup, strongest identity first:
 *   LEVEL 1 — (source, sourceJobId)  → sourceJobKey
 *   LEVEL 2 — canonical URL          → canonicalUrlKey
 *   LEVEL 3 — canonical fingerprint  → company+title+location+type
 *
 * The fingerprint fallback is what collapses the SAME posting crawled from
 * different providers (LinkedIn vs company ATS vs aggregator) into ONE record.
 * Degrades gracefully to fingerprint-only before the identity migration runs.
 */
async function findExistingJob(tx: any, identity: JobIdentity) {
  const orderBy = [{ isActive: "desc" as const }, { fetchedAt: "desc" as const }];

  if (identity.sourceJobKey && (await identityColumnsAvailable())) {
    const bySource = await tx.job.findFirst({ where: { sourceJobKey: identity.sourceJobKey }, orderBy, select: EXISTING_SELECT });
    if (bySource) return bySource;
  }

  if (identity.canonicalUrlKey && (await identityColumnsAvailable())) {
    const byUrl = await tx.job.findFirst({ where: { canonicalUrlKey: identity.canonicalUrlKey }, orderBy, select: EXISTING_SELECT });
    if (byUrl) return byUrl;
  }

  return tx.job.findFirst({ where: { fingerprint: identity.fingerprint }, orderBy, select: EXISTING_SELECT });
}

export async function persistPortalJobs(
  jobs: any[],
  userId?: string,
  userSkills: string[] = [],
  crawlerRunId?: string | null
): Promise<PersistMetrics> {
  // Always clean up expired/stale jobs in DB during persist pass
  const expiredJobsDeactivated = await markExpiredJobsInactive();

  const emptyMetrics: PersistMetrics = {
    jobsDiscovered: 0,
    jobsInserted: 0,
    jobsUpdated: 0,
    jobsSkippedKnown: 0,
    duplicatesSkipped: 0,
    expiredJobsDeactivated,
    datelessJobs: 0,
  };

  if (!jobs || jobs.length === 0) {
    if (crawlerRunId) {
      try {
        await prisma.crawlerRun.update({
          where: { id: crawlerRunId },
          data: { expiredJobs: expiredJobsDeactivated }
        });
      } catch (err: any) {
        console.warn("[Persist DB Warning] Failed updating crawler run expired jobs:", err.message);
      }
    }
    return emptyMetrics;
  }

  let jobsInserted = 0;
  let jobsUpdated = 0;
  let jobsSkippedKnown = 0;
  let duplicatesSkipped = 0;
  let datelessJobs = 0;

  const lowerSkills = userSkills.map(s => s.toLowerCase().trim());
  const BATCH_SIZE = 10;

  // 1. In-Memory preparation + multi-field deduplication
  const preparedJobs: PreparedJob[] = [];
  const seenFingerprints = new Set<string>();

  for (const job of jobs) {
    const prepared = prepareJob(job, lowerSkills);
    if (!prepared) continue;

    // Intra-run dedup: the same posting from different providers in ONE run
    // collapses to a single card (fingerprint).
    if (seenFingerprints.has(prepared.identity.fingerprint)) {
      duplicatesSkipped++;
      continue;
    }
    seenFingerprints.add(prepared.identity.fingerprint);

    if (!prepared.parsedPostedDate) datelessJobs++;

    preparedJobs.push(prepared);
  }

  // 2. Controlled Transaction Batching
  for (let i = 0; i < preparedJobs.length; i += BATCH_SIZE) {
    const batch = preparedJobs.slice(i, i + BATCH_SIZE);

    try {
      await prisma.$transaction(async (tx) => {
        // Parallelize database queries: resolve existing records concurrently for this batch
        const lookups = await Promise.all(
          batch.map((item) => findExistingJob(tx, item.identity))
        );

        for (let idx = 0; idx < batch.length; idx++) {
          const item = batch[idx];
          const existing = lookups[idx];
          const { job, classified, identity, canonicalApplyUrl, parsedPostedDate, matchScore, contentHash } = item;

          const rawJobType = job.employmentType ?? job.jobType ?? job.type;
          const empClassification = classifyEmploymentType({
            title: job.title,
            rawType: rawJobType,
            source: job.source,
          });
          const pgType = empClassification.prismaType as JobType;
          const pgJobTypeStr = empClassification.prismaJobType;

          const rawExp = job.experienceLevel ?? job.experience ?? job.experienceText;
          const pgExpLevel = mapToExperienceLevel(rawExp, job.title, pgType);
          const experienceString = formatExperienceString(rawExp, pgExpLevel);

          const isRemote = Boolean(job.isRemote || job.location?.toLowerCase().includes("remote") || job.location?.toLowerCase().includes("wfh"));
          const locationType = mapToLocationType(isRemote, job.location, job.locationType);

          const salaryMin = typeof job.salaryMin === "number" && !isNaN(job.salaryMin) ? Math.round(job.salaryMin) : 0;
          const salaryMax = typeof job.salaryMax === "number" && !isNaN(job.salaryMax) ? Math.round(job.salaryMax) : 0;
          const salary = formatSalary(job.salary || job.salaryText, salaryMin, salaryMax);

          const category = job.category || "General";
          const department = existing?.department || classifyJobDepartment(job.title, job.skills || [], category);

          const skills = Array.isArray(job.skills) ? job.skills : [];
          const description = job.description || "";
          const requirements = Array.isArray(job.requirements) ? job.requirements : [];
          const responsibilities = Array.isArray(job.responsibilities) ? job.responsibilities : [];
          const benefits = Array.isArray(job.benefits) ? job.benefits : [];

          const city = job.city || (job.location ? job.location.split(",")[0]?.trim() : null);
          const country = job.country || (job.location?.toLowerCase().includes("india") ? "India" : null);

          const updateData: any = {
            title: job.title,
            company: job.company,
            location: job.location,
            locationType,
            isRemote,
            city,
            country,
            type: pgType,
            jobType: pgJobTypeStr,
            experience: experienceString,
            experienceLevel: pgExpLevel,
            salary,
            salaryMin,
            salaryMax,
            salaryCurrency: job.salaryCurrency || null,
            salaryPeriod: job.salaryPeriod || null,
            category,
            skills,
            applyUrl: canonicalApplyUrl || job.applyUrl,
            sourceUrl: identity.canonicalUrl || job.sourceUrl,
            sourceCategory: classified.category,
            sourceProvider: classified.provider,
            fingerprint: identity.fingerprint,
            matchScore,
            fetchedAt: new Date(),
            department,
            normalizedCompany: normalizeCompanyName(job.company),
          };

          // Only update large text columns if they don't already exist or are genuinely new (for inserts)
          let hasNewDescription = true;

          if (job.companyLogo || job.logo) {
            updateData.companyLogo = job.companyLogo || job.logo;
          }
          if (job.companyColor) {
            updateData.companyColor = job.companyColor;
          }

          // Identity columns are written only when the migration is applied.
          if (await identityColumnsAvailable()) {
            updateData.sourceJobKey = identity.sourceJobKey;
            updateData.canonicalUrlKey = identity.canonicalUrlKey;
          }

          // Never let crawl time leak into the posting date:
          //  - source provided a date → use it
          //  - source dateless but existing row has a date → PRESERVE it
          //  - otherwise → null (dateless, handled gracefully in UI)
          if (parsedPostedDate) {
            updateData.postedAtDate = parsedPostedDate;
            updateData.postedAt = toRelativeDisplay(parsedPostedDate);
          }

          let dbJobId: string | null = existing?.id || null;

          if (existing) {
            // Unchanged detection: identical content + already active → SKIP
            // (no DB write at all). This is what stops the crawler from
            // repeatedly writing the same jobs on every run.
            const existingHash = buildContentHash({
              title: existing.title,
              company: existing.company,
              location: existing.location,
              applyUrl: existing.applyUrl,
              sourceUrl: existing.sourceUrl,
              description: existing.description,
              postedAtDate: existing.postedAtDate,
              salary: existing.salary,
              employmentType: existing.type ?? existing.jobType,
              isRemote: existing.isRemote,
            });

            if (existing.isActive && existingHash === contentHash) {
              jobsSkippedKnown++;
              continue;
            }

            // Omit TOAST-heavy columns if they haven't changed to prevent WAL bloat
            if (existing.description === description) hasNewDescription = false;
            // The JSON fields aren't projected in EXISTING_SELECT currently, but we don't fetch them to save egress.
            // Description is the main culprit for TOAST bloat.

            if (hasNewDescription) updateData.description = description;
            updateData.requirements = requirements;
            updateData.responsibilities = responsibilities;
            updateData.benefits = benefits;

            // Preserve existing posting date when the new crawl has none.
            if (!parsedPostedDate && existing.postedAtDate) {
              updateData.postedAtDate = existing.postedAtDate;
            }

            await tx.job.update({ where: { id: existing.id }, data: { ...updateData, isActive: true } });
            jobsUpdated++;
          } else {
            // Dateless → store NULL (never crawl time)
            if (!parsedPostedDate) {
              updateData.postedAtDate = null;
              updateData.postedAt = "Recently listed";
            } else {
              updateData.postedAt = toRelativeDisplay(parsedPostedDate);
            }

            try {
              const createData: any = {
                source: job.source || "linkedin",
                sourceId: job.sourceId,
                companyLogo: job.companyLogo || job.logo || "",
                companyColor: job.companyColor || "#6366f1",
                isActive: true,
                description,
                requirements,
                responsibilities,
                benefits,
                ...updateData,
              };
              if (await identityColumnsAvailable()) {
                createData.sourceJobKey = identity.sourceJobKey;
                createData.canonicalUrlKey = identity.canonicalUrlKey;
              }
              const created = await tx.job.create({ data: createData });
              dbJobId = created.id;
              jobsInserted++;
            } catch (createErr: any) {
              // Race with a concurrent crawl inserting the SAME identity: the
              // partial unique indexes reject the duplicate create — update the
              // winner instead of failing the batch or creating a second row.
              if (createErr.code === "P2002") {
                const winner = await findExistingJob(tx, identity);
                if (winner) {
                  await tx.job.update({ where: { id: winner.id }, data: { ...updateData, isActive: true } });
                  dbJobId = winner.id;
                  jobsUpdated++;
                } else {
                  throw createErr;
                }
              } else {
                throw createErr;
              }
            }
          }

          if (userId && dbJobId) {
            await tx.userJob.upsert({
              where: { userId_jobId: { userId, jobId: dbJobId } },
              update: { matchedSkills: lowerSkills, matchScore },
              create: { userId, jobId: dbJobId, matchedSkills: lowerSkills, matchScore, discoveredAt: new Date() },
            });
          }
        }
      }, { timeout: 60000 });
    } catch (err: any) {
      console.error(`[Portal Jobs Persist] Error persisting batch of ${batch.length} jobs:`, err.message);
    }
  }

  // Update CrawlerRun DB record if crawlerRunId provided
  if (crawlerRunId) {
    try {
      await prisma.crawlerRun.update({
        where: { id: crawlerRunId },
        data: {
          newJobs: jobsInserted,
          updatedJobs: jobsUpdated,
          duplicateJobs: duplicatesSkipped,
          skippedKnownJobs: jobsSkippedKnown,
          expiredJobs: expiredJobsDeactivated,
        }
      });
    } catch (err: any) {
      console.warn("[Persist DB Warning] Failed updating crawler run metrics:", err.message);
    }
  }

  // ── STARTUP RADAR ENRICHMENT (post-persistence, non-blocking) ────
  // Sync startup records from the newly persisted job batch.
  // Runs AFTER all job transactions complete — if enrichment fails,
  // jobs are already safe in DB. Never couples job persistence to
  // optional startup enrichment.
  if (jobsInserted > 0 || jobsUpdated > 0) {
    try {
      const { syncStartupsFromJobBatch } = await import("./startup-radar/batch-enrichment");
      const enrichedJobs = jobs.filter(j => j && j.title && j.company);
      const enrichmentResult = await syncStartupsFromJobBatch(enrichedJobs);
      if (enrichmentResult.startupsCreated > 0 || enrichmentResult.startupsUpdated > 0) {
        console.log(
          `[Persist] Startup Radar enrichment: ${enrichmentResult.startupsCreated} created, ` +
          `${enrichmentResult.startupsUpdated} updated, ${enrichmentResult.enrichmentQueued} queued for location enrichment`
        );
      }
    } catch (enrichErr: any) {
      // NON-FATAL: startup enrichment failure must never lose persisted jobs
      console.warn(`[Persist] Startup Radar enrichment failed (jobs are safe):`, enrichErr.message);
    }
  }

  return {
    jobsDiscovered: jobs.length,
    jobsInserted,
    jobsUpdated,
    jobsSkippedKnown,
    duplicatesSkipped,
    expiredJobsDeactivated,
    datelessJobs,
  };
}

/** Relative display string derived from the REAL posting date. */
function toRelativeDisplay(date: Date): string {
  const diffMs = Date.now() - date.getTime();
  const diffMins = Math.floor(diffMs / 60000);
  const diffHrs = Math.floor(diffMs / 3600000);
  const diffDays = Math.floor(diffMs / 86400000);
  if (diffMins < 1) return "Just now";
  if (diffMins < 60) return `${diffMins} minute${diffMins > 1 ? "s" : ""} ago`;
  if (diffHrs < 24) return `${diffHrs} hour${diffHrs > 1 ? "s" : ""} ago`;
  if (diffDays < 30) return `${diffDays} day${diffDays > 1 ? "s" : ""} ago`;
  const diffMonths = Math.floor(diffDays / 30);
  return `${diffMonths} month${diffMonths > 1 ? "s" : ""} ago`;
}
