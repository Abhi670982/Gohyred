import { JobSourceCategory } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { classifySourceCategory } from "@/lib/source-category";
import { calculateRelevanceScore } from "@/lib/relevance";
import { canonicalizeUrl } from "@/lib/url-cleaner";
import { markExpiredJobsInactive } from "@/lib/job-freshness";
import crypto from "crypto";

export interface PersistMetrics {
  jobsDiscovered: number;
  jobsInserted: number;
  jobsUpdated: number;
  duplicatesSkipped: number;
  expiredJobsDeactivated: number;
}

export async function persistPortalJobs(
  jobs: any[],
  userId?: string,
  userSkills: string[] = [],
  crawlerRunId?: string | null
): Promise<PersistMetrics> {
  // Always clean up expired/stale jobs in DB during persist pass
  const expiredJobsDeactivated = await markExpiredJobsInactive();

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
    return {
      jobsDiscovered: 0,
      jobsInserted: 0,
      jobsUpdated: 0,
      duplicatesSkipped: 0,
      expiredJobsDeactivated
    };
  }

  let jobsInserted = 0;
  let jobsUpdated = 0;
  let duplicatesSkipped = 0;

  const lowerSkills = userSkills.map(s => s.toLowerCase().trim());
  const BATCH_SIZE = 10;

  // 1. In-Memory Multi-Field Deduplication
  const preparedJobs: any[] = [];
  const seenHashes = new Set<string>();

  const { normalizeJobUrl, isValidJobUrl, validateJobSourceIntegrity } = require("@/lib/job-url-integrity");

  for (const job of jobs) {
    if (!job || !job.title || !job.company) continue;

    const rawSource = job.source || "linkedin";
    const rawUrl = job.applyUrl || job.sourceUrl;

    const cleanUrl = normalizeJobUrl(rawSource, rawUrl);
    if (!cleanUrl || !isValidJobUrl(cleanUrl)) {
      // Step 3 Requirement: Reject job record if valid job-specific URL cannot be determined
      continue;
    }

    const integrity = validateJobSourceIntegrity(rawSource, cleanUrl);
    if (integrity.isHomepage || integrity.isInvalidUrl) {
      continue;
    }

    const finalSource = integrity.correctedSource;
    const classified = classifySourceCategory(finalSource, job.sourceProvider);

    // Enforce JOB_PORTAL category
    if (classified.category !== JobSourceCategory.JOB_PORTAL) {
      continue;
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

    const canonicalApplyUrl = cleanUrl;
    const canonicalSourceUrl = cleanUrl;
    
    // Multi-field deduplication hash
    const hashInput = `job_portal-${finalSource}-${job.sourceId || ""}-${canonicalApplyUrl}-${job.title}-${job.company}-${job.location || ""}`.toLowerCase();
    const dedupeHash = crypto.createHash("sha256").update(hashInput).digest("hex");

    if (seenHashes.has(dedupeHash)) {
      duplicatesSkipped++;
      continue;
    }
    seenHashes.add(dedupeHash);

    const parsedPostedDate = job.postedDate && !isNaN(new Date(job.postedDate).getTime())
      ? new Date(job.postedDate)
      : null;

    preparedJobs.push({
      job: { ...job, source: finalSource },
      classified,
      dedupeHash,
      canonicalApplyUrl,
      canonicalSourceUrl,
      parsedPostedDate,
      matchScore,
    });
  }

  // 2. Controlled Transaction Batching
  for (let i = 0; i < preparedJobs.length; i += BATCH_SIZE) {
    const batch = preparedJobs.slice(i, i + BATCH_SIZE);

    try {
      await prisma.$transaction(async (tx) => {
        for (const item of batch) {
          const { job, classified, dedupeHash, canonicalApplyUrl, canonicalSourceUrl, parsedPostedDate, matchScore } = item;

          const existing = await tx.job.findUnique({ where: { dedupeHash } });

          const dbJob = await tx.job.upsert({
            where: { dedupeHash },
            update: {
              title: job.title,
              company: job.company,
              location: job.location,
              isRemote: job.isRemote,
              applyUrl: canonicalApplyUrl || job.applyUrl,
              sourceUrl: canonicalSourceUrl || job.sourceUrl,
              postedAtDate: parsedPostedDate || undefined,
              sourceCategory: JobSourceCategory.JOB_PORTAL,
              sourceProvider: classified.provider,
              isActive: true,
              matchScore,
              fetchedAt: new Date(),
            },
            create: {
              title: job.title,
              company: job.company,
              location: job.location,
              isRemote: job.isRemote,
              applyUrl: canonicalApplyUrl || job.applyUrl,
              sourceUrl: canonicalSourceUrl || job.sourceUrl,
              postedAtDate: parsedPostedDate || new Date(),
              source: job.source || "linkedin",
              sourceCategory: JobSourceCategory.JOB_PORTAL,
              sourceProvider: classified.provider,
              sourceId: job.sourceId,
              dedupeHash,
              skills: job.skills || [],
              description: job.description || "",
              isActive: true,
              matchScore,
              fetchedAt: new Date(),
            }
          });

          if (existing) {
            jobsUpdated++;
          } else {
            jobsInserted++;
          }

          if (userId) {
            await tx.userJob.upsert({
              where: {
                userId_jobId: {
                  userId,
                  jobId: dbJob.id,
                }
              },
              update: {
                matchedSkills: lowerSkills,
                matchScore,
              },
              create: {
                userId,
                jobId: dbJob.id,
                matchedSkills: lowerSkills,
                matchScore,
                discoveredAt: new Date(),
              }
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
          expiredJobs: expiredJobsDeactivated,
        }
      });
    } catch (err: any) {
      console.warn("[Persist DB Warning] Failed updating crawler run metrics:", err.message);
    }
  }

  return {
    jobsDiscovered: jobs.length,
    jobsInserted,
    jobsUpdated,
    duplicatesSkipped,
    expiredJobsDeactivated,
  };
}

function dedupeKeyHash(input: string): string {
  return input;
}
