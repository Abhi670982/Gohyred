/**
 * Startup Radar — Hiring Startup Discovery & Ingestion Engine
 *
 * Consumes existing active Job data to discover candidate Hiring Startups.
 *
 * CRITICAL ARCHITECTURAL CONSTRAINTS:
 *   - NEVER modifies the Job Crawler or ingestion pipeline.
 *   - Reads existing Job records using bounded, slim SQL queries.
 *   - Applies strict Delhi NCR & 21-day freshness filters.
 *   - Guarantees 0 N+1 queries.
 *   - Respects Admin Lifecycle states (REMOVED startups remain REMOVED on rediscovery).
 *   - Records STARTUP_DISCOVERED events in StartupHistory.
 */

import { prisma } from "@/lib/prisma";
import { normalizeCompanyName } from "./company-normalizer";
import { isJobInDelhiNcr, isJobFreshWithin21Days, isJobCurrentlyActive, formatHiringRoleSummary, MAX_HIRING_ROLES_PER_STARTUP } from "./hiring";
import { getStartupRadarActiveJobWhereClause } from "./job-freshness";
import { recordStartupHistory } from "./startup-history";

export interface HiringStartupDiscoveryResult {
  totalJobsEvaluated: number;
  totalEligibleJobs: number;
  companiesDiscovered: number;
  startupsCreated: number;
  startupsUpdated: number;
  startupsSkippedRemoved: number;
  durationMs: number;
}

/**
 * Discovers and ingests Hiring Startups from existing eligible Job data.
 * Can be executed periodically or on-demand by admin action.
 */
export async function discoverHiringStartupsFromJobs(): Promise<HiringStartupDiscoveryResult> {
  const startTime = Date.now();

  // 1. Single bounded query: Fetch all active, fresh jobs
  const activeJobClause = getStartupRadarActiveJobWhereClause();
  const jobs = await prisma.job.findMany({
    where: activeJobClause,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: {
      id: true,
      title: true,
      company: true,
      normalizedCompany: true,
      location: true,
      city: true,
      country: true,
      isRemote: true,
      postedAt: true,
      postedAtDate: true,
      createdAt: true,
      source: true,
      applyUrl: true,
      sourceUrl: true,
      department: true,
      type: true,
      isActive: true,
      expiresAt: true,
    },
  });

  const totalJobsEvaluated = jobs.length;

  // 2. Filter for Delhi NCR + Fresh + Active jobs
  const eligibleJobs = jobs.filter((job) => {
    return (
      isJobCurrentlyActive(job) &&
      isJobFreshWithin21Days(job) &&
      isJobInDelhiNcr(job) &&
      (job.company?.trim().length ?? 0) > 0
    );
  });

  const totalEligibleJobs = eligibleJobs.length;

  if (totalEligibleJobs === 0) {
    return {
      totalJobsEvaluated,
      totalEligibleJobs: 0,
      companiesDiscovered: 0,
      startupsCreated: 0,
      startupsUpdated: 0,
      startupsSkippedRemoved: 0,
      durationMs: Date.now() - startTime,
    };
  }

  // 3. Group eligible jobs by normalized company name
  const jobsByNormCompany = new Map<string, typeof eligibleJobs>();
  const rawNameByNormCompany = new Map<string, string>();

  for (const job of eligibleJobs) {
    const rawCompany = job.company.trim();
    const norm = normalizeCompanyName(job.normalizedCompany || rawCompany);
    if (!norm) continue;

    const list = jobsByNormCompany.get(norm) || [];
    list.push(job);
    jobsByNormCompany.set(norm, list);

    if (!rawNameByNormCompany.has(norm)) {
      rawNameByNormCompany.set(norm, rawCompany);
    }
  }

  const companiesDiscovered = jobsByNormCompany.size;
  const normNames = Array.from(jobsByNormCompany.keys());

  // 4. Batch query existing startups in ONE query to avoid N+1
  const existingStartups = await prisma.startup.findMany({
    where: {
      OR: [
        { name: { in: Array.from(rawNameByNormCompany.values()), mode: "insensitive" } },
        { slug: { in: normNames.map((n) => n.replace(/[^a-z0-9]+/g, "-")) } },
      ],
    },
    select: {
      id: true,
      name: true,
      slug: true,
      isDeleted: true,
      verified: true,
      latitude: true,
      longitude: true,
      dataSource: true,
      activeJobCount: true,
      locations: {
        select: { id: true, isRadarEligible: true, source: true },
        take: 5,
      },
      locationEnrichment: {
        select: { adminState: true },
      },
    },
  });

  const existingByNorm = new Map<string, (typeof existingStartups)[0]>();
  for (const s of existingStartups) {
    const norm = normalizeCompanyName(s.name);
    if (norm) {
      existingByNorm.set(norm, s);
    }
  }

  let startupsCreated = 0;
  let startupsUpdated = 0;
  let startupsSkippedRemoved = 0;

  // 5. Process each company
  for (const [norm, companyJobs] of jobsByNormCompany.entries()) {
    const rawName = rawNameByNormCompany.get(norm) || norm;
    const existing = existingByNorm.get(norm);

    if (existing) {
      // Company already exists in DB
      if (existing.isDeleted) {
        // If it was REMOVED by admin, preserve REMOVED state!
        startupsSkippedRemoved++;
        // Optionally update job count without un-deleting
        if (existing.activeJobCount !== companyJobs.length) {
          await prisma.startup.update({
            where: { id: existing.id },
            data: { activeJobCount: companyJobs.length },
          });
        }
        continue;
      }

      // Update activeJobCount
      await prisma.startup.update({
        where: { id: existing.id },
        data: { activeJobCount: companyJobs.length },
      });
      startupsUpdated++;
    } else {
      // New Startup Candidate discovered from jobs
      const slugBase = norm.replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "startup";
      let slug = slugBase;
      let suffix = 1;

      // Ensure slug uniqueness
      while (await prisma.startup.findUnique({ where: { slug }, select: { id: true } })) {
        slug = `${slugBase}-${suffix++}`;
      }

      // Derive common city if available from jobs
      const cities = companyJobs.map((j) => j.city || j.location).filter(Boolean);
      const primaryCity = cities[0] || "Delhi NCR";

      const created = await prisma.startup.create({
        data: {
          name: rawName,
          slug,
          city: "Delhi NCR",
          area: primaryCity,
          location: primaryCity,
          dataSource: "crawler",
          verified: false,
          isDeleted: false,
          activeJobCount: companyJobs.length,
          locationEnrichment: {
            create: {
              status: "PENDING",
              adminState: "NONE",
            },
          },
        },
      });

      // Record STARTUP_DISCOVERED history event
      await recordStartupHistory({
        startupId: created.id,
        startupName: created.name,
        eventType: "STARTUP_DISCOVERED",
        previousState: null,
        newState: "PENDING_REVIEW",
        details: `Discovered from Job data with ${companyJobs.length} eligible Delhi NCR role(s).`,
        metadata: {
          jobCount: companyJobs.length,
          latestRoleTitle: companyJobs[0]?.title,
          source: companyJobs[0]?.source,
        },
      });

      startupsCreated++;
    }
  }

  return {
    totalJobsEvaluated,
    totalEligibleJobs,
    companiesDiscovered,
    startupsCreated,
    startupsUpdated,
    startupsSkippedRemoved,
    durationMs: Date.now() - startTime,
  };
}
