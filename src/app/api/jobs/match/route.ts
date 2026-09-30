import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireAuthUser, safeErrorResponse } from "@/lib/security";
import { dedupeDbJobs } from "@/lib/job-identity";
import { JOB_LIST_SELECT } from "@/lib/pipeline";
import {
  buildUserProfile,
  matchAllJobs,
  MatchingInput,
  clearMatchCache,
  cacheMatchResult,
} from "@/lib/skill-matching";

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
    experience: j.experience,
    experienceLevel: j.experienceLevel,
    type: j.type === "full_time" ? "full-time" : (j.type === "part_time" ? "part-time" : j.type),
    skills: j.skills,
    salary: j.salary,
    salaryMin: j.salaryMin,
    salaryMax: j.salaryMax,
    matchScore: j.matchScore,
    postedAt: j.postedAt,
    postedAtDate: j.postedAtDate,
    applicants: j.applicants,
    featured: j.featured,
    category: j.category,
    source: j.source,
    sourceCategory: j.sourceCategory,
    description: j.description,
    requirements: j.requirements,
    applyUrl: j.applyUrl,
    dedupeHash: j.dedupeHash,
    isActive: j.isActive,
    createdAt: j.createdAt,
    updatedAt: j.updatedAt,
  };
}

import { checkRateLimit } from "@/lib/rate-limit";
import { checkMatchSkillsEntitlement } from "@/lib/entitlements";

export async function POST(req: NextRequest) {
  try {
    // ── Feature flag guard — blocks ALL expensive work when disabled ──────
    // Must execute BEFORE authentication or any database query.
    // Set MATCH_MY_SKILLS_ENABLED=false in production while feature is disabled.
    if (process.env.MATCH_MY_SKILLS_ENABLED === 'false') {
      return NextResponse.json(
        {
          success: false,
          disabled: true,
          message: 'Match My Skills is temporarily unavailable.',
        },
        { status: 503 },
      );
    }

    const { user: mongoUser, errorResponse } = await requireAuthUser();
    if (errorResponse) return errorResponse;

    // Rate limit: max 20 match calls per 15 minutes per user
    const rateLimitError = await checkRateLimit(req, { limit: 20, windowMs: 15 * 60 * 1000, identifier: mongoUser.id });
    if (rateLimitError) return rateLimitError;

    // Free-user daily Match My Skills limit (2/day for free, unlimited for Pro)
    const entitlement = await checkMatchSkillsEntitlement(mongoUser.id, mongoUser.clerkId || undefined);
    if (!entitlement.allowed) {
      return NextResponse.json(
        {
          success: false,
          code: entitlement.code || 'MATCH_LIMIT_REACHED',
          error: entitlement.message || 'Daily Match My Skills limit reached.',
          limit: entitlement.limit,
          used: entitlement.used,
        },
        { status: 403 }
      );
    }

    // Fetch full profile with skills, experience, projects, education
    const profile = await prisma.profile.findUnique({
      where: { userId: mongoUser.id },
      select: {
        resumeUrl: true,
        resumeText: true,
        skills: true,
        experience: true,
        resumeCategory: true,
        resumeSummary: true,
        suggestedRoles: true,
      },
    });

    const hasResume = Boolean(profile?.resumeUrl || profile?.resumeText);
    if (!hasResume) {
      return NextResponse.json(
        {
          success: false,
          code: "RESUME_REQUIRED",
          error: "Upload your resume to unlock personalized job matching.",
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

    // Fetch projects for richer user profile
    const projects = await prisma.project.findMany({
      where: { profileId: (profile as any)?.id },
      select: { name: true, tech: true },
    });

    const userSkills: string[] = sanitizedSkills.length > 0
      ? sanitizedSkills
      : (profile?.skills?.map((s: any) => s.name) || []);

    // Build comprehensive user profile
    const userProfile = buildUserProfile({
      skills: (profile?.skills || []).map((s: any) => ({ name: s.name, level: s.level })),
      experience: profile?.experience ?? undefined,
      projects: projects.map(p => ({ name: p.name, tech: p.tech })),
      suggestedRoles: (profile?.suggestedRoles as string[] | null) || [],
      resumeCategory: profile?.resumeCategory || "",
      resumeSummary: profile?.resumeSummary || "",
    });

    const { getActiveJobWhereClause } = await import("@/lib/job-freshness");
    const { MAX_SAFE_QUERY_LIMIT } = await import("@/lib/pipeline");
    const activeJobs = await prisma.job.findMany({
      where: getActiveJobWhereClause(),
      select: JOB_LIST_SELECT,
      orderBy: { postedAtDate: "desc" },
      take: MAX_SAFE_QUERY_LIMIT,
    });

    // Server-side global dedup: one card per job regardless of source/URL.
    const { unique: dedupedActiveJobs } = dedupeDbJobs(activeJobs);

    // Convert jobs to MatchingInput format
    const matchingInputs: MatchingInput[] = dedupedActiveJobs.map((j: any) => ({
      jobId: j.id,
      title: j.title,
      company: j.company,
      skills: j.skills || [],
      description: j.description || "",
      requirements: j.requirements || [],
      experience: j.experience || "",
      category: j.category || "",
    }));

    // Use the comprehensive matching engine
    const results = matchAllJobs(matchingInputs, userProfile, { minScore: 5 });

    // Cache individual results for later retrieval
    for (const result of results) {
      cacheMatchResult(mongoUser.id, userSkills, result);
    }

    // Build response — attach match scores to job objects
    const matchedJobsList = results.map(r => {
      const job = dedupedActiveJobs.find((j: any) => j.id === r.jobId);
      if (!job) return null;
      return {
        ...mapJob(job),
        matchScore: r.overallScore,
        _matchMeta: {
          skillScore: r.skillScore,
          semanticScore: r.semanticScore,
          roleScore: r.roleScore,
          experienceScore: r.experienceScore,
          preferredScore: r.preferredScore,
          matchedSkills: r.matchedSkills,
          relatedSkills: r.relatedSkills,
          missingRequiredSkills: r.missingRequiredSkills,
          missingPreferredSkills: r.missingPreferredSkills,
          reason: r.reason,
        },
      };
    }).filter(Boolean);

    return NextResponse.json({
      success: true,
      data: matchedJobsList,
      matchedCount: matchedJobsList.length,
      totalCount: dedupedActiveJobs.length,
    });

  } catch (error: unknown) {
    return safeErrorResponse(error, "Failed to match jobs");
  }
}

// DELETE clears the match cache for the current user
export async function DELETE(req: NextRequest) {
  try {
    const { user: mongoUser, errorResponse } = await requireAuthUser();
    if (errorResponse) return errorResponse;

    clearMatchCache(mongoUser.id);

    return NextResponse.json({ success: true, message: "Match cache cleared" });
  } catch (error: unknown) {
    return safeErrorResponse(error, "Failed to clear match cache");
  }
}
