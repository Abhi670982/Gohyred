import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { Prisma } from "@prisma/client";
import { requireAuthUser, verifyOwnership, safeErrorResponse } from "@/lib/security";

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
  salary: true,
  salaryMin: true,
  salaryMax: true,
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
      salary: sj.job.salary,
      salaryMin: sj.job.salaryMin,
      salaryMax: sj.job.salaryMax,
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

    const jobExists = await prisma.job.findUnique({ where: { id: jobId } });
    if (!jobExists) {
      return NextResponse.json(
        { success: false, error: "Job not found" },
        { status: 404 }
      );
    }

    const existingSavedJob = await prisma.savedJob.findUnique({
      where: { userId_jobId: { userId, jobId } }
    });

    if (existingSavedJob) {
      return NextResponse.json(
        { success: false, error: "Job is already saved" },
        { status: 409 }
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

    const savedJob = await prisma.savedJob.create({
      data: {
        userId,
        jobId,
      },
      include: {
        user: true,
        job: { select: SAVED_JOB_SELECT }
      }
    });

    return NextResponse.json(
      { success: true, data: mapSavedJob(savedJob) },
      { status: 201 }
    );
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
        include: { user: true, job: { select: SAVED_JOB_SELECT } }
      });

      if (!savedJob) {
        return NextResponse.json(
          { success: false, error: "Saved job record not found" },
          { status: 404 }
        );
      }
      const forbidden = verifyOwnership(savedJob.userId, user.id);
      if (forbidden) return forbidden;

      return NextResponse.json({ success: true, data: mapSavedJob(savedJob) });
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
      include: { user: true, job: { select: SAVED_JOB_SELECT } },
      orderBy: { savedAt: "desc" }
    });

    return NextResponse.json({ success: true, data: savedJobs.map(mapSavedJob).filter(Boolean) });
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
