import { prisma } from "./prisma";

export const MAX_JOB_AGE_DAYS = 30;

export interface JobFreshnessInput {
  isActive?: boolean;
  postedAtDate?: Date | string | null;
  expiresAt?: Date | string | null;
  fetchedAt?: Date | string | null;
  applyUrl?: string | null;
  title?: string | null;
  company?: string | null;
}

/**
 * Single reusable server-side active job validator.
 *
 * A job is active when:
 *   - isActive is not false
 *   - not explicitly expired (expiresAt in the past)
 *   - posting date is not in the future (>1h skew tolerance)
 *   - not stale: older than MAX_JOB_AGE_DAYS with no explicit expiry, OR a
 *     dateless job (postedAtDate IS NULL) that was fetched more than
 *     MAX_JOB_AGE_DAYS ago.
 *
 * postedAtDate NULL is VALID — it means the source provided no posting date;
 * it is never treated as expired, and crawl time (fetchedAt) is only used to
 * bound how long a dateless job stays visible.
 */
export function isJobActive(job: JobFreshnessInput | null | undefined): boolean {
  if (!job) return false;
  if (job.isActive === false) return false;

  const now = new Date();

  // 1. Check Explicit Expiration Date
  if (job.expiresAt) {
    const expDate = new Date(job.expiresAt);
    if (!isNaN(expDate.getTime()) && expDate <= now) {
      return false; // Job explicitly expired
    }
  }

  // 2. Check Posting Date Freshness & Future Date Suspicion
  if (job.postedAtDate) {
    const postDate = new Date(job.postedAtDate);
    if (!isNaN(postDate.getTime())) {
      // Reject suspicious future-dated jobs (> 1 hour in future)
      if (postDate.getTime() > now.getTime() + 60 * 60 * 1000) {
        return false;
      }

      // If expiresAt is null, check MAX_JOB_AGE_DAYS (30 days)
      if (!job.expiresAt) {
        const maxAgeCutoff = new Date(now.getTime() - MAX_JOB_AGE_DAYS * 24 * 60 * 60 * 1000);
        if (postDate < maxAgeCutoff) {
          return false; // Stale job older than 30 days
        }
      }
    }
  } else if (!job.expiresAt) {
    // Dateless job (no posting date, no explicit expiry): bound by crawl freshness
    const maxAgeCutoff = new Date(now.getTime() - MAX_JOB_AGE_DAYS * 24 * 60 * 60 * 1000);
    if (job.fetchedAt) {
      const fetched = new Date(job.fetchedAt);
      if (!isNaN(fetched.getTime()) && fetched < maxAgeCutoff) {
        return false;
      }
    }
  }

  return true;
}

/**
 * Returns a standardized Prisma WHERE clause that mirrors isJobActive()
 * EXACTLY and ensures expired/stale jobs are NEVER returned:
 *   - isActive = true and not explicitly expired
 *   - future-dated postings (>1h skew) are rejected
 *   - without an explicit expiry: dated jobs must be <= MAX_JOB_AGE_DAYS old
 *   - dateless jobs are allowed while their fetchedAt is fresh
 */
export function getActiveJobWhereClause(additionalWhere: any = {}): any {
  const now = new Date();
  const maxAgeCutoff = new Date(now.getTime() - MAX_JOB_AGE_DAYS * 24 * 60 * 60 * 1000);
  const futureCutoff = new Date(now.getTime() + 60 * 60 * 1000);

  const activeCondition = {
    isActive: true,
    AND: [
      // Explicit expiry in the past always wins.
      { OR: [{ expiresAt: null }, { expiresAt: { gt: now } }] },
      // Never serve suspicious future-dated postings (same 1h tolerance).
      {
        OR: [
          { postedAtDate: null },
          { postedAtDate: { lte: futureCutoff } },
        ],
      },
      // Freshness: an explicit (future) expiry bypasses the age bound, exactly
      // like isJobActive(); otherwise dated jobs are age-bounded and dateless
      // jobs are bounded by crawl time.
      {
        OR: [
          { expiresAt: { not: null } },
          { postedAtDate: { gte: maxAgeCutoff } },
          { postedAtDate: null, fetchedAt: { gte: maxAgeCutoff } },
          // NOTE: no "dateless AND never fetched" leaf here. fetchedAt is
          // NOT NULL @default(now()), so that state cannot exist, and under
          // Prisma 7 comparing a non-nullable field to literal null is a
          // client-side PrismaClientValidationError
          // ("Argument `fetchedAt` is missing") that killed every query using
          // this clause. Dateless jobs are fully covered by the fetchedAt
          // branch above (fetchedAt is always set).
        ],
      },
    ],
  };

  if (Object.keys(additionalWhere).length === 0) {
    return activeCondition;
  }

  return {
    AND: [
      activeCondition,
      additionalWhere,
    ],
  };
}

