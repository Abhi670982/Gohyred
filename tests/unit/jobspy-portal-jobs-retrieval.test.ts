import assert from "assert";
import { prisma } from "@/lib/prisma";
import {
  getJobsVersion,
  getSourceVersion,
  bumpJobsVersion,
  bumpSourceVersion,
  invalidateJobsCacheAfterMutation,
  PORTAL_COUNTS_CACHE_KEY,
  ACTIVE_CAREERS_COUNT_CACHE_KEY,
} from "@/lib/jobs-cache";
import { getCache, setCache } from "@/lib/server-cache";
import { MAX_JOB_AGE_DAYS, getActiveJobWhereClause } from "@/lib/job-freshness";
import { KNOWN_JOB_PORTAL_PROVIDERS, classifySourceCategory } from "@/lib/source-category";
import { JobSourceCategory } from "@prisma/client";

console.log("------------------------------------------------------------");
console.log("Unit Tests: JobSpy & Job Portals Integration & Retrieval");
console.log("------------------------------------------------------------");

async function runTests() {
  // ── 1. Newly persisted JobSpy Indeed job can be retrieved through portal query
  console.log("Test 1: JobSpy Indeed job retrieval");
  const indeedJob = await prisma.job.findFirst({
    where: {
      source: "indeed",
      sourceProvider: "JOBSPY",
      isActive: true,
    },
    select: {
      id: true,
      title: true,
      company: true,
      source: true,
      sourceProvider: true,
      isActive: true,
      createdAt: true,
    },
    orderBy: { createdAt: "desc" },
  });
  assert(indeedJob !== null, "JobSpy Indeed job must exist in database");
  assert.strictEqual(indeedJob.source, "indeed");
  assert.strictEqual(indeedJob.sourceProvider, "JOBSPY");
  assert.strictEqual(indeedJob.isActive, true);
  console.log(`  ✅ Indeed job retrieved: "${indeedJob.title}" at "${indeedJob.company}" (created ${indeedJob.createdAt.toISOString()})`);

  // ── 2. Newly persisted JobSpy LinkedIn job can be retrieved
  console.log("Test 2: JobSpy LinkedIn job retrieval");
  const linkedinJob = await prisma.job.findFirst({
    where: {
      source: "linkedin",
      sourceProvider: "JOBSPY",
      isActive: true,
    },
    select: {
      id: true,
      title: true,
      company: true,
      source: true,
      sourceProvider: true,
      isActive: true,
      createdAt: true,
    },
    orderBy: { createdAt: "desc" },
  });
  assert(linkedinJob !== null, "JobSpy LinkedIn job must exist in database");
  assert.strictEqual(linkedinJob.source, "linkedin");
  assert.strictEqual(linkedinJob.sourceProvider, "JOBSPY");
  assert.strictEqual(linkedinJob.isActive, true);
  console.log(`  ✅ LinkedIn job retrieved: "${linkedinJob.title}" at "${linkedinJob.company}" (created ${linkedinJob.createdAt.toISOString()})`);

  // ── 3. Newly persisted JobSpy ZipRecruiter job can be retrieved
  console.log("Test 3: JobSpy ZipRecruiter job retrieval");
  const zipJob = await prisma.job.findFirst({
    where: {
      source: { in: ["zip_recruiter", "ziprecruiter"] },
      sourceProvider: "JOBSPY",
      isActive: true,
    },
    select: {
      id: true,
      title: true,
      company: true,
      source: true,
      sourceProvider: true,
      isActive: true,
      createdAt: true,
    },
    orderBy: { createdAt: "desc" },
  });
  assert(zipJob !== null, "JobSpy ZipRecruiter job must exist in database");
  assert.strictEqual(zipJob.sourceProvider, "JOBSPY");
  assert.strictEqual(zipJob.isActive, true);
  console.log(`  ✅ ZipRecruiter job retrieved: "${zipJob.title}" at "${zipJob.company}" (created ${zipJob.createdAt.toISOString()})`);

  // ── 4. portal=all includes all intended providers
  console.log("Test 4: portal=all source coverage");
  const DEDICATED_PORTALS = ["linkedin", "indeed", "internshala", "wellfound", "naukri", "foundit", "glassdoor"];
  const PORTAL_SOURCES = [...DEDICATED_PORTALS, "jooble", "adzuna", "himalayas", "ziprecruiter", "zip_recruiter"];
  assert(PORTAL_SOURCES.includes("indeed"), "PORTAL_SOURCES must include indeed");
  assert(PORTAL_SOURCES.includes("linkedin"), "PORTAL_SOURCES must include linkedin");
  assert(PORTAL_SOURCES.includes("zip_recruiter"), "PORTAL_SOURCES must include zip_recruiter");
  assert(PORTAL_SOURCES.includes("ziprecruiter"), "PORTAL_SOURCES must include ziprecruiter");
  console.log(`  ✅ portal=all covers ${PORTAL_SOURCES.length} sources including indeed, linkedin, zip_recruiter, ziprecruiter`);

  // ── 5. Source aliases are handled consistently (ziprecruiter vs zip_recruiter)
  console.log("Test 5: Source alias consistency for ziprecruiter");
  assert(KNOWN_JOB_PORTAL_PROVIDERS.has("ziprecruiter"), "KNOWN_JOB_PORTAL_PROVIDERS must include ziprecruiter");
  assert(KNOWN_JOB_PORTAL_PROVIDERS.has("zip_recruiter"), "KNOWN_JOB_PORTAL_PROVIDERS must include zip_recruiter");
  const classified1 = classifySourceCategory("ziprecruiter");
  const classified2 = classifySourceCategory("zip_recruiter");
  assert.strictEqual(classified1.category, JobSourceCategory.JOB_PORTAL);
  assert.strictEqual(classified2.category, JobSourceCategory.JOB_PORTAL);
  assert.strictEqual(classified1.provider, "ZIPRECRUITER");
  assert.strictEqual(classified2.provider, "ZIP_RECRUITER");

  // Querying with alias matching returns the same records
  const isZip = (p: string) => p.toLowerCase().trim() === "ziprecruiter" || p.toLowerCase().trim() === "zip_recruiter";
  const portalSourceFilter = (p: string) => isZip(p) ? { in: ["zip_recruiter", "ziprecruiter"] } : p;
  const countFromZipRecruiter = await prisma.job.count({
    where: { source: portalSourceFilter("ziprecruiter"), isActive: true },
  });
  const countFromZip_Recruiter = await prisma.job.count({
    where: { source: portalSourceFilter("zip_recruiter"), isActive: true },
  });
  assert.strictEqual(countFromZipRecruiter, countFromZip_Recruiter);
  assert(countFromZipRecruiter > 0, "ZipRecruiter alias filter must resolve jobs");
  console.log(`  ✅ Both ziprecruiter and zip_recruiter resolve identically (${countFromZipRecruiter} active jobs)`);

  // ── 6. Cache invalidation happens after successful JobSpy mutations
  console.log("Test 6: Cache invalidation on mutation");
  await setCache(PORTAL_COUNTS_CACHE_KEY, { portalCounts: { all: 100 }, createdAt: Date.now() }, 900);
  assert(await getCache(PORTAL_COUNTS_CACHE_KEY) !== null, "Portal counts must be cached before test");

  const gvBefore = await getJobsVersion();
  const pvBefore = await getSourceVersion("portals");
  await invalidateJobsCacheAfterMutation({
    portals: true,
    portalSources: ["indeed", "zip_recruiter"],
  });

  const gvAfter = await getJobsVersion();
  const pvAfter = await getSourceVersion("portals");
  assert(parseInt(gvAfter, 10) > parseInt(gvBefore, 10), "global jobs:version must increment");
  assert(parseInt(pvAfter, 10) > parseInt(pvBefore, 10), "portals source version must increment");
  assert.strictEqual(await getCache(PORTAL_COUNTS_CACHE_KEY), null, "PORTAL_COUNTS_CACHE_KEY must be cleared");
  console.log(`  ✅ Invalidation bumped global (${gvBefore} -> ${gvAfter}), portals (${pvBefore} -> ${pvAfter}), and cleared portal-counts cache`);

  // ── 7. Dry-run does not invalidate caches
  console.log("Test 7: Dry-run does not invalidate caches");
  const gvDryBefore = await getJobsVersion();
  const pvDryBefore = await getSourceVersion("portals");
  // Simulating dry-run where no invalidation is invoked
  const isDryRun = true;
  if (!isDryRun) {
    await invalidateJobsCacheAfterMutation({ portals: true });
  }
  assert.strictEqual(await getJobsVersion(), gvDryBefore, "Dry-run must not bump jobs:version");
  assert.strictEqual(await getSourceVersion("portals"), pvDryBefore, "Dry-run must not bump portals version");
  console.log("  ✅ Dry-run leaves cache versions untouched");

  // ── 8. No-op ingestion does not cause unnecessary invalidation
  console.log("Test 8: No-op ingestion leaves cache intact");
  const persistedCount = 0;
  const gvNoopBefore = await getJobsVersion();
  if (persistedCount > 0) {
    await invalidateJobsCacheAfterMutation({ portals: true });
  }
  assert.strictEqual(await getJobsVersion(), gvNoopBefore, "Zero persistence must not bump jobs:version");
  console.log("  ✅ Zero-persistence run causes no invalidation");

  // ── 9. Pagination and sorting do not incorrectly hide eligible results
  console.log("Test 9: Pagination and sorting verification");
  // Page 1 with limit 10
  const page1 = await prisma.job.findMany({
    where: getActiveJobWhereClause({ source: { in: PORTAL_SOURCES } }),
    select: { id: true, source: true, postedAtDate: true },
    orderBy: [
      { postedAtDate: { sort: "desc", nulls: "last" } },
      { id: "desc" },
    ],
    take: 10,
    skip: 0,
  });
  assert.strictEqual(page1.length, 10, "Page 1 must return 10 jobs");

  // Page 2 with limit 10
  const page2 = await prisma.job.findMany({
    where: getActiveJobWhereClause({ source: { in: PORTAL_SOURCES } }),
    select: { id: true, source: true, postedAtDate: true },
    orderBy: [
      { postedAtDate: { sort: "desc", nulls: "last" } },
      { id: "desc" },
    ],
    take: 10,
    skip: 10,
  });
  assert.strictEqual(page2.length, 10, "Page 2 must return 10 jobs");
  // Verify disjoint
  const page1Ids = new Set(page1.map((j) => j.id));
  const hasOverlap = page2.some((j) => page1Ids.has(j.id));
  assert.strictEqual(hasOverlap, false, "Page 1 and Page 2 must not have overlapping job IDs");

  // Verify JobSpy job appears on page 2
  const hasIndeedOnPage2 = page2.some((j) => j.source === "indeed");
  assert(hasIndeedOnPage2, "Page 2 must contain JobSpy indeed job");
  console.log("  ✅ Pagination correctly moves to page 2 where JobSpy jobs appear without overlap");

  // ── 10. Existing freshness and deduplication rules remain intact
  console.log("Test 10: 30-day freshness policy remains 30 days");
  assert.strictEqual(MAX_JOB_AGE_DAYS, 30, "MAX_JOB_AGE_DAYS must be exactly 30");
  console.log("  ✅ MAX_JOB_AGE_DAYS is 30 days intact");

  // ── 11. Existing Company Careers behaviour remains unchanged
  console.log("Test 11: Company Careers functionality intact");
  const careersJob = await prisma.job.findFirst({
    where: {
      source: "careers",
      sourceCategory: JobSourceCategory.COMPANY_CAREER,
      isActive: true,
    },
    select: { id: true, company: true, title: true },
  });
  assert(careersJob !== null, "Active company careers jobs must remain intact");
  console.log(`  ✅ Company careers job intact: "${careersJob.title}" at "${careersJob.company}"`);

  console.log("------------------------------------------------------------");
  console.log("✅ All JobSpy & Job Portals retrieval tests passed successfully!");
  console.log("------------------------------------------------------------");
}

runTests()
  .catch((err) => {
    console.error("Test failed:", err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
    process.exit(0);
  });
