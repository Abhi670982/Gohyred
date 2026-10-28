/**
 * JobSpy — Shared Ingestion Pipeline
 *
 * The SINGLE validation → dedup → identity → persistence path for JobSpy. Both
 * the CLI runner (scripts/crawler/run-jobspy-bulk.ts) and the unified crawler
 * orchestrator (src/lib/crawler-orchestrator/run.ts) call
 * `ingestJobSpyOutputs`, so there is exactly one implementation and no second
 * JobSpy crawler.
 *
 * All parsing, freshness and classification rules live in
 * `jobspy-normalize.ts` (pure, unit-tested). This module owns the two things
 * that genuinely need side effects: Prisma access and the cache-invalidation
 * bump.
 */

import fs from "fs";
import os from "os";
import path from "path";
import { prisma } from "../prisma";
import { JobSourceCategory, LocationType, ExperienceLevel, JobType } from "@prisma/client";
import { classifyJobDepartment } from "../departments";
import {
  emptyRejectionCounter,
  normalizeJobSpyJob,
  tallyRejection,
  toRelativeDisplay,
  totalRejections,
  type JobSpyRunMetadata,
  type NormalizedJobSpyJob,
  type RejectionCounter,
  type SiteReport,
} from "./jobspy-normalize";
import { JobSpyError } from "./jobspy-errors";
import { normalizeCompanyName } from "../startup-radar/company-normalizer";
import type { CrawlerRunFinalizer } from "./run-finalizer";

// ─── Classification helpers (unchanged product rules) ──────────────────────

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
  metadata?: JobSpyRunMetadata & {
    site_results?: Array<{
      site: string;
      status: "ok" | "empty" | "failed" | "unsupported";
      raw_count: number;
      accepted_count: number;
      error: string | null;
      error_code?: string;
      note?: string;
      /**
       * Card-level accounting emitted by the Playwright scraper, so a thin
       * result set can be told apart from a board that only had thin results
       * and the cost of a scrape stays visible in the run report.
       */
      page_state?: string;
      cards?: {
        raw?: number;
        unique?: number;
        examined?: number;
        valid?: number;
        duplicates?: number;
        rejected?: Record<string, number>;
      };
      requests?: {
        browser_launches?: number;
        contexts?: number;
        pages?: number;
        navigations?: number;
        retries?: number;
        challenge_waits?: number;
        load_more_fetches?: number;
      };
    }>;
  };
  jobs: any[];
}

export interface JobSpyIngestStats {
  totalFetched: number;
  /** Jobs that passed every validation rule (the true "accepted" figure). */
  validJobs: number;
  /**
   * Rejections counted in the Node pipeline.
   *
   * The Python worker applies the same title/company/site/date/freshness rules
   * before writing its payload, so most rejections are already accounted for in
   * `workerRejections`. Both are reported: reporting only the Node-side count
   * would claim "0 rejected" for a run that silently dropped rows.
   */
  rejections: RejectionCounter;
  /** Rejections counted inside the Python worker, keyed the same way. */
  workerRejections: RejectionCounter;
  rejectedCount: number;
  workerRejectedCount: number;
  expiredCount: number;
  invalidTitleCount: number;
  invalidCompanyCount: number;
  invalidDateCount: number;
  duplicateDBCount: number;
  /** Repeats inside this batch that were collapsed before touching the DB. */
  duplicateBatchCount: number;
  newRecordsCount: number;
  persistedCount: number;
  persistedSources: Set<string>;
  jobsCount: number;
  internshipsCount: number;
  sourceTotals: Record<string, number>;
  countryTotals: Record<string, number>;
  jobTypeTotals: Record<string, number>;
  siteReports: SiteReport[];
  sitesRequested: string[];
  portalErrors: string[];
  errors: string[];
  /** Normalized jobs that survived validation (previously: all raw jobs). */
  jobsProcessed: NormalizedJobSpyJob[];
}

