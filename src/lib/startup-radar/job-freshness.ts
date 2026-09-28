import { Prisma } from "@prisma/client";

/**
 * Startup Radar — Job Freshness Policy (FRESH-01)
 *
 * PRODUCT REQUIREMENT:
 * Jobs older than 21 days based on the job's `createdAt` must no longer be
 * eligible for active/hiring signals or Startup Radar.
 */
export const STARTUP_RADAR_MAX_JOB_AGE_DAYS = 21;

/**
 * Returns a standardized Prisma WHERE clause for Startup Radar job queries,
 * activeJobCount computations, and hiring signals.
 *
 * Guarantees:
 *   1. isActive = true
 *   2. createdAt >= (now - 21 days)
 *   3. expiresAt is NULL or in the future
 */
export function getStartupRadarActiveJobWhereClause(
  additionalWhere: Prisma.JobWhereInput = {}
): Prisma.JobWhereInput {
  const now = new Date();
  const maxAgeCutoff = new Date(now.getTime() - STARTUP_RADAR_MAX_JOB_AGE_DAYS * 24 * 60 * 60 * 1000);

  const activeCondition: Prisma.JobWhereInput = {
    isActive: true,
    createdAt: { gte: maxAgeCutoff },
    OR: [
      { expiresAt: null },
      { expiresAt: { gt: now } },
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
