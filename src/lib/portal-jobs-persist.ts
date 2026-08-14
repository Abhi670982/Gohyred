import { JobSourceCategory } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { classifySourceCategory } from "@/lib/source-category";
import { calculateRelevanceScore } from "@/lib/relevance";
import { canonicalizeUrl } from "@/lib/url-cleaner";
import { markExpiredJobsInactive } from "@/lib/job-freshness";
import { buildCanonicalFingerprint } from "@/lib/job-identity";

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

  for (const job of jobs) {
    if (!job || !job.title || !job.company) continue;

    const rawSource = job.source || "linkedin";
    const classified = classifySourceCategory(rawSource, job.sourceProvider);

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

    const canonicalApplyUrl = canonicalizeUrl(job.applyUrl);
    const canonicalSourceUrl = canonicalizeUrl(job.sourceUrl) || canonicalApplyUrl;

    // ── CANONICAL JOB IDENTITY ────────────────────────────────────────────────
    // The upsert key is now the SOURCE-AGNOSTIC canonical fingerprint (normalized
    // company + title + location + employment type). The OLD scheme hashed
    // source + sourceId + URL + title + company + location, so the SAME posting
    // crawled via LinkedIn vs. a company ATS vs. an aggregator produced DIFFERENT
    // hashes and became 1,000+ duplicate DB rows. Fingerprint treats them as ONE
    // job: subsequent crawls UPDATE the existing record instead of inserting.
    const fingerprint = buildCanonicalFingerprint({
      company: job.company,
      title: job.title,
      location: job.location,
      employmentType: job.employmentType ?? job.jobType,
    });

    if (seenHashes.has(fingerprint)) {
      duplicatesSkipped++;
      continue;
    }
    seenHashes.add(fingerprint);

    const parsedPostedDate = job.postedDate && !isNaN(new Date(job.postedDate).getTime())
      ? new Date(job.postedDate)
      : null;

    preparedJobs.push({
      job,
      classified,
      fingerprint,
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
          const { job, classified, fingerprint, canonicalApplyUrl, canonicalSourceUrl, parsedPostedDate, matchScore } = item;

          // Prefer the freshest ACTIVE row for this job so crawls keep updating
          // the live record (and revive stale copies) instead of inserting new ones.
          const existing = await tx.job.findFirst({
            where: { fingerprint },
            orderBy: [{ isActive: "desc" }, { fetchedAt: "desc" }],
          });

          const updateData = {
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
          };

          let dbJob = existing
            ? await tx.job.update({ where: { id: existing.id }, data: updateData })
            : null;

          if (!dbJob) {
            try {
              dbJob = await tx.job.create({
                data: {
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
                  fingerprint,
                  skills: job.skills || [],
                  description: job.description || "",
                  isActive: true,
                  matchScore,
                  fetchedAt: new Date(),
                }
              });
            } catch (createErr: any) {
              // Race with a concurrent crawl inserting the SAME new fingerprint:
              // the partial unique index rejects the duplicate create — instead
              // of failing the whole batch, update the winner.
              if (createErr.code === "P2002") {
                const winner = await tx.job.findFirst({
                  where: { fingerprint },
                  orderBy: [{ isActive: "desc" }, { fetchedAt: "desc" }],
                });
                if (winner) {
                  dbJob = await tx.job.update({ where: { id: winner.id }, data: updateData });
                } else {
                  throw createErr;
                }
              } else {
                throw createErr;
              }
            }
          }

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