export interface IngestOptions {
  write: boolean;
  /** Injectable clock so tests are deterministic. */
  now?: () => number;
  /**
   * Pre-resolved duplicate keys. The runner supplies the set it already looked
   * up so the ingest can skip its own read; omit it to let the ingest query.
   */
  preloadedDuplicateKeys?: Set<string>;
  /**
   * Run-level finalizer (orchestrator only). When supplied, Startup Radar
   * enrichment and cache invalidation are deferred to one end-of-run pass.
   */
  finalizer?: CrawlerRunFinalizer | null;
}

/**
 * Read the DB-side duplicate keys for a batch in a single query.
 *
 * The previous implementation issued one `prisma.job.findFirst` per candidate
 * row (an N+1 on the hot crawl path). One `findMany` with an OR of
 * (source, sourceId) / canonicalUrlKey pairs returns every existing match at
 * once. Both predicates are index-backed (jobs_sourceId_idx,
 * jobs_canonicalUrlKey_idx): applyUrl deliberately has no predicate because it
 * has no index, and the sequential scans it forced in production
 * (~2.3k blocks/call) are exactly what the canonical-URL level exists to
 * avoid.
 */
async function loadExistingDuplicateKeys(jobs: NormalizedJobSpyJob[]): Promise<Set<string>> {
  const keys = new Set<string>();
  if (jobs.length === 0) return keys;

  const clauses = jobs
    .map((job) => {
      const parts: Record<string, string>[] = [];
      // Level 1 — strongest: the board's own posting id.
      if (job.sourceId) {
        parts.push({ source: job.source, sourceId: job.sourceId });
      }
      // Level 2 — the canonical URL key this same record writes at insert
      // time, so the lookup and the write always agree.
      if (job.identity.canonicalUrlKey) {
        parts.push({ canonicalUrlKey: job.identity.canonicalUrlKey });
      }
      if (parts.length === 0) return null;
      return parts.length === 1 ? parts[0] : { OR: parts };
    })
    .filter(Boolean) as Record<string, unknown>[];

  if (clauses.length === 0) return keys;

  const existing = await prisma.job.findMany({
    where: { OR: clauses },
    select: { source: true, sourceId: true, canonicalUrlKey: true, dedupeHash: true },
  });

  for (const row of existing) {
    if (row.source && row.sourceId) keys.add(`${row.source}|${row.sourceId}`);
    if (row.canonicalUrlKey) keys.add(`curl:${row.canonicalUrlKey}`);
    if (row.dedupeHash) keys.add(`hash:${row.dedupeHash}`);
  }
  return keys;
}

/** Candidate key for a job, matching the keys `loadExistingDuplicateKeys` emits. */
export function duplicateKeysForJob(job: NormalizedJobSpyJob): string[] {
  const keys: string[] = [];
  if (job.sourceId) keys.push(`${job.source}|${job.sourceId}`);
  if (job.identity.canonicalUrlKey) keys.push(`curl:${job.identity.canonicalUrlKey}`);
  keys.push(`hash:${job.dedupeHash}`);
  return keys;
}

/**
 * Ingest one or more JobSpy payloads through validation → dedup → identity →
 * create. Returns aggregate stats.
 *
 * Failure domains stay separated: a board that failed is reported, a payload
 * that cannot be parsed throws PARSE_FAILED, a Prisma failure throws
 * DATABASE_FAILED. One unreachable board never discards another's rows.
 */
