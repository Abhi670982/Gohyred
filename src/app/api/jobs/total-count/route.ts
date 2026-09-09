import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { JobSourceCategory } from "@prisma/client";

// Cache this response for 5 minutes at the Next.js edge layer.
// Job counts don't need to be real-time — this prevents 2 heavy COUNT
// queries from running on every dashboard load and every jobs page open.
export const revalidate = 300; // 5 minutes — matches client-side JOBS_CACHE_TTL

/** Redis cache key for total-count */
const TOTAL_COUNT_CACHE_KEY = "jobs:total-count";
const TOTAL_COUNT_CACHE_TTL = 300; // 5 minutes in seconds

/**
 * GET /api/jobs/total-count
 * 
 * Returns the total count of active jobs from both:
 * - Company Career pages (source='careers' or sourceCategory='COMPANY_CAREER')
 * - Live Job Portals (all other active sources)
 * 
 * This is the single source of truth for job counts across Dashboard and Find Jobs pages.
 */
export async function GET() {
  try {
    // 1) Try Redis cache first
    const { getRedisClient } = await import("@/lib/redis");
    const redis = getRedisClient();

    if (redis) {
      try {
        const cached = await redis.get(TOTAL_COUNT_CACHE_KEY);
        if (cached) {
          return NextResponse.json(JSON.parse(cached));
        }
      } catch {}
    }

    // 2) Cache miss — run COUNT queries
    const { getActiveJobWhereClause } = await import("@/lib/job-freshness");
    const activeJobClause = getActiveJobWhereClause();

    // Count Company Careers jobs and Live Job Portal jobs in parallel
    const [careersCount, portalCount] = await Promise.all([
      prisma.job.count({
        where: {
          AND: [
            activeJobClause,
            {
              OR: [
                { source: "careers" },
                { sourceCategory: JobSourceCategory.COMPANY_CAREER }
              ]
            }
          ]
        }
      }),
      prisma.job.count({
        where: {
          AND: [
            activeJobClause,
            {
              sourceCategory: JobSourceCategory.JOB_PORTAL
            }
          ]
        }
      })
    ]);

    const totalCount = careersCount + portalCount;

    const response = {
      success: true,
      totalCount,
      careersCount,
      portalCount,
      breakdown: {
        companyCareers: careersCount,
        liveJobPortals: portalCount
      }
    };

    // 3) Store in Redis cache
    if (redis) {
      try {
        await redis.set(TOTAL_COUNT_CACHE_KEY, JSON.stringify(response), "EX", TOTAL_COUNT_CACHE_TTL);
      } catch {}
    }

    return NextResponse.json(response);
  } catch (error: unknown) {
    const errorMessage = error instanceof Error ? error.message : "Failed to fetch total job count";
    console.error("[Total Count API Error]:", errorMessage);
    
    return NextResponse.json(
      { 
        success: false, 
        error: errorMessage,
        totalCount: 0,
        careersCount: 0,
        portalCount: 0
      },
      { status: 500 }
    );
  }
}
