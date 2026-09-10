import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { Prisma } from "@prisma/client";
import { requireAuthUser, verifyOwnership, safeErrorResponse } from "@/lib/security";
import { getRedisClient } from "@/lib/queue";

export const dynamic = "force-dynamic";

type SavedJobWithUserAndJob = any;

const SAVED_JOB_SELECT = {
  id: true,
  title: true,
  company: true,
  companyLogo: true,
  companyColor: true,
  location: true,
  locationType: true,
  experience: true,
  experienceLevel: true,
  type: true,
  skills: true,
  postedAt: true,
  postedAtDate: true,
  category: true,
  source: true,
  applyUrl: true,
  sourceId: true,
  sourceUrl: true,
  city: true,
  country: true,
  isRemote: true,
  salaryMin: true,
  salaryMax: true,
  salaryCurrency: true,
  salaryPeriod: true,
  isActive: true,
  expiresAt: true
};

function mapSavedJob(sj: SavedJobWithUserAndJob | null) {
  if (!sj || !sj.job) return null;
  return {
    _id: sj.id,
    userId: sj.user ? {
      _id: sj.user.id,
      clerkId: sj.user.clerkId,
      fullName: sj.user.fullName,
      email: sj.user.email,
      profileImage: sj.user.profileImage,
      role: sj.user.role,
      status: sj.user.status,
      createdAt: sj.user.createdAt,
      updatedAt: sj.user.updatedAt
    } : sj.userId,
    jobId: {
      _id: sj.job.id,
      title: sj.job.title,
      company: sj.job.company,
      companyLogo: sj.job.companyLogo,
      companyColor: sj.job.companyColor,
      location: sj.job.location,
      locationType: sj.job.locationType,
      experience: sj.job.experience,
      experienceLevel: sj.job.experienceLevel,
      type: sj.job.type === "full_time" ? "full-time" : (sj.job.type === "part_time" ? "part-time" : sj.job.type),
      skills: sj.job.skills || [],
      postedAt: sj.job.postedAt,
      postedAtDate: sj.job.postedAtDate,
      category: sj.job.category,
      source: sj.job.source,
      applyUrl: sj.job.applyUrl,
      sourceId: sj.job.sourceId,
      sourceUrl: sj.job.sourceUrl,
      city: sj.job.city,
      country: sj.job.country,
      isRemote: sj.job.isRemote,
      salaryMin: sj.job.salaryMin,
      salaryMax: sj.job.salaryMax,
      salaryCurrency: sj.job.salaryCurrency,
      salaryPeriod: sj.job.salaryPeriod,
      isActive: sj.job.isActive,
      expiresAt: sj.job.expiresAt
    },
    savedAt: sj.savedAt,
    createdAt: sj.createdAt,
    updatedAt: sj.updatedAt
  };
}

// 1. POST - Save a Job for Authenticated User
export async function POST(req: NextRequest) {
  try {
    const { user, errorResponse } = await requireAuthUser();
    if (errorResponse) return errorResponse;

    const body = await req.json();
    const { jobId } = body;
    const userId = user.id;

    if (!jobId) {
      return NextResponse.json(
        { success: false, error: "jobId is required" },
        { status: 400 }
      );
    }

    // Free users are capped at 20 currently saved jobs. Pro users have no
    // restrictive limit. Backend-enforced so the UI cannot bypass it.
    const { checkSavedJobEntitlement } = await import("@/lib/entitlements");
    const savedGate = await checkSavedJobEntitlement(userId);
    if (!savedGate.allowed) {
      return NextResponse.json(
        {
          success: false,
          code: savedGate.code,
          message: savedGate.message,
          error: savedGate.message,
          used: savedGate.used,
          limit: savedGate.limit,
          upgradeRequired: true,
        },
        { status: 403 }
      );
    }

    try {
      const savedJob = await prisma.savedJob.create({
        data: {
          userId,
          jobId,
        },
        select: {
          id: true,
          userId: true,
          jobId: true,
          savedAt: true,
          createdAt: true,
          updatedAt: true,
          job: { select: SAVED_JOB_SELECT }
        }
      });

      // Optimistically update the dashboard cache without hitting the database
      const redis = getRedisClient();
      if (redis) {
        try {
          // Update Main Dashboard Cache
          const dashCacheKey = `dashboard:user:${userId}`;
          const cachedDash = await redis.get(dashCacheKey);
          if (cachedDash) {
            const parsed = JSON.parse(cachedDash);
            if (parsed.stats && typeof parsed.stats.savedCount === "number") {
              parsed.stats.savedCount += 1;
              await redis.set(dashCacheKey, JSON.stringify(parsed), "EX", 300);
            }
          }

          // Update Stats Cache
          const statsCacheKey = `dashboard:stats:user:${userId}`;
          const cachedStats = await redis.get(statsCacheKey);
          if (cachedStats) {
            const parsedStats = JSON.parse(cachedStats);
            if (parsedStats.stats && typeof parsedStats.stats.savedCount === "number") {
              parsedStats.stats.savedCount += 1;
              await redis.set(statsCacheKey, JSON.stringify(parsedStats), "EX", 300);
            }
          }
        } catch (err) {
          console.warn("[SavedJobs API] Failed to update cache:", err);
        }
      }

      return NextResponse.json(
        { success: true, data: mapSavedJob({ ...savedJob, user }) },
        { status: 201 }
      );
    } catch (dbErr: unknown) {
      if (dbErr instanceof Prisma.PrismaClientKnownRequestError) {
        if (dbErr.code === "P2002") {
          return NextResponse.json(
            { success: false, error: "Job is already saved" },
            { status: 409 }
          );
        }
        if (dbErr.code === "P2003") {
          return NextResponse.json(
            { success: false, error: "Job not found" },
            { status: 404 }
          );
        }
      }
      throw dbErr;
    }
  } catch (error: unknown) {
    return safeErrorResponse(error, "Failed to save job");
  }
}

