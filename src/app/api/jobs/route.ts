import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getOrCreateMongoUser } from "@/lib/auth-sync";
import { validateJobsQuery } from "@/lib/api-validators";
import { calculateRelevanceScore } from "@/lib/relevance";
import { queryCareersJobs } from "@/lib/pipeline";
import { Prisma, Job, JobType, ExperienceLevel, JobSourceCategory } from "@prisma/client";

export const dynamic = "force-dynamic";

function mapJob(job: Job | null) {
  if (!job) return null;
  return {
    _id: job.id,
    title: job.title,
    company: job.company,
    companyLogo: job.companyLogo,
    companyColor: job.companyColor,
    location: job.location,
    locationType: job.locationType,
    salary: job.salary,
    salaryMin: job.salaryMin,
    salaryMax: job.salaryMax,
    experience: job.experience,
    experienceLevel: job.experienceLevel,
    type:
      job.type === "full_time"
        ? "full-time"
        : job.type === "part_time"
          ? "part-time"
          : job.type,
    skills: job.skills,
    matchScore: job.matchScore,
    matchedSkill: job.matchedSkill,
    postedAt: job.postedAt,
    postedAtDate: job.postedAtDate,
    description: job.description,
    requirements: job.requirements,
    responsibilities: job.responsibilities,
    benefits: job.benefits,
    applicants: job.applicants,
    featured: job.featured,
    category: job.category,
    source: job.source,
    applyUrl: job.applyUrl,
    sourceId: job.sourceId,
    sourceUrl: job.sourceUrl,
    city: job.city,
    country: job.country,
    isRemote: job.isRemote,
    jobType: job.jobType,
    salaryCurrency: job.salaryCurrency,
    salaryPeriod: job.salaryPeriod,
    descriptionHtml: job.descriptionHtml,
    expiresAt: job.expiresAt,
    fetchedAt: job.fetchedAt,
    dedupeHash: job.dedupeHash,
    isActive: job.isActive,
    createdAt: job.createdAt,
    updatedAt: job.updatedAt,
  };
}

import { verifyAdmin } from "@/lib/admin-auth";
import { safeErrorResponse } from "@/lib/security";

// 1. POST - Create a Job (Admin Only)
export async function POST(req: NextRequest) {
  try {
    const admin = await verifyAdmin();
    if (!admin) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 403 });
    }

    const body = await req.json();
    const { title, company, location, salary, description, source, applyUrl } = body;

    // Validate required fields
    if (!title || !company) {
      return NextResponse.json(
        { success: false, error: "title and company are required fields" },
        { status: 400 }
      );
    }

    // Create in PostgreSQL
    const job = await prisma.job.create({
      data: {
        title: String(title).slice(0, 200),
        company: String(company).slice(0, 200),
        location: location ? String(location).slice(0, 200) : null,
        salary: salary ? String(salary).slice(0, 100) : null,
        description: description ? String(description).slice(0, 10000) : null,
        source: source ? String(source).slice(0, 50) : null,
        applyUrl: applyUrl ? String(applyUrl).slice(0, 1000) : null,
        postedAt: "Just now",
        postedAtDate: new Date(),
        fetchedAt: new Date()
      }
    });

    // Map output to MongoDB-like payload
    const mappedJob = {
      _id: job.id,
      title: job.title,
      company: job.company,
      location: job.location,
      salary: job.salary,
      description: job.description,
      source: job.source,
      applyUrl: job.applyUrl,
      postedAt: job.postedAt,
      postedAtDate: job.postedAtDate,
      createdAt: job.createdAt,
      updatedAt: job.updatedAt
    };

    return NextResponse.json(
      { success: true, data: mappedJob },
      { status: 201 }
    );
  } catch (error: unknown) {
    return safeErrorResponse(error, "Failed to create job");
  }
}

