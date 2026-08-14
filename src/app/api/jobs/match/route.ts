import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuthUser, safeErrorResponse } from "@/lib/security";
import { dedupeDbJobs } from "@/lib/job-identity";

export const dynamic = "force-dynamic";

function mapJob(j: any) {
  if (!j) return null;
  return {
    _id: j.id,
    title: j.title,
    company: j.company,
    companyLogo: j.companyLogo,
    companyColor: j.companyColor,
    location: j.location,
    locationType: j.locationType === "remote" ? "remote" : (j.locationType === "onsite" ? "onsite" : "hybrid"),
    salary: j.salary,
    salaryMin: j.salaryMin,
    salaryMax: j.salaryMax,
    experience: j.experience,
    experienceLevel: j.experienceLevel,
    type: j.type === "full_time" ? "full-time" : (j.type === "part_time" ? "part-time" : j.type),
    skills: j.skills,
    matchScore: j.matchScore,
    postedAt: j.postedAt,
    postedAtDate: j.postedAtDate,
    description: j.description,
    requirements: j.requirements,
    responsibilities: j.responsibilities,
    benefits: j.benefits,
    applicants: j.applicants,
    featured: j.featured,
    category: j.category,
    source: j.source,
    applyUrl: j.applyUrl,
    dedupeHash: j.dedupeHash,
    isActive: j.isActive,
    createdAt: j.createdAt,
    updatedAt: j.updatedAt
  };
}

import { checkRateLimit } from "@/lib/rate-limit";

export async function POST(req: NextRequest) {
  try {
    const { user: mongoUser, errorResponse } = await requireAuthUser();
    if (errorResponse) return errorResponse;

    // Rate limit: max 20 match calls per 15 minutes per user
    const rateLimitError = checkRateLimit(req, { limit: 20, windowMs: 15 * 60 * 1000, identifier: mongoUser.id });
    if (rateLimitError) return rateLimitError;

    // Check if user has uploaded a resume (Section 1 requirement)
    const profile = await prisma.profile.findUnique({
      where: { userId: mongoUser.id },
      select: { resumeUrl: true, resumeText: true, skills: true }
    });

    const hasResume = Boolean(profile?.resumeUrl || profile?.resumeText);
    if (!hasResume) {
      return NextResponse.json(
        {
          success: false,
          code: "RESUME_REQUIRED",
          error: "Upload your resume to unlock personalized job matching."
        },
        { status: 400 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const rawSkills = Array.isArray(body.skills) ? body.skills : [];
    const sanitizedSkills: string[] = rawSkills
      .filter((s: unknown) => typeof s === "string" && s.trim().length > 0)
      .map((s: string) => s.trim().slice(0, 100))
      .slice(0, 50);

    const userSkills: string[] = sanitizedSkills.length > 0
      ? sanitizedSkills
      : (profile?.skills?.map((s: any) => s.name) || []);

    const { getActiveJobWhereClause } = await import("@/lib/job-freshness");
    const activeJobs = await prisma.job.findMany({
      where: getActiveJobWhereClause(),
      orderBy: { postedAtDate: { sort: "desc", nulls: "last" } }
    });

    // Server-side global dedup: one card per job regardless of source/URL.
    const { unique: dedupedActiveJobs } = dedupeDbJobs(activeJobs);

    const { calculateDetailedRelevance } = await import("@/lib/relevance");
    const matched = dedupedActiveJobs.map(j => {
      const result = calculateDetailedRelevance(
        {
          title: j.title,
          company: j.company,
          skills: j.skills,
          description: j.description,
          requirements: j.requirements
        },
        userSkills
      );
      return {
        job: j,
        matchScore: result.score,
        matchedSkills: result.matchedSkills
      };
    }).filter(m => m.matchScore > 0);

    matched.sort((a, b) => b.matchScore - a.matchScore);
    const matchedJobsList = matched.map(m => ({
      ...mapJob(m.job),
      matchScore: m.matchScore
    }));

    return NextResponse.json({
      success: true,
      data: matchedJobsList,
      matchedCount: matchedJobsList.length
    });

  } catch (error: unknown) {
    return safeErrorResponse(error, "Failed to match jobs");
  }
}
