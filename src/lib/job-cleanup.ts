import { Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import { MAX_JOB_AGE_DAYS } from "./job-freshness";

export const CLEANUP_BATCH_SIZE = 500;
export const CLEANUP_MAX_PER_RUN = 5000;
export const CLEANUP_LOCK_KEY = "admin:job-cleanup:lock";
export const CLEANUP_LOCK_TTL_SECONDS = 300;
export const CLEANUP_RULE_VERSION = "cleanup-v1";

export type CleanupReason = "inactive" | "expired" | "stale_dated" | "stale_dateless";

export interface CleanupPreview {
  eligible: number;
  protectedCount: number;
  skippedAmbiguous: number;
  byReason: { reason: CleanupReason; label: string; count: number }[];
  bySource: { source: string; count: number }[];
  executedAt: string;
}

export interface CleanupRunResult {
  deleted: number;
  protected: number;
  skipped: number;
  failed: number;
  remainingEligible: number;
  batches: number;
  capHit: boolean;
  ruleVersion: string;
  executedAt: string;
}

export const REASON_LABELS: Record<CleanupReason, string> = {
  inactive: "Deactivated (isActive=false)",
  expired: "Expired (expiresAt <= now)",
  stale_dated: "Older than 30-day freshness limit",
  stale_dateless: "Dateless, fetched older than 30 days",
};

/**
 * Canonical "this job is invalid / stale" condition — mirrors
 * src/lib/job-freshness.ts isJobActive() + the cleanup cron.
 */
function invalidStateCondition(): Prisma.Sql {
  return Prisma.sql`
    (
      j."isActive" = false
      OR (j."expiresAt" IS NOT NULL AND j."expiresAt" <= NOW())
      OR (j."expiresAt" IS NULL AND j."postedAtDate" IS NOT NULL
          AND j."postedAtDate" < (NOW() - (${MAX_JOB_AGE_DAYS} * interval '1 day')))
      OR (j."expiresAt" IS NULL AND j."postedAtDate" IS NULL
          AND j."fetchedAt" < (NOW() - (${MAX_JOB_AGE_DAYS} * interval '1 day')))
    )
  `;
}

/** Suspicious/ambiguous rows are retained, never cleaned. */
function notFutureDatedCondition(): Prisma.Sql {
  return Prisma.sql`
    (j."postedAtDate" IS NULL OR j."postedAtDate" <= (NOW() + interval '1 hour'))
  `;
}

function userHistoryCondition(): Prisma.Sql {
  return Prisma.sql`
    NOT EXISTS (SELECT 1 FROM "applications" a WHERE a."jobId" = j."id")
    AND NOT EXISTS (SELECT 1 FROM "saved_jobs" s WHERE s."jobId" = j."id")
    AND NOT EXISTS (SELECT 1 FROM "user_jobs" u WHERE u."jobId" = j."id")
    AND NOT EXISTS (SELECT 1 FROM "shared_job_links" l WHERE l."jobId" = j."id")
  `;
}

/** Full determinism: exactly what the cleanup engine will delete. */
function eligibleCondition(): Prisma.Sql {
  return Prisma.sql`
    ${invalidStateCondition()}
    AND ${notFutureDatedCondition()}
    AND ${userHistoryCondition()}
  `;
}

function reasonCase(): Prisma.Sql {
  return Prisma.sql`
    CASE
      WHEN j."isActive" = false THEN 'inactive'
      WHEN j."expiresAt" IS NOT NULL AND j."expiresAt" <= NOW() THEN 'expired'
      WHEN j."postedAtDate" IS NOT NULL THEN 'stale_dated'
      ELSE 'stale_dateless'
    END
  `;
}

/**
 * READ-ONLY preview. Never writes.
 */
export async function getCleanupPreview(): Promise<CleanupPreview> {
  const agg = await prisma.$queryRaw<{
    eligible: number;
    reason_inactive: number;
    reason_expired: number;
    reason_stale_dated: number;
    reason_stale_dateless: number;
    protected_count: number;
    skipped: number;
  }[]>`
    WITH cand AS (
      SELECT j."id", ${reasonCase()} AS reason
      FROM "jobs" j
      WHERE ${eligibleCondition()}
    ),
    invalid_unprotected AS (
      SELECT j."id"
      FROM "jobs" j
      WHERE ${invalidStateCondition()}
        AND ${notFutureDatedCondition()}
        AND (
          EXISTS (SELECT 1 FROM "applications" a WHERE a."jobId" = j."id")
          OR EXISTS (SELECT 1 FROM "saved_jobs" s WHERE s."jobId" = j."id")
          OR EXISTS (SELECT 1 FROM "user_jobs" u WHERE u."jobId" = j."id")
          OR EXISTS (SELECT 1 FROM "shared_job_links" l WHERE l."jobId" = j."id")
        )
    ),
    invalid_all AS (
      SELECT j."id"
      FROM "jobs" j
      WHERE ${invalidStateCondition()}
    ),
    invalid_future AS (
      SELECT j."id"
      FROM "jobs" j
      WHERE ${invalidStateCondition()}
        AND j."postedAtDate" > (NOW() + interval '1 hour')
        AND NOT EXISTS (SELECT 1 FROM "applications" a WHERE a."jobId" = j."id")
        AND NOT EXISTS (SELECT 1 FROM "saved_jobs" s WHERE s."jobId" = j."id")
        AND NOT EXISTS (SELECT 1 FROM "user_jobs" u WHERE u."jobId" = j."id")
        AND NOT EXISTS (SELECT 1 FROM "shared_job_links" l WHERE l."jobId" = j."id")
    )
    SELECT
      (SELECT count(*)::int FROM cand) AS eligible,
      (SELECT count(*)::int FROM cand WHERE reason = 'inactive') AS reason_inactive,
      (SELECT count(*)::int FROM cand WHERE reason = 'expired') AS reason_expired,
      (SELECT count(*)::int FROM cand WHERE reason = 'stale_dated') AS reason_stale_dated,
      (SELECT count(*)::int FROM cand WHERE reason = 'stale_dateless') AS reason_stale_dateless,
      (SELECT count(*)::int FROM invalid_unprotected) AS protected_count,
      (SELECT count(*)::int FROM invalid_future) AS skipped
  `;

  const r = agg[0];
  const byReason: CleanupPreview["byReason"] = ([
    { reason: "inactive", label: REASON_LABELS.inactive, count: r.reason_inactive },
    { reason: "expired", label: REASON_LABELS.expired, count: r.reason_expired },
    { reason: "stale_dated", label: REASON_LABELS.stale_dated, count: r.reason_stale_dated },
    { reason: "stale_dateless", label: REASON_LABELS.stale_dateless, count: r.reason_stale_dateless },
  ] as { reason: CleanupReason; label: string; count: number }[]).filter((x) => x.count > 0);

  const bySource = await prisma.$queryRaw<{ source: string; count: number }[]>`
    SELECT COALESCE(j."source", '(null)') AS source, count(*)::int AS count
    FROM "jobs" j
    WHERE ${eligibleCondition()}
    GROUP BY 1
    ORDER BY count DESC
  `;

  return {
    eligible: r.eligible,
    protectedCount: r.protected_count,
    skippedAmbiguous: r.skipped,
    byReason,
    bySource,
    executedAt: new Date().toISOString(),
  };
}

function sleep(ms: number) {
  return new Promise((r) => setTimeout(r, ms));
}

/**
 * Safe deletion engine:
 *  - server-side, bounded, sequential, batched (<= 500 per statement)
 *  - hard cap per run (<= 5,000)
 *  - one DELETE statement per batch (no N+1, no row loading into memory)
 *  - stops immediately on error; FK cascades never touch user history because
 *    the eligibility predicate excludes any referenced job up front
 *  - returns tallies; deletion only succeeds when the DB says it did
 */
export async function runCleanup(): Promise<CleanupRunResult> {
  let deleted = 0;
  let batches = 0;
  let capHit = false;

  while (deleted < CLEANUP_MAX_PER_RUN) {
    const res = await prisma.$executeRaw`
      DELETE FROM "jobs"
      WHERE "id" IN (
        SELECT j."id" FROM "jobs" j
        WHERE ${eligibleCondition()}
        LIMIT ${CLEANUP_BATCH_SIZE}
      )
    `;

    deleted += res;
    batches += 1;

    if (res < CLEANUP_BATCH_SIZE) {
      break;
    }
    if (deleted >= CLEANUP_MAX_PER_RUN) {
      capHit = true;
      break;
    }
    await sleep(200);
  }

  // Post-run tally from the same deterministic rule.
  const preview = await getCleanupPreview();

  return {
    deleted,
    protected: preview.protectedCount,
    skipped: preview.skippedAmbiguous,
    failed: 0,
    remainingEligible: capHit ? preview.eligible : 0,
    batches,
    capHit,
    ruleVersion: CLEANUP_RULE_VERSION,
    executedAt: new Date().toISOString(),
  };
}

/**
 * Invalidate ONLY the job-result/total caches, using the same version-bump
 * mechanism the crawler uses (jobs-cache.ts). No Redis flush.
 */
export async function invalidateJobsCacheAfterCleanup(): Promise<void> {
  const { invalidateJobsCacheAfterMutation } = await import("./jobs-cache");
  const { getRedisClient } = await import("./redis");

  // Cleanup deactivates jobs across both datasets → centrally bump both, once.
  await invalidateJobsCacheAfterMutation({ careers: true, portals: true });

  const redis = getRedisClient();
  if (redis) {
    try {
      await redis.del("jobs:total-count");
    } catch {
      // non-fatal — total-count has its own 5-min TTL
    }
  }
}

/**
 * Lightweight audit trail through the existing Activity table
 * (type admin_action). Stores counts only — never job payloads.
 */
export async function logCleanupActivity(
  admin: { fullName?: string | null; email: string },
  result: CleanupRunResult
): Promise<void> {
  await prisma.activity.create({
    data: {
      type: "admin_action",
      adminName: admin.fullName || admin.email,
      adminEmail: admin.email,
      action: "Job Database Cleanup",
      resource: "jobs",
      details: JSON.stringify({
        rule: result.ruleVersion,
        deleted: result.deleted,
        protected: result.protected,
        skipped: result.skipped,
        remainingEligible: result.remainingEligible,
        batches: result.batches,
        capHit: result.capHit,
        executedAt: result.executedAt,
      }),
    },
  });
}