/**
 * JobSpy — Shared Ingestion Pipeline
 *
 * Extracted verbatim from scripts/run-jobspy-bulk.ts so that BOTH the CLI
 * runner and the Unified Crawler Orchestrator use the EXACT same validation,
 * deduplication, identity, and persistence path. No second JobSpy crawler.
 */

import fs from "fs";
import path from "path";
import { prisma } from "../prisma";
import { buildJobIdentity, buildContentHash } from "../job-identity";
import { canonicalizeUrl } from "../url-cleaner";
import { JobSourceCategory, LocationType, ExperienceLevel, JobType } from "@prisma/client";
import { classifyJobDepartment } from "../departments";

// ─── Helpers (moved unchanged from run-jobspy-bulk.ts) ───────────────────────

function toRelativeDisplay(d: Date): string {
  const diff = Date.now() - d.getTime();
  const days = Math.floor(diff / (1000 * 60 * 60 * 24));
  if (days === 0) return "Today";
  if (days === 1) return "Yesterday";
  return `${days} days ago`;
}

function getExperienceLevel(title: string): ExperienceLevel {
  const t = title.toLowerCase();
  if (t.includes("intern") || t.includes("junior") || t.includes("jr") || t.includes("trainee") || t.includes("graduate") || t.includes("entry") || t.includes("fresh") || t.includes("apprentice")) {
    return ExperienceLevel.entry;
  }
  if (t.includes("lead") || t.includes("principal") || t.includes("architect") || t.includes("manager") || t.includes("head") || t.includes("chief")) {
    return ExperienceLevel.lead;
  }
  if (t.includes("senior") || t.includes("sr") || t.includes("director") || t.includes("vp") || t.includes("executive")) {
    return ExperienceLevel.senior;
  }
  return ExperienceLevel.mid;
}

function getJobType(jobTypeStr: string | null | undefined, title: string): JobType {
  const t = title.toLowerCase();
  const jt = (jobTypeStr || "").toLowerCase();
  if (
    t.includes("intern") ||
    t.includes("internship") ||
    t.includes("apprentice") ||
    t.includes("trainee") ||
    t.includes("co-op") ||
    t.includes("coop") ||
    t.includes("student") ||
    jt.includes("intern") ||
    jt.includes("apprentice") ||
    jt.includes("trainee")
  ) {
    return JobType.internship;
  }
  if (jt.includes("part")) {
    return JobType.part_time;
  }
  if (jt.includes("contract") || jt.includes("temp")) {
    return JobType.contract;
  }
  return JobType.full_time;
}

// ─── Public API ──────────────────────────────────────────────────────────────

export interface JobSpyOutput {
  metadata?: {
    total_raw_fetched?: number;
    expired_count?: number;
    invalid_title_count?: number;
    invalid_company_count?: number;
    invalid_date_count?: number;
    portal_errors?: string[];
  };
  jobs: any[];
}

export interface JobSpyIngestStats {
  totalFetched: number;
  expiredCount: number;
  invalidTitleCount: number;
  invalidCompanyCount: number;
  invalidDateCount: number;
  duplicateDBCount: number;
  newRecordsCount: number;
  persistedCount: number;
  persistedSources: Set<string>;
  jobsCount: number;
  internshipsCount: number;
  sourceTotals: Record<string, number>;
  countryTotals: Record<string, number>;
  jobTypeTotals: Record<string, number>;
  portalErrors: string[];
  errors: string[];
  jobsProcessed: any[];
}

/**
 * Ingest one or more JobSpy Python outputs (metadata + validated jobs) through
 * the existing validation → dedup → identity → create path. Returns aggregate
 * stats. One logical cache invalidation for the whole batch, only when jobs
 * were actually persisted.
 */