// 2. GET - Read Jobs (Single, Specific, or Filtered Search)
export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");

    // Get specific job
    if (id) {
      const job = await prisma.job.findUnique({
        where: { id },
      });
      if (!job) {
        return NextResponse.json(
          { success: false, error: "Job not found" },
          { status: 404 }
        );
      }

      return NextResponse.json({ success: true, data: mapJob(job) });
    }

    // Get filtered jobs

    const validated = validateJobsQuery(searchParams);
    const q = validated.q || searchParams.get("q") || "";
    const source = searchParams.get("source") || "";
    const location = validated.location || searchParams.get("location") || "";
    const jobType = searchParams.get("jobType") || "";
    const experienceLevel = searchParams.get("experienceLevel") || "";
    const remote = searchParams.get("remote") || "";
    const salaryMin = searchParams.get("salaryMin") || "";
    const salaryMax = searchParams.get("salaryMax") || "";
    const skills = validated.skills || searchParams.get("skills") || "";
    const postedAfter = searchParams.get("postedAfter") || "";
    const category = searchParams.get("category") || "";

    const page = validated.page;
    const limit = validated.limit;
    const sortBy = validated.sortBy;

    // Retrieve user for entitlement check and personalization
    const { getOrCreateMongoUser } = await import("@/lib/auth-sync");
    const authUser = await getOrCreateMongoUser();
    let isProUser = false;
    let allowedSources: string[] | null = null;

    if (authUser) {
      // Intent hash excludes pagination/sorting
      const intentHashParams = new URLSearchParams();
      if (q) intentHashParams.set("q", q);
      if (source) intentHashParams.set("source", source);
      if (location) intentHashParams.set("location", location);
      if (jobType) intentHashParams.set("jobType", jobType);
      if (experienceLevel) intentHashParams.set("experienceLevel", experienceLevel);
      if (remote) intentHashParams.set("remote", remote);
      if (salaryMin) intentHashParams.set("salaryMin", salaryMin);
      if (salaryMax) intentHashParams.set("salaryMax", salaryMax);
      if (skills) intentHashParams.set("skills", skills);
      if (postedAfter) intentHashParams.set("postedAfter", postedAfter);
      if (category) intentHashParams.set("category", category);
      
      const isDefaultSearch = intentHashParams.size === 0 || (intentHashParams.size === 1 && intentHashParams.has("source"));
      
      const searchHash = require("crypto").createHash("sha256").update(intentHashParams.toString()).digest("hex");
      
      const { checkSearchEntitlement } = await import("@/lib/entitlements");
      const searchEntitlement = await checkSearchEntitlement(authUser.id, searchHash, isDefaultSearch);
      if (!searchEntitlement.allowed) {
        return NextResponse.json(
          { success: false, error: searchEntitlement.code, code: searchEntitlement.code },
          { status: 403 }
        );
      }

      const { getPermittedJobSources } = await import("@/lib/subscription");
      const check = await getPermittedJobSources(authUser.id);
      isProUser = check.isPro;
      allowedSources = check.allowedSources;
    } else {
      allowedSources = ["linkedin", "wellfound", "indeed", "internshala", "foundit", "naukri", "careers", "company_career"];
    }

    const andConditions: Prisma.JobWhereInput[] = [];

    // 1. Full-text search
    if (q) {
      andConditions.push({
        OR: [
          { title: { contains: q, mode: "insensitive" } },
          { company: { contains: q, mode: "insensitive" } },
          { description: { contains: q, mode: "insensitive" } },
        ],
      });
    }

    // 1. Strict Source Category Filter - MUST be enforced first to prevent cross-leakage
    // FALLBACK: If sourceCategory is explicitly requested but some jobs have NULL category,
    // we also check the source field to include those jobs
    const rawCategoryParam = (searchParams.get("sourceCategory") || searchParams.get("category") || "").toUpperCase().trim();
    if (rawCategoryParam === "COMPANY_CAREER" || rawCategoryParam === "CAREERS") {
      andConditions.push({
        OR: [
          { sourceCategory: JobSourceCategory.COMPANY_CAREER },
          { AND: [{ source: "careers" }, { sourceCategory: null }] }, // Include NULL category careers jobs
        ],
      });
    } else if (rawCategoryParam === "JOB_PORTAL" || rawCategoryParam === "PORTAL") {
      andConditions.push({
        OR: [
          { sourceCategory: JobSourceCategory.JOB_PORTAL },
          { 
            AND: [
              { source: { in: ["linkedin", "wellfound", "indeed", "internshala", "naukri", "foundit", "aggregator"] } },
              { sourceCategory: null }
            ]
          }, // Include NULL category portal jobs
        ],
      });
    }

    // 2. Multi-source filter with Backend Subscription Gating
    // When source filter is applied, also infer and enforce the appropriate sourceCategory
    // to prevent jobs from one category appearing in the other section.
    // FALLBACK: Include NULL sourceCategory jobs if they match the source
    if (!isProUser && allowedSources) {
      if (source) {
        const requestedSources = source.split(",").map((s) => s.trim().toLowerCase());
        const validSources = requestedSources.filter((s) => allowedSources!.includes(s));
        
        // Determine if this is a careers-only request or portal request
        const isCareersRequest = validSources.length === 1 && validSources[0] === "careers";
        const isPortalRequest = validSources.length > 0 && validSources.every(s => s !== "careers");
        
        if (isCareersRequest) {
          // Strict careers-only: enforce COMPANY_CAREER category OR NULL
          andConditions.push({
            AND: [
              { source: "careers" },
              {
                OR: [
                  { sourceCategory: JobSourceCategory.COMPANY_CAREER },
                  { sourceCategory: null }, // Include NULL category careers jobs
                ],
              },
            ],
          });
        } else if (isPortalRequest) {
          // Strict portal-only: enforce JOB_PORTAL category OR NULL
          andConditions.push({
            AND: [
              { source: { in: validSources } },
              {
                OR: [
                  { sourceCategory: JobSourceCategory.JOB_PORTAL },
                  { sourceCategory: null }, // Include NULL category portal jobs
                ],
              },
            ],
          });
        } else {
          // Mixed request or empty - apply source filter only (fallback)
          andConditions.push({
            source: { in: validSources.length > 0 ? validSources : allowedSources },
          });
        }
      } else {
        // No specific source requested - allow all permitted sources
        andConditions.push({
          source: { in: allowedSources },
        });
      }
    } else if (source) {
      // Pro user or no subscription gating
      const sources = source.split(",").map((s) => s.trim().toLowerCase());
      
      // Determine if this is a careers-only request or portal request
      const isCareersRequest = sources.length === 1 && sources[0] === "careers";
      const isPortalRequest = sources.length > 0 && sources.every(s => s !== "careers");
      
      if (isCareersRequest) {
        // Strict careers-only: enforce COMPANY_CAREER category OR NULL
        andConditions.push({
          AND: [
            { source: "careers" },
            {
              OR: [
                { sourceCategory: JobSourceCategory.COMPANY_CAREER },
                { sourceCategory: null }, // Include NULL category careers jobs
              ],
            },
          ],
        });
      } else if (isPortalRequest) {
        // Strict portal-only: enforce JOB_PORTAL category OR NULL
        andConditions.push({
          AND: [
            { source: { in: sources } },
            {
              OR: [
                { sourceCategory: JobSourceCategory.JOB_PORTAL },
                { sourceCategory: null }, // Include NULL category portal jobs
              ],
            },
          ],
        });
      } else {
        // Mixed request - apply source filter only
        andConditions.push({
          source: { in: sources },
        });
      }
    }

    // 3. Location filter
    if (location) {
      andConditions.push({
        OR: [
          { location: { contains: location, mode: "insensitive" } },
          { city: { contains: location, mode: "insensitive" } },
          { country: { contains: location, mode: "insensitive" } },
        ],
      });
    }

    // 4. Job type filter
    if (jobType) {
      const types = jobType.split(",").map((t) => t.trim().toLowerCase());
      const mappedTypes = types.map((t) => {
        if (t === "full-time") return "full_time";
        if (t === "part-time") return "part_time";
        return t;
      });
      andConditions.push({
        OR: [{ type: { in: mappedTypes as JobType[] } }, { jobType: { in: types } }],
      });
    }

    // 5. Experience level filter
    if (experienceLevel) {
      const levels = experienceLevel
        .split(",")
        .map((l) => l.trim().toLowerCase());
      andConditions.push({
        experienceLevel: { in: levels as ExperienceLevel[] },
      });
    }

    // 6. Remote toggle
    if (remote === "true") {
      andConditions.push({
        OR: [
          { isRemote: true },
          { locationType: "remote" },
          { location: { contains: "remote", mode: "insensitive" } },
        ],
      });
    }

    // 7. Salary range filter
    if (salaryMin || salaryMax) {
      if (salaryMin) {
        andConditions.push({
          OR: [
            { salaryMax: { gte: parseInt(salaryMin, 10) } },
            { salaryMin: { gte: parseInt(salaryMin, 10) } },
            { salaryMin: 0 },
          ],
        });
      }
      if (salaryMax) {
        andConditions.push({
          OR: [
            { salaryMin: { lte: parseInt(salaryMax, 10) } },
            { salaryMax: { lte: parseInt(salaryMax, 10) } },
            { salaryMin: 0 },
          ],
        });
      }
    }

    // 8. Skills filter
    if (skills) {
      const skillList = skills
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      if (skillList.length > 0) {
        const skillVariations = [];
        for (const skill of skillList) {
          skillVariations.push(skill);
          skillVariations.push(skill.toLowerCase());
          skillVariations.push(skill.toUpperCase());
          const capitalized = skill.charAt(0).toUpperCase() + skill.slice(1).toLowerCase();
          skillVariations.push(capitalized);
        }
        const uniqueVariations = Array.from(new Set(skillVariations));

        andConditions.push({
          OR: [
            ...skillList.map((skill) => ({
              matchedSkill: { equals: skill, mode: "insensitive" as const },
            })),
            { skills: { hasSome: uniqueVariations } },
          ],
        });
      }
    }

    // 9. Dynamic Date Posted Filter (User selection or standard active cutoff)
    const clockSkewTolerance = new Date(Date.now() + 5 * 60 * 1000);
    const datePosted = searchParams.get("datePosted") || "";
    let dateLimit: Date | null = null;
    if (datePosted) {
      const d = new Date();
      if (datePosted === "24h") d.setHours(d.getHours() - 24);
      else if (datePosted === "3d") d.setDate(d.getDate() - 3);
      else if (datePosted === "7d") d.setDate(d.getDate() - 7);
      else if (datePosted === "30d") d.setDate(d.getDate() - 30);
      dateLimit = d;
    } else if (postedAfter) {
      const parsed = new Date(postedAfter);
      if (!isNaN(parsed.getTime())) {
        dateLimit = parsed;
      }
    }

    if (dateLimit) {
      andConditions.push({
        postedAtDate: {
          gte: dateLimit,
          lte: clockSkewTolerance,
        },
      });
    }

    // 10. Category filter
    if (category) {
      andConditions.push({
        category: { contains: category, mode: "insensitive" },
      });
    }

    // 11. Filter out expired, closed, or stale jobs (>30 days old)
    const { getActiveJobWhereClause } = await import("@/lib/job-freshness");
    andConditions.push(getActiveJobWhereClause());

    const queryConditions: Prisma.JobWhereInput =
      andConditions.length > 0 ? { AND: andConditions } : {};

    // 13. Server-side Resume Relevance Skill Resolution
    let userResumeSkills: string[] = [];
    const authUserForMatching = await getOrCreateMongoUser();

    if (authUserForMatching) {
      const userProfile = await prisma.profile.findUnique({
        where: { userId: authUserForMatching.id },
        include: { skills: true },
      });
      if (userProfile && userProfile.skills.length > 0) {
        userResumeSkills = userProfile.skills.map((s) => s.name);
      }
    }

    if (userResumeSkills.length === 0 && skills) {
      userResumeSkills = skills.split(",").map((s) => s.trim()).filter(Boolean);
    }

    // Dedicated fast-path for Company Careers using shared queryCareersJobs service
    if ((source === "careers" || rawCategoryParam === "COMPANY_CAREER") && !q && !location && !jobType && !experienceLevel) {
      // Map sortBy param → sortMode for queryCareersJobs.
      // 'postedAt' (default/latest) → 'latest': pure chronological DESC, null dates last.
      // 'relevance'                  → 'relevance': tier DESC → score DESC → date DESC.
      const sortMode: 'latest' | 'relevance' =
        (sortBy as string) === 'relevance' ? 'relevance' : 'latest';

      const careersRes = await queryCareersJobs({
        userSkills: userResumeSkills,
        page,
        limit,
        sortMode,
      });

      const total = careersRes.totalFound;
      const totalPages = careersRes.totalPages;
      const pageJobs = careersRes.jobs;
      const jobs = pageJobs.map(mapJob);

      const getSourceCount = async (src: string) => {
        const baseConditions = andConditions.filter((c) => !c.source);
        baseConditions.push({ source: src });
        return prisma.job.count({
          where: baseConditions.length > 0 ? { AND: baseConditions } : {},
        });
      };

      const [wellfoundCount, careersCount, aggregatorCount] = await Promise.all([
        getSourceCount("wellfound"),
        getSourceCount("careers"),
        getSourceCount("aggregator"),
      ]);

      return NextResponse.json({
        success: true,
        data: jobs,
        total,
        page,
        totalPages,
        sourceCounts: {
          wellfound: wellfoundCount,
          careers: careersCount,
          aggregator: aggregatorCount,
        },
        meta: {
          careersFreshnessWindowHours: 168,
          oldestJobAt: careersRes.oldestJobAt,
          newestJobAt: careersRes.newestJobAt,
          skillsUsed: userResumeSkills.map((s) => s.toLowerCase().trim()).filter(Boolean),
        },
      });
    }

    // Retrieve all active matching candidates for server-side relevance ranking
    const allCandidateJobs = await prisma.job.findMany({
      where: queryConditions,
      orderBy: [{ postedAtDate: "desc" }, { id: "desc" }],
    });

    // Score all candidates against user resume skills
    const scoredJobs = allCandidateJobs.map((job) => {
      const score = userResumeSkills.length > 0
        ? calculateRelevanceScore(
            {
              title: job.title,
              skills: job.skills,
              description: job.description,
              requirements: job.requirements,
            },
            userResumeSkills
          )
        : 0;

      return {
        ...job,
        matchScore: score,
      };
    });

    // For personalized feed when user resume skills exist:
    // Sort by relevance score, but DON'T filter out zero-score jobs
    // Sorting uses Quality Tier Bucket Order (HIGH -> MODERATE -> LOW) then postedAtDate DESC within tier.
    let finalDataset = scoredJobs;

    if (userResumeSkills.length > 0 && (sortBy as string) === 'relevance') {
      // Sort dataset BEFORE pagination (showing ALL jobs, ranked by score)
      // Jobs with higher scores appear first, but zero-score jobs still appear at the end
      finalDataset = scoredJobs;

      // 2. Sort dataset BEFORE pagination:
      // Primary: Quality Tier (HIGH >= 70, MODERATE 35-69, LOW < 35)
      // Secondary: postedAtDate DESC (newest -> oldest within tier)
      finalDataset.sort((a, b) => {
        const aTier = a.matchScore >= 70 ? 3 : a.matchScore >= 35 ? 2 : 1;
        const bTier = b.matchScore >= 70 ? 3 : b.matchScore >= 35 ? 2 : 1;

        if (bTier !== aTier) {
          return bTier - aTier; // Quality Tier precedence
        }

        const aDate = a.postedAtDate ? new Date(a.postedAtDate).getTime() : 0;
        const bDate = b.postedAtDate ? new Date(b.postedAtDate).getTime() : 0;
        if (bDate !== aDate) {
          return bDate - aDate;
        }
        if (b.matchScore !== a.matchScore) {
          return b.matchScore - a.matchScore;
        }
        return b.id.localeCompare(a.id);
      });
    }

    const total = finalDataset.length;
    const totalPages = Math.ceil(total / limit);
    const offset = (page - 1) * limit;
    const pageJobs = finalDataset.slice(offset, offset + limit);

    const jobs = pageJobs.map(mapJob);

    // Dynamic counts per source
    const getSourceCount = async (src: string) => {
      const baseConditions = andConditions.filter((c) => !c.source);
      baseConditions.push({ source: src });
      return prisma.job.count({
        where: baseConditions.length > 0 ? { AND: baseConditions } : {},
      });
    };

    const [wellfoundCount, careersCount, aggregatorCount] = await Promise.all([
      getSourceCount("wellfound"),
      getSourceCount("careers"),
      getSourceCount("aggregator"),
    ]);

    const sourceCounts = {
      wellfound: wellfoundCount,
      careers: careersCount,
      aggregator: aggregatorCount,
    };

    return NextResponse.json({
      success: true,
      data: jobs,
      total,
      page,
      totalPages,
      sourceCounts,
      meta: {
        careersFreshnessWindowHours: 240, // Hard 10-day window
        oldestJobAt: jobs[jobs.length - 1]?.postedAtDate ?? null,
        newestJobAt: jobs[0]?.postedAtDate ?? null,
        skillsUsed: skills ? skills.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean) : [],
      },
    });
  } catch (error: unknown) {
    const errorMessage = error instanceof Error ? error.message : "Something went wrong";
    return NextResponse.json(
      { success: false, error: errorMessage },
      { status: 500 }
    );
  }
}

