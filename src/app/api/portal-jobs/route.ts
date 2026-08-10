import { NextRequest, NextResponse } from "next/server";
import { getOrCreateMongoUser } from "@/lib/auth-sync";
import { prisma } from "@/lib/prisma";
import { Prisma, JobType, ExperienceLevel } from "@prisma/client";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);

  const portal = searchParams.get("portal") || "all";
  const keyword = searchParams.get("keyword") || searchParams.get("query") || "";
  const location = searchParams.get("location") || "";
  const jobTypeParam = searchParams.get("jobType") || searchParams.get("employmentType") || "";
  const expParam = searchParams.get("experienceLevel") || searchParams.get("experience") || "";
  const remoteParam = searchParams.get("remote") || "";
  const salaryMinParam = searchParams.get("salaryMin") || "";
  const skillsParam = searchParams.get("skills") || "";

  const page = Math.max(1, parseInt(searchParams.get("page") || "1", 10));
  const limit = Math.max(1, Math.min(100, parseInt(searchParams.get("limit") || "20", 10)));

  try {
    const user = await getOrCreateMongoUser();
    if (!user) {
      return NextResponse.json({ success: false, error: "Unauthorized" }, { status: 401 });
    }

    const userId = user.id;
    const { hasProAccess } = await import("@/lib/subscription");
    const { checkAndIncrementSearchLimit, validateJobRangeAccess } = await import("@/lib/entitlements");

    const isPro = await hasProAccess(userId);
    const isNewSearch = searchParams.get("isNewSearch") === "true";

    // 1. Search Limit Enforcement
    if (isNewSearch && !isPro) {
      const searchCheck = await checkAndIncrementSearchLimit(userId, user.clerkId || undefined);
      if (!searchCheck.allowed) {
        return NextResponse.json(
          {
            success: false,
            code: searchCheck.code || "FREE_SEARCH_LIMIT_REACHED",
            error: searchCheck.message || "You've used your 2 free searches today.",
          },
          { status: 403 }
        );
      }
    }

    // 2. 50-Job Access Limit Enforcement (per portal context)
    const startPosition = (page - 1) * limit + 1;
    const endPosition = page * limit;
    const rangeCheck = validateJobRangeAccess(isPro, startPosition, endPosition);
    if (!rangeCheck.allowed) {
      return NextResponse.json(
        {
          success: false,
          code: rangeCheck.code || "FREE_JOB_ACCESS_LIMIT_REACHED",
          error: rangeCheck.message || "Free users can access only the first 50 jobs. Upgrade to Pro for unlimited access.",
        },
        { status: 403 }
      );
    }

    // Portal Source Filter
    let portalCondition: Prisma.JobWhereInput = {};
    if (portal !== "all") {
      portalCondition = { source: portal };
    } else {
      portalCondition = {
        source: { in: ["linkedin", "wellfound", "indeed", "internshala", "naukri", "foundit", "aggregator"] }
      };
    }

    const { getActiveJobWhereClause } = await import("@/lib/job-freshness");
    const baseWhere = getActiveJobWhereClause(portalCondition);

    const andConditions: Prisma.JobWhereInput[] = [baseWhere];

    // 2. Keyword Filter
    if (keyword.trim()) {
      const q = keyword.trim();
      andConditions.push({
        OR: [
          { title: { contains: q, mode: "insensitive" } },
          { company: { contains: q, mode: "insensitive" } },
          { description: { contains: q, mode: "insensitive" } },
        ],
      });
    }

    // 3. Location Filter
    if (location.trim() && location.trim().toLowerCase() !== "india") {
      const loc = location.trim();
      andConditions.push({
        OR: [
          { location: { contains: loc, mode: "insensitive" } },
          { city: { contains: loc, mode: "insensitive" } },
          { country: { contains: loc, mode: "insensitive" } },
        ],
      });
    }

    // 4. Job Type Filter
    if (jobTypeParam.trim()) {
      const types = jobTypeParam.split(",").map((t) => t.trim().toLowerCase());
      const mappedTypes = types.map((t) => (t === "full-time" ? "full_time" : t === "part-time" ? "part_time" : t));
      andConditions.push({
        OR: [
          { type: { in: mappedTypes as JobType[] } },
          { jobType: { in: types } }
        ],
      });
    }

    // 5. Experience Level Filter
    if (expParam.trim()) {
      const levels = expParam.split(",").map((l) => l.trim().toLowerCase());
      andConditions.push({
        experienceLevel: { in: levels as ExperienceLevel[] },
      });
    }

    // 6. Remote Toggle
    if (remoteParam === "true") {
      andConditions.push({
        OR: [
          { isRemote: true },
          { locationType: "remote" },
          { location: { contains: "remote", mode: "insensitive" } },
        ],
      });
    }

    // 7. Salary Filter
    if (salaryMinParam.trim()) {
      const minSal = parseInt(salaryMinParam, 10);
      if (!isNaN(minSal) && minSal > 0) {
        andConditions.push({
          OR: [
            { salaryMax: { gte: minSal } },
            { salaryMin: { gte: minSal } },
            { salaryMin: 0 },
          ],
        });
      }
    }

    // 8. Skill & Role Relevance Matching Filter
    if (skillsParam.trim()) {
      const skillList = skillsParam.split(",").map((s) => s.trim()).filter(Boolean);
      if (skillList.length > 0) {
        const skillVariations: string[] = [];
        for (const s of skillList) {
          skillVariations.push(s);
          skillVariations.push(s.toLowerCase());
          skillVariations.push(s.toUpperCase());
          const cap = s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();
          skillVariations.push(cap);
        }
        const uniqueVariations = Array.from(new Set(skillVariations));

        andConditions.push({
          OR: [
            ...skillList.map((s) => ({ matchedSkill: { equals: s, mode: "insensitive" as const } })),
            { skills: { hasSome: uniqueVariations } },
            ...skillList.map((s) => ({ title: { contains: s, mode: "insensitive" as const } })),
          ],
        });
      }
    }

    const finalWhereClause: Prisma.JobWhereInput = { AND: andConditions };

    const totalCount = await prisma.job.count({ where: finalWhereClause });
    let dbJobs: any[] = [];

    if (portal === "all") {
      const candidateTake = Math.max(page * limit * 4, 400);
      const candidates = await prisma.job.findMany({
        where: finalWhereClause,
        orderBy: [{ postedAtDate: "desc" }, { id: "desc" }],
        take: candidateTake,
      });

      const bucketMap = new Map<string, typeof candidates>();
      for (const j of candidates) {
        const d = j.postedAtDate || new Date();
        const bKey = `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}_${d.getHours()}`;
        if (!bucketMap.has(bKey)) bucketMap.set(bKey, []);
        bucketMap.get(bKey)!.push(j);
      }

      const mixed: typeof candidates = [];
      for (const [, jobsInBucket] of bucketMap.entries()) {
        const bySource = new Map<string, typeof candidates>();
        for (const j of jobsInBucket) {
          const src = j.source?.toLowerCase() || "unknown";
          if (!bySource.has(src)) bySource.set(src, []);
          bySource.get(src)!.push(j);
        }

        const queues = Array.from(bySource.values());
        const maxLen = Math.max(...queues.map((q) => q.length));
        for (let i = 0; i < maxLen; i++) {
          for (const q of queues) {
            if (q[i]) mixed.push(q[i]);
          }
        }
      }

      const startIndex = (page - 1) * limit;
      dbJobs = mixed.slice(startIndex, startIndex + limit);
      if (dbJobs.length === 0 && totalCount > 0) {
        dbJobs = candidates.slice(startIndex, startIndex + limit);
      }
    } else {
      dbJobs = await prisma.job.findMany({
        where: finalWhereClause,
        orderBy: [{ postedAtDate: "desc" }, { id: "desc" }],
        skip: (page - 1) * limit,
        take: limit,
      });
    }

    const { normalizeJobUrl, isValidJobUrl, validateJobSourceIntegrity } = require("@/lib/job-url-integrity");

    const formattedJobs = dbJobs
      .map((j) => {
        const rawTargetUrl = j.applyUrl || j.sourceUrl;
        const cleanUrl = normalizeJobUrl(j.source, rawTargetUrl);
        const validUrl = cleanUrl && isValidJobUrl(cleanUrl) ? cleanUrl : null;
        const integrity = validateJobSourceIntegrity(j.source, validUrl);
        const trueSource = integrity.correctedSource || j.source || "linkedin";

        return {
          id: j.id,
          sourceId: j.sourceId || j.id,
          source: trueSource,
          sourcePortal: trueSource,
          sourceUrl: validUrl,
          applyUrl: validUrl,
          title: j.title,
          company: j.company,
          logo: j.companyLogo || null,
          companyLogo: j.companyLogo || null,
          location: j.location,
          isRemote: j.isRemote,
          employmentType: j.type === "full_time" ? "full-time" : j.type === "part_time" ? "part-time" : (j.type as any),
          experience: j.experienceLevel as any,
          salary: j.salary,
          salaryMin: j.salaryMin || null,
          salaryMax: j.salaryMax || null,
          description: j.description || "",
          postedDate: j.postedAtDate ? j.postedAtDate.toISOString() : "",
          postedAtISO: j.postedAtDate ? j.postedAtDate.toISOString() : "",
          skills: j.skills,
          matchedSkills: j.skills,
        };
      })
      .filter((j) => j.applyUrl !== null); // Filter out jobs with invalid/homepage URLs

    return NextResponse.json({
      success: true,
      portal,
      keyword,
      location,
      page,
      limit,
      totalJobs: totalCount,
      totalPages: Math.ceil(totalCount / limit) || 1,
      data: formattedJobs,
      jobs: formattedJobs,
    });
  } catch (error: any) {
    console.error("[Portal Jobs API Error]:", error.message || error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to fetch portal jobs" },
      { status: 500 }
    );
  }
}