/**
 * Max ids de-activated per UPDATE statement by markExpiredJobsInactive().
 *
 * A single unbounded UPDATE over the whole expired population held row locks
 * (and WAL) for the whole statement — measured at ~3.3s / ~88k rows. Bounding
 * each statement keeps every lock hold short and lets the sweep interleave with
 * live reads instead of one long blocking write.
 */
export const EXPIRY_SWEEP_BATCH_SIZE = 2000;

/**
 * Expired/stale predicate. Shared by the batched id-selection and the UPDATE.
 *
 * Requires isActive = true, so already-deactivated rows are never selected and
 * repeat sweeps are no-ops.
 *
 * Exported for unit testing of the three expiry branches.
 */
export function expiredJobWhere(now: Date, maxAgeCutoff: Date): any {
  return {
    isActive: true,
    OR: [
      { expiresAt: { lte: now } },
      {
        AND: [
          { expiresAt: null },
          { postedAtDate: { lt: maxAgeCutoff } },
        ],
      },
      {
        AND: [
          { expiresAt: null },
          { postedAtDate: null },
          { fetchedAt: { lt: maxAgeCutoff } },
        ],
      },
    ],
  };
}

/**
 * Periodically identifies and deactivates expired / stale jobs in PostgreSQL.
 *
 * Runs as a bounded loop: each pass claims at most EXPIRY_SWEEP_BATCH_SIZE ids
 * that still satisfy the expiry predicate and flips them in one UPDATE. Already
 * inactive rows are never selected (the predicate requires isActive = true), so
 * repeat runs are no-ops. Returns the total count de-activated.
 *
 * `refreshCounts: false` skips the Startup Radar activeJobCount recompute so a
 * run-level finalizer can do it exactly once for the whole crawl.
 */
export async function markExpiredJobsInactive(
  options: { refreshCounts?: boolean } = {}
): Promise<number> {
  const shouldRefreshCounts = options.refreshCounts !== false;
  let totalDeactivated = 0;
  const affectedCompanies = new Set<string>();

  try {
    // Safety valve: bounded passes even if a predicate change ever made rows
    // re-qualify mid-sweep.
    const MAX_PASSES = 1000;

    for (let pass = 0; pass < MAX_PASSES; pass++) {
      // Recompute the cutoff per pass so a long sweep cannot use a stale clock.
      const now = new Date();
      const maxAgeCutoff = new Date(now.getTime() - MAX_JOB_AGE_DAYS * 24 * 60 * 60 * 1000);
      const where = expiredJobWhere(now, maxAgeCutoff);

      // Claim a bounded id set first: this is what bounds the UPDATE.
      const rows = await prisma.job.findMany({
        where,
        select: { id: true, company: true, normalizedCompany: true },
        orderBy: { id: "asc" },
        take: EXPIRY_SWEEP_BATCH_SIZE,
      });

      if (rows.length === 0) break;

      const idList = rows.map((r) => r.id);
      // Re-assert the predicate inside the UPDATE so a row that became
      // non-expired between SELECT and UPDATE is left untouched.
      const res = await prisma.job.updateMany({
        where: { AND: [{ id: { in: idList } }, where] },
        data: { isActive: false },
      });

      totalDeactivated += res.count;

      for (const r of rows) {
        if (r.company) affectedCompanies.add(r.company);
        if (r.normalizedCompany) affectedCompanies.add(r.normalizedCompany);
      }

      // Every claimed id was flipped, so the next pass cannot re-select them.
      if (rows.length < EXPIRY_SWEEP_BATCH_SIZE) break;
    }

    if (totalDeactivated > 0) {
      console.log(`[Job Freshness Cleanup] Marked ${totalDeactivated} expired/stale jobs as inactive across ${affectedCompanies.size} companies.`);
      if (shouldRefreshCounts) {
        try {
          const { refreshAllActiveJobCounts } = await import("@/lib/startup-radar/startup-ingestion");
          await refreshAllActiveJobCounts(affectedCompanies.size > 0 ? Array.from(affectedCompanies) : undefined);
        } catch (syncErr: any) {
          console.warn("[Job Freshness Cleanup] Startup Radar active job count sync warning:", syncErr?.message || syncErr);
        }
      }
    }
    return totalDeactivated;
  } catch (err: any) {
    console.error("[Job Freshness Cleanup Error]:", err.message || err);
    // The loop is bounded, so a late failure can leave earlier batches already
    // flipped. Report what was actually deactivated rather than a false 0.
    return totalDeactivated;
  }
}