// 3. PUT - Update a Job (Admin Only)
export async function PUT(req: NextRequest) {
  try {
    const admin = await verifyAdmin();
    if (!admin) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 403 });
    }

    const body = await req.json();
    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id") || body.id;

    if (!id || typeof id !== "string") {
      return NextResponse.json(
        { success: false, error: "Job id is required to update a job" },
        { status: 400 }
      );
    }

    const { title, company, location, salary, description, source, applyUrl, type } = body;
    const dataToUpdate: Prisma.JobUpdateInput = {};

    if (title !== undefined) dataToUpdate.title = String(title).slice(0, 200);
    if (company !== undefined) dataToUpdate.company = String(company).slice(0, 200);
    if (location !== undefined) dataToUpdate.location = location ? String(location).slice(0, 200) : null;
    if (salary !== undefined) dataToUpdate.salary = salary ? String(salary).slice(0, 100) : null;
    if (description !== undefined) dataToUpdate.description = description ? String(description).slice(0, 10000) : null;
    if (source !== undefined) dataToUpdate.source = source ? String(source).slice(0, 50) : null;
    if (applyUrl !== undefined) dataToUpdate.applyUrl = applyUrl ? String(applyUrl).slice(0, 1000) : null;

    if (type === "full-time") dataToUpdate.type = "full_time";
    else if (type === "part-time") dataToUpdate.type = "part_time";
    else if (type) dataToUpdate.type = type;

    // Update in Postgres
    const updatedJob = await prisma.job.update({
      where: { id },
      data: dataToUpdate
    });

    // Map output to MongoDB-like payload
    const mappedJob = {
      _id: updatedJob.id,
      title: updatedJob.title,
      company: updatedJob.company,
      location: updatedJob.location,
      salary: updatedJob.salary,
      description: updatedJob.description,
      source: updatedJob.source,
      applyUrl: updatedJob.applyUrl,
      postedAt: updatedJob.postedAt,
      postedAtDate: updatedJob.postedAtDate,
      createdAt: updatedJob.createdAt,
      updatedAt: updatedJob.updatedAt
    };

    return NextResponse.json({ success: true, data: mappedJob });
  } catch (error: unknown) {
    return safeErrorResponse(error, "Failed to update job");
  }
}

// 4. DELETE - Delete a Job (Admin Only)
export async function DELETE(req: NextRequest) {
  try {
    const admin = await verifyAdmin();
    if (!admin) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 403 });
    }

    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");

    if (!id || typeof id !== "string") {
      return NextResponse.json(
        { success: false, error: "Job id is required to delete a job" },
        { status: 400 }
      );
    }

    // Delete in PostgreSQL
    const deletedJob = await prisma.job.delete({
      where: { id }
    });

    const mappedJob = {
      _id: deletedJob.id,
      title: deletedJob.title,
      company: deletedJob.company,
      location: deletedJob.location,
      salary: deletedJob.salary,
      description: deletedJob.description,
      source: deletedJob.source,
      applyUrl: deletedJob.applyUrl,
      postedAt: deletedJob.postedAt,
      postedAtDate: deletedJob.postedAtDate,
      createdAt: deletedJob.createdAt,
      updatedAt: deletedJob.updatedAt
    };

    return NextResponse.json({
      success: true,
      data: mappedJob,
      message: "Job deleted successfully",
    });
  } catch (error: unknown) {
    return safeErrorResponse(error, "Failed to delete job");
  }
}
