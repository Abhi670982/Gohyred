import { prisma } from "@/lib/prisma";
import { getOrSetCache } from "@/lib/server-cache";

/**
 * Shared global job-count source of truth (db/api efficiency audit, item 15).
 *
 * Multiple endpoints previously ran their own independent global COUNTs on
 * every request (dashboard route, dashboard stats route, total-count route).
 * This helper funnels them through ONE cached computation (30-minute TTL,
 * single-flight protected) so at most one COUNT pair per 30 min hits the DB.
 *
 * NOTE: user-facing UI labels are STATIC (see src/lib/ui-constants.ts) and do
 * not call this. This serves dashboard widgets that genuinely display counts.
 */

const GLOBAL_COUNTS_CACHE_KEY = "gohyred:counts:global-jobs";
const GLOBAL_COUNTS_TTL_SECONDS = 1800; // 30 minutes

export interface GlobalJobCounts {
  careersCount: number;
  portalCount: number;
}

/**
 * Returns { careersCount, portalCount } from the shared cache.
 * careersCount: source='careers' or sourceCategory='COMPANY_CAREER'
 * portalCount:  sourceCategory='JOB_PORTAL'
 */
export async function getGlobalJobCounts(): Promise<GlobalJobCounts> {
  return getOrSetCache<GlobalJobCounts>(GLOBAL_COUNTS_CACHE_KEY, GLOBAL_COUNTS_TTL_SECONDS, async () => {
    const [careersCount, portalCount] = await Promise.all([
      prisma.job.count({
        where: {
          isActive: true,
          OR: [
            { source: "careers" },
            { sourceCategory: "COMPANY_CAREER" },
          ],
        },
      }),
      prisma.job.count({
        where: { isActive: true, sourceCategory: "JOB_PORTAL" },
      }),
    ]);
    return { careersCount, portalCount };
  });
}