export async function ingestJobSpyOutputs(
  outputs: JobSpyOutput[],
  options: IngestOptions
): Promise<JobSpyIngestStats> {
  const { write } = options;
  const finalizer = options.finalizer ?? null;
  const nowFn = options.now ?? (() => Date.now());
  const referenceNow = nowFn();
  const fetchedAt = new Date(referenceNow);

  const stats: JobSpyIngestStats = {
    totalFetched: 0,
    validJobs: 0,
    rejections: emptyRejectionCounter(),
    workerRejections: emptyRejectionCounter(),
    rejectedCount: 0,
    workerRejectedCount: 0,
    expiredCount: 0,
    invalidTitleCount: 0,
    invalidCompanyCount: 0,
    invalidDateCount: 0,
    duplicateDBCount: 0,
    duplicateBatchCount: 0,
    newRecordsCount: 0,
    persistedCount: 0,
    persistedSources: new Set<string>(),
    jobsCount: 0,
    internshipsCount: 0,
    sourceTotals: {},
    countryTotals: {},
    jobTypeTotals: {},
    siteReports: [],
    sitesRequested: [],
    portalErrors: [],
    errors: [],
    jobsProcessed: [],
  };

  const allRawJobs: any[] = [];

  for (const fileData of outputs) {
    const metadata = fileData.metadata || {};
    const jobs = fileData.jobs || [];

    stats.totalFetched += metadata.total_raw_fetched ?? jobs.length;
    stats.sitesRequested.push(...(metadata.sites ?? []));

    // Fold in the worker's own rejection tallies so the run summary accounts
    // for every raw row, not just the ones that reached Node.
    stats.workerRejections.missing_title += metadata.invalid_title_count ?? 0;
    stats.workerRejections.missing_company += metadata.invalid_company_count ?? 0;
    stats.workerRejections.missing_site += metadata.invalid_site_count ?? 0;
    stats.workerRejections.missing_date += metadata.missing_date_count ?? 0;
    stats.workerRejections.invalid_date += metadata.invalid_date_count ?? 0;
    stats.workerRejections.expired += metadata.expired_count ?? 0;

    for (const err of metadata.portal_errors ?? []) {
      stats.portalErrors.push(String(err));
    }

    for (const siteResult of metadata.site_results ?? []) {
      const report: SiteReport = {
        site: siteResult.site,
        status: siteResult.status,
        rawCount: siteResult.raw_count ?? 0,
        acceptedCount: siteResult.accepted_count ?? 0,
      };
      if (siteResult.error) {
        report.error = siteResult.error;
        report.errorCode = (siteResult.error_code as SiteReport["errorCode"]) ?? "SITE_FAILED";
      } else if (siteResult.note) {
        report.error = siteResult.note;
      }
      if (siteResult.page_state) report.pageState = siteResult.page_state;
      if (siteResult.cards) {
        report.cards = {
          raw: siteResult.cards.raw ?? 0,
          unique: siteResult.cards.unique ?? 0,
          examined: siteResult.cards.examined ?? 0,
          valid: siteResult.cards.valid ?? 0,
          duplicates: siteResult.cards.duplicates ?? 0,
          rejected: siteResult.cards.rejected ?? {},
        };
      }
      if (siteResult.requests) {
        report.requests = {
          browserLaunches: siteResult.requests.browser_launches ?? 0,
          contexts: siteResult.requests.contexts ?? 0,
          pages: siteResult.requests.pages ?? 0,
          navigations: siteResult.requests.navigations ?? 0,
          retries: siteResult.requests.retries ?? 0,
          challengeWaits: siteResult.requests.challenge_waits ?? 0,
          loadMoreFetches: siteResult.requests.load_more_fetches ?? 0,
        };
      }
      stats.siteReports.push(report);
    }

    allRawJobs.push(...jobs);
  }

  // ── Validation pass (pure) ──────────────────────────────────────────────
  const validated: NormalizedJobSpyJob[] = [];
  for (const raw of allRawJobs) {
    const result = normalizeJobSpyJob(raw, referenceNow);
    if (result.ok) {
      validated.push(result.job);
    } else {
      tallyRejection(stats.rejections, result.reason);
    }
  }

  stats.validJobs = validated.length;
  stats.rejectedCount = totalRejections(stats.rejections);
  stats.workerRejectedCount = totalRejections(stats.workerRejections);
  stats.expiredCount = stats.rejections.expired + stats.workerRejections.expired;
  stats.invalidTitleCount = stats.rejections.missing_title + stats.workerRejections.missing_title;
  stats.invalidCompanyCount =
    stats.rejections.missing_company + stats.workerRejections.missing_company;
  stats.invalidDateCount =
    stats.rejections.missing_date +
    stats.rejections.invalid_date +
    stats.workerRejections.missing_date +
    stats.workerRejections.invalid_date;

  // ── In-batch dedup (no DB round-trip) ───────────────────────────────────
  // JobSpy can return the same posting twice within one payload (e.g. a
  // Glassdoor card repeating across pages). Collapse those here so the unique
  // indexes are not relied on as the only defence.
  const batchSeen = new Set<string>();
  const unique: NormalizedJobSpyJob[] = [];
  for (const job of validated) {
    const keys = duplicateKeysForJob(job);
    if (keys.some((key) => batchSeen.has(key))) {
      stats.duplicateBatchCount++;
      continue;
    }
    for (const key of keys) batchSeen.add(key);
    unique.push(job);
  }

  // ── DB dedup (one query for the whole batch) ───────────────────────────
  let existingKeys = options.preloadedDuplicateKeys ?? new Set<string>();
  if (!options.preloadedDuplicateKeys) {
    try {
      existingKeys = await loadExistingDuplicateKeys(unique);
    } catch (dbErr: any) {
      throw new JobSpyError(
        "DATABASE_FAILED",
        `Duplicate pre-check query failed: ${dbErr?.message ?? dbErr}`,
        { remedy: "Verify DATABASE_URL connectivity and that the Job model is migrated." }
      );
    }
  }

  const toPersist: Array<{ job: NormalizedJobSpyJob; experienceLevel: ExperienceLevel; jobType: JobType }> = [];

  for (const job of unique) {
    const isDuplicate = duplicateKeysForJob(job).some((key) => existingKeys.has(key));
    if (isDuplicate) {
      stats.duplicateDBCount++;
      continue;
    }

    const experienceLevel = getExperienceLevel(job.title);
    const jobType = getJobType(job.jobType, job.title);

    if (jobType === JobType.internship) stats.internshipsCount++;
    else stats.jobsCount++;

    stats.sourceTotals[job.source] = (stats.sourceTotals[job.source] || 0) + 1;
    stats.jobTypeTotals[jobType] = (stats.jobTypeTotals[jobType] || 0) + 1;

    const countryMatch = job.location.match(/[A-Z]{2}$/);
    const countryCode = countryMatch ? countryMatch[0] : "IN";
    stats.countryTotals[countryCode] = (stats.countryTotals[countryCode] || 0) + 1;

    toPersist.push({ job, experienceLevel, jobType });
  }

  stats.jobsProcessed = unique;

  // ── Persistence ────────────────────────────────────────────────────────
  const persistedRaws: Array<Record<string, unknown>> = [];
  // Persisted Job rows (wide projection) — the run-level finalizer enriches
  // ONLY these actually-changed records, never the whole raw batch.
  const persistedCreated: any[] = [];
  if (write) {
    for (const { job, experienceLevel, jobType } of toPersist) {
      try {
        const created = await prisma.job.create({
          data: {
            title: job.title,
            company: job.company,
            normalizedCompany: normalizeCompanyName(job.company),
            location: job.location,
            locationType: job.isRemote ? LocationType.remote : LocationType.onsite,
            isRemote: job.isRemote,
            experience: null,
            experienceLevel,
            type: jobType,
            jobType: job.jobType || "full-time",
            skills: [],
            postedAt: toRelativeDisplay(job.postedAtDate, referenceNow),
            postedAtDate: job.postedAtDate,
            description: job.description || "",
            applyUrl: job.applyUrl || job.sourceUrl,
            sourceUrl: job.sourceUrl,
            source: job.source,
            sourceId: job.sourceId,
            sourceCategory: JobSourceCategory.JOB_PORTAL,
            sourceProvider: "JOBSPY",
            department: classifyJobDepartment(job.title, [], null),
            fetchedAt,
            isActive: true,
            fingerprint: job.identity.fingerprint,
            sourceJobKey: job.identity.sourceJobKey,
            canonicalUrlKey: job.identity.canonicalUrlKey,
            dedupeHash: job.dedupeHash,
          },
        });
        stats.persistedCount++;
        stats.persistedSources.add(job.source);
        persistedRaws.push(job.raw);
        persistedCreated.push(created);
      } catch (insertErr: any) {
        if (insertErr?.code === "P2002") {
          // Lost a race with a concurrent writer on the unique indexes.
          stats.duplicateDBCount++;
          continue;
        }
        throw new JobSpyError(
          "DATABASE_FAILED",
          `Insert failed for "${job.title}" at "${job.company}": ${insertErr?.message ?? insertErr}`,
          { remedy: "Check the database error above; the job batch was aborted to avoid a partial, inconsistent write." }
        );
      }
    }

    // ── Startup Radar enrichment (only for jobs that were actually stored) ──
    // With a run-level finalizer, enrichment and cache invalidation are
    // deferred to ONE pass for the whole orchestrated run; standalone callers
    // keep their existing self-finalizing behavior.
    if (finalizer && stats.persistedCount > 0) {
      finalizer.markChangedJobs(persistedCreated);
      for (const s of stats.persistedSources) finalizer.markPortalMutated(s);
    } else if (persistedRaws.length > 0) {
      try {
        const { syncStartupsFromJobBatch } = await import("../startup-radar/batch-enrichment");
        const enrichmentResult = await syncStartupsFromJobBatch(persistedRaws);
        if (enrichmentResult.startupsCreated > 0 || enrichmentResult.startupsUpdated > 0) {
          console.log(
            `[JobSpy Enrichment] Startup Radar: ${enrichmentResult.startupsCreated} created, ` +
              `${enrichmentResult.startupsUpdated} updated, ${enrichmentResult.enrichmentQueued} geocoded`
          );
        }
      } catch (enrichErr: any) {
        console.warn("[JobSpy Enrichment] Startup Radar enrichment failed (jobs are safe):", enrichErr?.message);
      }
    }

    // ── Centralized cache invalidation ───────────────────────────────────
    // Standalone callers only: the run-level finalizer performs ONE bump for
    // the entire ingest, and only if jobs were actually persisted.
    if (!finalizer && stats.persistedCount > 0) {
      try {
        const { invalidateJobsCacheAfterMutation } = await import("../jobs-cache");
        await invalidateJobsCacheAfterMutation({
          portals: true,
          portalSources: Array.from(stats.persistedSources),
        });
        console.log(`[JobSpy] Invalidated jobs cache after persisting ${stats.persistedCount} new jobs`);
      } catch (invErr: any) {
        console.warn("[JobSpy] Cache invalidation failed:", invErr?.message);
      }
    }
  }

  stats.newRecordsCount = toPersist.length;
  return stats;
}