// 2. GET - Read Saved Jobs belonging exclusively to authenticated user
export async function GET(req: NextRequest) {
  try {
    const { user, errorResponse } = await requireAuthUser();
    if (errorResponse) return errorResponse;

    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");

    if (id) {
      const savedJob = await prisma.savedJob.findUnique({
        where: { id },
        select: {
          id: true,
          userId: true,
          jobId: true,
          savedAt: true,
          createdAt: true,
          updatedAt: true,
          job: { select: SAVED_JOB_SELECT },
        },
      });

      if (!savedJob) {
        return NextResponse.json(
          { success: false, error: "Saved job record not found" },
          { status: 404 }
        );
      }
      const forbidden = verifyOwnership(savedJob.userId, user.id);
      if (forbidden) return forbidden;

      return NextResponse.json({ success: true, data: mapSavedJob({ ...savedJob, user }) });
    }

    // Only return saved jobs whose posting is STILL eligible (active & not
    // expired/stale) — an expired job must never surface in a user feed, even
    // if the user saved it before it closed.
    const { getActiveJobWhereClause } = await import("@/lib/job-freshness");
    const savedJobs = await prisma.savedJob.findMany({
      where: {
        userId: user.id,
        job: getActiveJobWhereClause(),
      },
      select: {
        id: true,
        userId: true,
        jobId: true,
        savedAt: true,
        createdAt: true,
        updatedAt: true,
        job: { select: SAVED_JOB_SELECT },
      },
      orderBy: { savedAt: "desc" },
    });

    return NextResponse.json({
      success: true,
      data: savedJobs.map((sj) => mapSavedJob({ ...sj, user })).filter(Boolean),
    });
  } catch (error: unknown) {
    return safeErrorResponse(error, "Failed to fetch saved jobs");
  }
}

// 3. DELETE - Unsave a Job with Ownership Verification
export async function DELETE(req: NextRequest) {
  try {
    const { user, errorResponse } = await requireAuthUser();
    if (errorResponse) return errorResponse;

    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");
    const jobId = searchParams.get("jobId");

    let savedJobToDelete = null;

    if (id) {
      savedJobToDelete = await prisma.savedJob.findUnique({ where: { id } });
    } else if (jobId) {
      savedJobToDelete = await prisma.savedJob.findUnique({
        where: { userId_jobId: { userId: user.id, jobId } }
      });
    }

    if (!savedJobToDelete) {
      return NextResponse.json(
        { success: false, error: "Saved job record not found" },
        { status: 404 }
      );
    }

    const forbidden = verifyOwnership(savedJobToDelete.userId, user.id);
    if (forbidden) return forbidden;

    const deletedSavedJob = await prisma.savedJob.delete({
      where: { id: savedJobToDelete.id }
    });

    // Optimistically update the dashboard cache without hitting the database
    const redis = getRedisClient();
    if (redis) {
      try {
        // Update Main Dashboard Cache
        const dashCacheKey = `dashboard:user:${user.id}`;
        const cachedDash = await redis.get(dashCacheKey);
        if (cachedDash) {
          const parsed = JSON.parse(cachedDash);
          if (parsed.stats && typeof parsed.stats.savedCount === "number" && parsed.stats.savedCount > 0) {
            parsed.stats.savedCount -= 1;
            await redis.set(dashCacheKey, JSON.stringify(parsed), "EX", 300);
          }
        }

        // Update Stats Cache
        const statsCacheKey = `dashboard:stats:user:${user.id}`;
        const cachedStats = await redis.get(statsCacheKey);
        if (cachedStats) {
          const parsedStats = JSON.parse(cachedStats);
          if (parsedStats.stats && typeof parsedStats.stats.savedCount === "number" && parsedStats.stats.savedCount > 0) {
            parsedStats.stats.savedCount -= 1;
            await redis.set(statsCacheKey, JSON.stringify(parsedStats), "EX", 300);
          }
        }
      } catch (err) {
        console.warn("[SavedJobs API] Failed to update cache:", err);
      }
    }

    return NextResponse.json({
      success: true,
      data: {
        _id: deletedSavedJob.id,
        userId: deletedSavedJob.userId,
        jobId: deletedSavedJob.jobId,
        savedAt: deletedSavedJob.savedAt
      },
      message: "Job unsaved successfully",
    });
  } catch (error: unknown) {
    return safeErrorResponse(error, "Failed to unsave job");
  }
}
