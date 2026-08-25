import { NextRequest, NextResponse } from "next/server";
import { getOrCreateMongoUser } from "@/lib/auth-sync";
import { prisma } from "@/lib/prisma";
import { Prisma, JobType, ExperienceLevel, JobSourceCategory } from "@prisma/client";
import { dedupeDbJobs } from "@/lib/job-identity";
import { PORTAL_JOB_LIST_SELECT } from "@/lib/pipeline";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);

  const portal = searchParams.get("portal") || "all";
  const keyword = searchParams.get("keyword") || searchParams.get("query") || "";
  const location = searchParams.get("location") || "";
  const jobTypeParam = searchParams.get("jobType") || searchParams.get("employmentType") || "";
  const expParam = searchParams.get("experienceLevel") || searchParams.get("experience") || "";
  const remoteParam = searchParams.get("remote") || "";
  const datePostedParam = searchParams.get("datePosted") || searchParams.get("postedAfter") || "";
  const skillsParam = searchParams.get("skills") || "";

  const page = Math.max(1, parseInt(searchParams.get("page") || "1", 10));
  const limit = Math.max(1, Math.min(100, parseInt(searchParams.get("limit") || "20", 10)));

  try {
    const user = await getOrCreateMongoUser();
    let allowedSources: string[] | null = null;
    if (user) {
      const userId = user._id;
      const { getPermittedJobSources } = await import("@/lib/subscription");
      const permRes = await getPermittedJobSources(userId);
      allowedSources = permRes.allowedSources;
    }

    // 1. Portal Source Filter — STRICTLY live job portals. Company Career jobs
    // (source='careers' / sourceCategory='COMPANY_CAREER') are NEVER allowed in
    // this section, even though the subscription gate lists careers sources as
    // permitted for other endpoints.
    // DEDICATED_PORTALS: sources that have their own dedicated UI tabs.
    // 'other' automatically captures any portal source NOT in this list,
    // so new providers appear under Other without code changes.
    const DEDICATED_PORTALS = ["linkedin", "indeed", "internshala", "wellfound", "naukri", "foundit", "glassdoor"];
    // PORTAL_SOURCES: all sources valid for the portal section.
    // Careers sources ('careers', 'company_career', etc.) are never included.
    const PORTAL_SOURCES = [...DEDICATED_PORTALS, "jooble", "adzuna", "himalayas", "ziprecruiter"];

    /** Build source filter for 'other': portal sources NOT in dedicated set */
    const otherSourceFilter: Prisma.JobWhereInput = {
      AND: [
        { source: { notIn: DEDICATED_PORTALS } },
        { source: { in: PORTAL_SOURCES } },
      ],
    };

    let portalCondition: Prisma.JobWhereInput = {};
    if (allowedSources) {
      // Intersect the user's permitted sources with the known portal list so
      // careers sources ('careers', 'company_career', 'company_website') drop out.
      const permittedPortals = allowedSources.filter((s) => PORTAL_SOURCES.includes(s));
      if (portal === "other") {
        portalCondition = otherSourceFilter;
      } else if (portal !== "all" && PORTAL_SOURCES.includes(portal) && (permittedPortals.length === 0 || permittedPortals.includes(portal))) {
        portalCondition = { source: portal };
      } else {
        portalCondition = { source: { in: permittedPortals.length > 0 ? permittedPortals : PORTAL_SOURCES } };
      }
    } else if (portal === "other") {
      portalCondition = otherSourceFilter;
    } else if (portal !== "all") {
      portalCondition = { source: portal };
    } else {
      portalCondition = { source: { in: PORTAL_SOURCES } };
    }

    // STRICT: only the live job portal sources belong in this endpoint.
    const categoryCondition: Prisma.JobWhereInput = {
      source: portal === "other"
        ? { notIn: DEDICATED_PORTALS }
        : (portal !== "all" && PORTAL_SOURCES.includes(portal) ? portal : { in: PORTAL_SOURCES }),
    };

    const { getActiveJobWhereClause } = await import("@/lib/job-freshness");
    const baseWhere = getActiveJobWhereClause(portalCondition);

    const andConditions: Prisma.JobWhereInput[] = [baseWhere, categoryCondition];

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

    // 7. Date Posted Filter
    if (datePostedParam) {
      const d = new Date();
      if (datePostedParam === "24h") d.setHours(d.getHours() - 24);
      else if (datePostedParam === "3d") d.setDate(d.getDate() - 3);
      else if (datePostedParam === "7d") d.setDate(d.getDate() - 7);
      andConditions.push({
        postedAtDate: { gte: d },
      });
    }

    // 7. Skill & Role Relevance Matching Filter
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

    const [totalCount, dbJobs] = await Promise.all([
      prisma.job.count({ where: finalWhereClause }),
      prisma.job.findMany({
        where: finalWhereClause,
        select: PORTAL_JOB_LIST_SELECT,
        // Real posting dates first; dateless (NULL) jobs last.
        orderBy: [{ postedAtDate: "desc" }, { id: "desc" }],
        skip: (page - 1) * limit,
        take: limit,
      }),
    ]);

    // Defensive global dedup: even if a stray duplicate row existed, one card
    // per canonical fingerprint is returned. (The DB-level partial unique index
    // on active fingerprints makes duplicates impossible; this is the belt.)
    const { unique: dedupedJobs } = dedupeDbJobs(dbJobs);

    const formattedJobs = dedupedJobs.map((j) => ({
      id: j.id, // Database UUID for apply-gate compatibility
      sourceId: j.sourceId || j.id,
      source: j.source || "linkedin",
      sourceUrl: j.sourceUrl || j.applyUrl || "",
      applyUrl: j.applyUrl,
      title: j.title,
      company: j.company,
      logo: j.companyLogo || null,
      location: j.location,
      isRemote: j.isRemote,
      employmentType: j.type === "full_time" ? "full-time" : j.type === "part_time" ? "part-time" : (j.type as any),
      experience: j.experienceLevel as any,
      salary: j.salary,
      salaryMin: j.salaryMin || null,
      salaryMax: j.salaryMax || null,
      postedDate: j.postedAtDate ? j.postedAtDate.toISOString() : "",
      postedAtISO: j.postedAtDate ? j.postedAtDate.toISOString() : "",
      skills: j.skills,
    }));

    // Calculate per-portal dataset counts for accurate tab badges
    const baseWhereNoPortal = getActiveJobWhereClause({ source: { in: PORTAL_SOURCES } });
    const countsBySource = await prisma.job.groupBy({
      by: ['source'],
      where: {
        AND: [baseWhereNoPortal, { source: { in: PORTAL_SOURCES } }],
      },
      _count: { id: true },
    });

    const portalCounts: Record<string, number> = {
      all: 0,
      linkedin: 0,
      indeed: 0,
      naukri: 0,
      internshala: 0,
      foundit: 0,
      wellfound: 0,
      glassdoor: 0,
      other: 0,
    };

    countsBySource.forEach((item) => {
      const src = (item.source || '').toLowerCase();
      if (src in portalCounts && src !== 'other') {
        // Dedicated portal: assign directly
        portalCounts[src] = item._count.id;
      } else {
        // Any other portal source (jooble, adzuna, himalayas, ziprecruiter,
        // or future providers) → Other tab
        portalCounts.other += item._count.id;
      }
    });

    portalCounts.all = Object.keys(portalCounts)
      .filter((k) => k !== 'all')
      .reduce((sum, key) => sum + portalCounts[key], 0);

    return NextResponse.json({
      success: true,
      portal,
      keyword,
      location,
      page,
      limit,
      totalJobs: totalCount,
      totalPages: Math.ceil(totalCount / limit) || 1,
      portalCounts,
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