/**
 * Convenience: read one JobSpy JSON output file from disk.
 *
 * Throws PARSE_FAILED (not a bare SyntaxError) so the caller can attribute a
 * corrupt payload to the right stage of the pipeline.
 */
export function readJobSpyOutputFile(filePath: string): JobSpyOutput {
  let parsed: any;
  try {
    parsed = JSON.parse(fs.readFileSync(filePath, "utf-8"));
  } catch (err: any) {
    throw new JobSpyError("PARSE_FAILED", `Could not read JobSpy output at ${filePath}: ${err?.message ?? err}`, {
      remedy: "Inspect the file; the Python worker should always write a JSON object with a `jobs` array.",
    });
  }
  if (!parsed || typeof parsed !== "object" || !Array.isArray(parsed.jobs)) {
    throw new JobSpyError(
      "PARSE_FAILED",
      `JobSpy output at ${filePath} is not a valid payload (expected an object with a "jobs" array).`
    );
  }
  return { metadata: parsed.metadata, jobs: parsed.jobs };
}

/**
 * Temp output path for the Python worker's JSON payload.
 *
 * Uses the OS temp directory rather than a path inside the repository: the
 * runner writes and deletes this file on every configuration, and leaving it
 * under `scripts/` dirtied the working tree and broke the relative-path
 * resolution the worker expects. `os.tmpdir()` also tolerates repository paths
 * containing spaces.
 */
export function jobSpyTempOutputPath(): string {
  return path.join(os.tmpdir(), `gohyred-jobspy-${process.pid}-${Date.now()}.json`);
}
