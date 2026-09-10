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
 * Returns a standardized Prisma WHERE clause to ensure expired/stale jobs are
 * NEVER returned. Dateless jobs (postedAtDate NULL) are included while their
 * fetchedAt is fresh.
 */
export function getActiveJobWhereClause(additionalWhere: any = {}): any {
  const now = new Date();
  const maxAgeCutoff = new Date(now.getTime() - MAX_JOB_AGE_DAYS * 24 * 60 * 60 * 1000);
  const futureCutoff = new Date(now.getTime() + 60 * 60 * 1000);

  // Flat structure: Postgres optimizes flat OR branches better than deeply
  // nested AND → OR → AND trees.  The three branches cover:
  //   1. Explicitly not expired (expiresAt in the future)
  //   2. No expiry + recent posting date (within MAX_JOB_AGE_DAYS)
  //   3. No expiry + dateless job + recently fetched (fetchedAt within cutoff)
  // All branches also require isActive=true and postedAtDate not in the future.
  // NULL SAFETY: the future-date guard must be written as an explicit
  // OR(postedAtDate IS NULL, postedAtDate <= cutoff). A negated predicate
  // (NOT { gt }) silently DROPS dateless rows — SQL three-valued logic makes
  // NOT (NULL > x) NULL, which never matches — hiding every dateless job
  // from freshness counts and Radar visibility.
  const activeCondition = {
    isActive: true,
    AND: [
      {
        OR: [
          { expiresAt: { gt: now } },
          { AND: [{ expiresAt: null }, { postedAtDate: { gte: maxAgeCutoff } }] },
          { AND: [{ expiresAt: null }, { postedAtDate: null }, { fetchedAt: { gte: maxAgeCutoff } }] },
        ],
      },
      { OR: [{ postedAtDate: null }, { postedAtDate: { lte: futureCutoff } }] },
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
 * Periodically identifies and deactivates expired / stale jobs in PostgreSQL.
 * Returns the count of newly expired jobs marked inactive.
 */
export async function markExpiredJobsInactive(): Promise<number> {
  const now = new Date();
  const maxAgeCutoff = new Date(now.getTime() - MAX_JOB_AGE_DAYS * 24 * 60 * 60 * 1000);

  try {
    const res = await prisma.job.updateMany({
      where: {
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
      },
      data: {
        isActive: false,
      },
    });

    if (res.count > 0) {
      console.log(`[Job Freshness Cleanup] Marked ${res.count} expired/stale jobs as inactive.`);
    }
    return res.count;
  } catch (err: any) {
    console.error("[Job Freshness Cleanup Error]:", err.message || err);
    return 0;
  }
}
