import { NextRequest, NextResponse } from "next/server";
import { queryCareersJobs, DEFAULT_RESULT_TARGET } from "@/lib/pipeline";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const skillsParam = searchParams.get("skills") || "";
    const limitParam = searchParams.get("limit");
    const pageParam = searchParams.get("page");
    const companyParam = searchParams.get("company") || "";

    const q = searchParams.get("q") || "";
    const location = searchParams.get("location") || "";
    const jobType = searchParams.get("jobType") || "";
    const experienceLevel = searchParams.get("experienceLevel") || "";
    const locationType = searchParams.get("locationType") || "";
    const remote = searchParams.get("remote") === "true";
    const salaryMinParam = searchParams.get("salaryMin");
    const salaryMin = salaryMinParam ? parseInt(salaryMinParam, 10) : undefined;
    const datePosted = searchParams.get("datePosted") || "";
    const postedAfter = searchParams.get("postedAfter") || "";
    const sortParam = searchParams.get("sort") || searchParams.get("sortBy") || "";
    const sortMode: 'latest' | 'relevance' = sortParam === "relevance" ? "relevance" : "latest";

    const skills = skillsParam ? skillsParam.split(",").map(s => s.trim()).filter(Boolean) : [];
    const limit = limitParam ? parseInt(limitParam, 10) : DEFAULT_RESULT_TARGET;
    const page = pageParam ? parseInt(pageParam, 10) : 1;

    // Strict server-side boundary: ONLY Company Careers with canonical filters
    const result = await queryCareersJobs({
      userSkills: skills,
      page,
      limit,
      sortMode,
      q,
      location,
      jobType,
      experienceLevel,
      locationType,
      remote,
      salaryMin,
      datePosted,
      postedAfter,
      companyFilter: companyParam,
    });

    const { validateJobSourceIntegrity } = require("@/lib/job-url-integrity");
    const safeJobs = result.jobs.filter((j: any) => {
      const targetUrl = j.applyUrl || j.sourceUrl;
      if (!targetUrl) return false;
      const integrity = validateJobSourceIntegrity("careers", targetUrl);
      return integrity.isValid && !integrity.isHomepage && integrity.correctedSource === "careers";
    });

    return NextResponse.json({
      success: true,
      source: "careers",
      count: safeJobs.length,
      totalFound: result.totalFound,
      totalPages: result.totalPages,
      page: result.page,
      limit: result.limit,
      expandedBuckets: result.expandedBuckets,
      newestJobAt: safeJobs[0]?.postedAtDate ?? result.newestJobAt,
      oldestJobAt: safeJobs[safeJobs.length - 1]?.postedAtDate ?? result.oldestJobAt,
      jobs: safeJobs,
    });
  } catch (error: any) {
    console.error("[Company Careers API] Error:", error);
    return NextResponse.json(
      { success: false, error: error.message || "Failed to query company careers" },
      { status: 500 }
    );
  }
}