export async function ingestJobSpyOutputs(
  outputs: JobSpyOutput[],
  { write }: { write: boolean }
): Promise<JobSpyIngestStats> {
  const now = new Date();
  const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

  const stats: JobSpyIngestStats = {
    totalFetched: 0,
    expiredCount: 0,
    invalidTitleCount: 0,
    invalidCompanyCount: 0,
    invalidDateCount: 0,
    duplicateDBCount: 0,
    newRecordsCount: 0,
    persistedCount: 0,
    persistedSources: new Set<string>(),
    jobsCount: 0,
    internshipsCount: 0,
    sourceTotals: {},
    countryTotals: {},
    jobTypeTotals: {},
    portalErrors: [],
    errors: [],
    jobsProcessed: [],
  };

  const allJobsToProcess: any[] = [];

  // Merge outputs (fetch phase)
  for (const fileData of outputs) {
    const metadata = fileData.metadata || {};
    const jobs = fileData.jobs || [];

    stats.totalFetched += metadata.total_raw_fetched || 0;
    stats.expiredCount += metadata.expired_count || 0;
    stats.invalidTitleCount += metadata.invalid_title_count || 0;
    stats.invalidCompanyCount += metadata.invalid_company_count || 0;
    stats.invalidDateCount += metadata.invalid_date_count || 0;

    if (metadata.portal_errors && Array.isArray(metadata.portal_errors)) {
      stats.portalErrors.push(...metadata.portal_errors);
    }

    allJobsToProcess.push(...jobs);
  }

  // Ingestion and Deduplication Pass (unchanged from the original script)
  for (const raw of allJobsToProcess) {
    const title = (raw.title || "").trim();
    const company = (raw.company || "").trim();
    const loc = (raw.location || "").trim();
    const source = raw.site || "indeed";
    const sourceId = raw.id ? String(raw.id) : null;
    const originalJobUrl = raw.job_url || "";
    const directApplyUrl = raw.job_url_direct || "";

    const dateStr = raw.date_posted;
    if (!dateStr) {
      stats.invalidDateCount++;
      continue;
    }
    const postedAtDate = new Date(dateStr);
    if (isNaN(postedAtDate.getTime())) {
      stats.invalidDateCount++;
      continue;
    }
    if (postedAtDate < thirtyDaysAgo) {
      stats.expiredCount++;
      continue;
    }

    const mappedSource = source.toLowerCase();
    const canonicalApplyUrl = canonicalizeUrl(directApplyUrl || originalJobUrl);

    // Identity is resolved before dedupe so the lookup key matches the key this
    // same record writes (canonicalUrlKey) instead of applyUrl. applyUrl has no
    // index, so an (source, sourceId) OR (source, applyUrl) predicate forced a
    // sequential scan on every row (~2.3k blocks/call over 8.2k calls in prod).
    // Both predicates below are index-backed: jobs_sourceId_idx, then
    // jobs_canonicalUrlKey_idx.
    const identity = buildJobIdentity({
      source: mappedSource,
      sourceJobId: sourceId,
      sourceUrl: originalJobUrl,
      applyUrl: directApplyUrl || originalJobUrl,
      company,
      title,
      location: loc,
      employmentType: raw.job_type,
    });

    // Primary Deduplication Check (Level 1 source+sourceId / Level 2 canonical URL)
    let isDuplicate = false;
    try {
      // LEVEL 1 — strongest, and jobs_sourceId_idx answers it in O(log n).
      let existing = sourceId
        ? await prisma.job.findFirst({
            where: { source: mappedSource, sourceId },
            select: { id: true }
          })
        : null;

      // LEVEL 2 — canonical URL, via the same key persisted at insert time.
      if (!existing && identity.canonicalUrlKey) {
        existing = await prisma.job.findFirst({
          where: { canonicalUrlKey: identity.canonicalUrlKey },
          select: { id: true }
        });
      }

      if (existing) {
        isDuplicate = true;
        stats.duplicateDBCount++;
      }
    } catch (dbErr: any) {
      console.warn(`[JobSpy Ingest Warning] DB duplicate check failed for job "${title}": ${dbErr.message}`);
    }

    if (isDuplicate) {
      continue;
    }

    // Opportunity Classification
    const experienceLevel = getExperienceLevel(title);
    const jobType = getJobType(raw.job_type, title);

    if (jobType === JobType.internship) {
      stats.internshipsCount++;
    } else {
      stats.jobsCount++;
    }

    // Incremental Stats
    stats.sourceTotals[source] = (stats.sourceTotals[source] || 0) + 1;
    stats.jobTypeTotals[jobType] = (stats.jobTypeTotals[jobType] || 0) + 1;

    const countryMatch = loc.match(/[A-Z]{2}$/);
    const countryCode = countryMatch ? countryMatch[0] : "IN";
    stats.countryTotals[countryCode] = (stats.countryTotals[countryCode] || 0) + 1;

    // Content hash (identity keys are resolved above, before the dedupe lookup,
    // so the lookup and the write agree on canonicalUrlKey)

    const contentHash = buildContentHash({
      title,
      company,
      location: loc,
      applyUrl: directApplyUrl || originalJobUrl,
      sourceUrl: originalJobUrl,
      description: raw.description,
      postedAtDate,
      salary: null,
      employmentType: raw.job_type,
      isRemote: raw.is_remote,
    });

    // Production Ingestion (Only if not Dry-Run)
    if (write) {
      try {
        await prisma.job.create({
          data: {
            title,
            company,
            location: loc,
            locationType: raw.is_remote ? LocationType.remote : LocationType.onsite,
            isRemote: !!raw.is_remote,
            experience: null,
            experienceLevel,
            type: jobType,
            jobType: raw.job_type || "full-time",
            skills: [],
            postedAt: toRelativeDisplay(postedAtDate),
            postedAtDate,
            description: raw.description || "",
            applyUrl: canonicalApplyUrl || originalJobUrl,
            sourceUrl: originalJobUrl,
            source: mappedSource,
            sourceId,
            sourceCategory: JobSourceCategory.JOB_PORTAL,
            sourceProvider: "JOBSPY",
            department: classifyJobDepartment(title || raw.title || "", [], null),
            fetchedAt: now,
            isActive: true,
            fingerprint: identity.fingerprint,
            sourceJobKey: identity.sourceJobKey,
            canonicalUrlKey: identity.canonicalUrlKey,
            dedupeHash: contentHash
          }
        });
        stats.persistedCount++;
        stats.persistedSources.add(mappedSource);
      } catch (insertErr: any) {
        if (insertErr.code === "P2002") {
          stats.duplicateDBCount++;
          continue;
        }
        console.error(`[JobSpy Ingest Error] Ingestion failed for "${title}" at "${company}":`, insertErr.message);
      }
    }

    stats.newRecordsCount++;
  }

  stats.jobsProcessed = allJobsToProcess;

  // ── STARTUP RADAR ENRICHMENT (post-persistence) ──────────────────
  if (write && allJobsToProcess.length > 0) {
    try {
      const { syncStartupsFromJobBatch } = await import("../startup-radar/batch-enrichment");
      const enrichmentResult = await syncStartupsFromJobBatch(allJobsToProcess);
      if (enrichmentResult.startupsCreated > 0 || enrichmentResult.startupsUpdated > 0) {
        console.log(`[JobSpy Enrichment] Startup Radar: ${enrichmentResult.startupsCreated} created, ${enrichmentResult.startupsUpdated} updated, ${enrichmentResult.enrichmentQueued} geocoded`);
      }
    } catch (enrichErr: any) {
      console.warn(`[JobSpy Enrichment] Startup Radar enrichment failed (jobs are safe):`, enrichErr.message);
    }
  }

  // Centralized cache invalidation: ONE logical bump for the entire batch and
  // ONLY if jobs were actually persisted (skips dry-runs and failed ingests).
  if (write && stats.persistedCount > 0) {
    try {
      const { invalidateJobsCacheAfterMutation } = await import("../jobs-cache");
      await invalidateJobsCacheAfterMutation({ portals: true, portalSources: Array.from(stats.persistedSources) });
      console.log(`[JobSpy] Invalidated jobs cache after persisting ${stats.persistedCount} new jobs`);
    } catch (invErr: any) {
      console.warn(`[JobSpy] Cache invalidation failed:`, invErr?.message);
    }
  }

  return stats;
}

/**
 * Convenience: read one JobSpy JSON output file from disk.
 */
export function readJobSpyOutputFile(filePath: string): JobSpyOutput {
  const fileData = JSON.parse(fs.readFileSync(filePath, "utf-8"));
  return { metadata: fileData.metadata, jobs: fileData.jobs || [] };
}

/** Default temp output path for the Python worker's JSON payload. */
export function jobSpyTempOutputPath(): string {
  return path.join(process.cwd(), "scripts", "jobspy_bulk_output.json");
}
