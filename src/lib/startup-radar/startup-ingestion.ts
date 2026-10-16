/**
 * Startup Ingestion Service
 *
 * Discovers and creates Startup records from existing GoHyred job data.
 * This is a SAFE, SEPARATE service — it does NOT modify crawlers or
 * existing job records.
 *
 * Flow:
 *   Existing Job company names (Delhi NCR only)
 *           ↓
 *   Company normalization
 *           ↓
 *   Deduplicate against existing Startups
 *           ↓
 *   Create new Startup records (coordinates stay NULL — a job's city text is
 *   never geocoded into a company coordinate)
 *           ↓
 *   Register companies for async company-level location enrichment
 *           ↓
 *   Compute activeJobCount
 */

import { prisma } from "@/lib/prisma";
import { normalizeCompanyName } from "./company-normalizer";
import { getCanonicalCompanyDomain } from "./company-domains";
import { isValidLogoUrl } from "./logo-resolver";
import { invalidateStartupRadarCache } from "./cache";
import { ensurePendingEnrichment } from "./location-registry";
import { isDelhiNcrRelevantJob } from "./job-location";

const DELHI_NCR_KEYWORDS = [
  "delhi",
  "gurugram",
  "gurgaon",
  "noida",
  "faridabad",
  "ghaziabad",
  "greater noida",
  "new delhi",
];

interface DiscoveredCompany {
  name: string;
  normalizedName: string;
  logoUrl?: string | null;
  jobCount: number;
  locations: string[];
  sources: string[];
}

function isDelhiNcrLocation(location: string | null | undefined): boolean {
  if (!location) return false;
  const lower = location.toLowerCase();
  return DELHI_NCR_KEYWORDS.some((k) => lower.includes(k));
}

/**
 * Discover unique active company names from Delhi NCR jobs.
 * Enforces the 21-day Startup Radar freshness requirement (FRESH-01).
 * Limits retrieval to candidate Delhi NCR locations at the database level to prevent excessive egress.
 */
export async function discoverDelhiNcrCompanies(): Promise<DiscoveredCompany[]> {
  const { getStartupRadarActiveJobWhereClause } = await import("@/lib/startup-radar/job-freshness");

  // Push Delhi NCR location filter to database query so non-NCR jobs are not transferred over the wire
  const ncrConditions = DELHI_NCR_KEYWORDS.flatMap((k) => [
    { location: { contains: k, mode: "insensitive" as const } },
    { city: { contains: k, mode: "insensitive" as const } },
  ]);

  const activeJobs = await prisma.job.findMany({
    where: getStartupRadarActiveJobWhereClause({
      OR: ncrConditions,
    }),
    select: { company: true, companyLogo: true, location: true, city: true, source: true },
  });

  const companyMap = new Map<string, DiscoveredCompany>();

  for (const job of activeJobs) {
    // Only consider jobs with Delhi NCR locations
    if (!isDelhiNcrLocation(job.location) && !isDelhiNcrLocation(job.city)) {
      continue;
    }

    const normalized = normalizeCompanyName(job.company);
    if (!normalized) continue;

    const validLogo = job.companyLogo && job.companyLogo.trim() !== "" ? job.companyLogo : null;

    const existing = companyMap.get(normalized);
    if (existing) {
      existing.jobCount++;
      if (!existing.logoUrl && validLogo) {
        existing.logoUrl = validLogo;
      }
      if (job.location && !existing.locations.includes(job.location)) {
        existing.locations.push(job.location);
      }
      if (job.source && !existing.sources.includes(job.source)) {
        existing.sources.push(job.source);
      }
    } else {
      companyMap.set(normalized, {
        name: job.company.trim(),
        normalizedName: normalized,
        logoUrl: validLogo,
        jobCount: 1,
        locations: job.location ? [job.location] : [],
        sources: job.source ? [job.source] : [],
      });
    }
  }

  return Array.from(companyMap.values());
}

/**
 * Check if a company name already has a Startup record.
 */
/**
 * Cache of existing startup normalized names (loaded once per ingestion run).
 * Avoids N+1 queries — one SELECT for all startup names, then in-memory lookup.
 */
let _startupNameCache: Map<string, string> | null = null;

async function getStartupNameCache(): Promise<Map<string, string>> {
  if (_startupNameCache) return _startupNameCache;
  const allStartups = await prisma.startup.findMany({
    select: { name: true },
  });
  _startupNameCache = new Map();
  for (const s of allStartups) {
    const sn = normalizeCompanyName(s.name);
    if (sn) _startupNameCache.set(sn, s.name);
  }
  return _startupNameCache;
}

/** Clear the startup name cache (call after creating new startups). */
function clearStartupNameCache(): void {
  _startupNameCache = null;
}

/**
 * Check if a company name already has a Startup record.
 * Uses a cached Map for O(1) lookup instead of N+1 queries.
 */
async function existingStartupExists(normalizedName: string): Promise<boolean> {
  const cache = await getStartupNameCache();
  if (cache.has(normalizedName)) return true;
  // Fuzzy match: check substring containment for edge cases
  for (const [cachedName] of cache) {
    if (cachedName.includes(normalizedName) || normalizedName.includes(cachedName)) {
      return true;
    }
  }
  return false;
}

/**
 * Determine a city from the list of job locations.
 */
function inferCity(locations: string[]): string | null {
  for (const loc of locations) {
    const lower = loc.toLowerCase();
    if (lower.includes("gurgaon")) return "Gurugram";
    if (lower.includes("gurugram")) return "Gurugram";
    if (lower.includes("noida")) return "Noida";
    if (lower.includes("faridabad")) return "Faridabad";
    if (lower.includes("ghaziabad")) return "Ghaziabad";
    if (lower.includes("greater noida")) return "Noida";
    if (lower.includes("new delhi")) return "Delhi";
    if (lower.includes("delhi")) return "Delhi";
  }
  return null;
}

function createSlug(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 100);
}

/**
 * Ingest Delhi NCR startups from existing job data.
 */
export async function ingestStartupsFromJobs(): Promise<{
  created: number;
  skipped: number;
  enrichmentQueued: number;
  errors: number;
}> {
  const companies = await discoverDelhiNcrCompanies();
  // Reset cache for this ingestion run
  clearStartupNameCache();
  let created = 0;
  let skipped = 0;
  let enrichmentQueued = 0;
  let errors = 0;
  const newStartupIds: string[] = [];

  for (const company of companies) {
    try {
      const exists = await existingStartupExists(company.normalizedName);
      if (exists) {
        skipped++;
        continue;
      }

      const city = inferCity(company.locations) || "Delhi NCR";

      const baseSlug = createSlug(company.name);
      let slug = baseSlug;
      let slugSuffix = 1;
      // Ensure unique slug
      while (await prisma.startup.findUnique({ where: { slug } })) {
        slug = `${baseSlug}-${slugSuffix}`;
        slugSuffix++;
      }

      const domain = getCanonicalCompanyDomain(company.name) || null;
      const website = domain ? `https://${domain}` : null;
      const logoUrl = company.logoUrl && isValidLogoUrl(company.logoUrl) ? company.logoUrl.trim() : null;

      // Create startup with precomputed activeJobCount, canonical domain, and NULL coordinates.
      // Crawler startups receive physical coordinates ONLY after an official office address
      // is verified via location enrichment (no synthetic city centroids).
      const startup = await prisma.startup.create({
        data: {
          name: company.name,
          slug,
          city,
          domain,
          website,
          logoUrl,
          dataSource: "crawler",
          latitude: null,
          longitude: null,
          activeJobCount: company.jobCount,
        },
      });

      created++;
      newStartupIds.push(startup.id);
      // Invalidate cache so subsequent checks see the new startup
      clearStartupNameCache();
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error(`[Startup Ingestion] Error for "${company.name}":`, msg);
      errors++;
    }
  }

  // Register every newly created startup for async company-level location
  // enrichment (single batched call — companies with a verified location are
  // left untouched). New startups have NO coordinates until enrichment
  // verifies an actual office address.
  if (newStartupIds.length > 0) {
    try {
      enrichmentQueued = (await ensurePendingEnrichment(newStartupIds)).length;
    } catch (err: any) {
      console.warn(`[Startup Ingestion] Failed registering location enrichment: ${err.message}`);
    }
  }

  // Ingestion completed successfully: any stale (possibly empty) public
  // dataset must not survive, otherwise a repopulated DB could keep serving
  // an empty map for the full cache TTL. If ingestion threw above, the
  // last-known-good cache is intentionally preserved.
  try {
    await invalidateStartupRadarCache();
  } catch (cacheErr: any) {
    console.warn(`[Startup Ingestion] Cache invalidation failed: ${cacheErr.message}`);
  }

  return { created, skipped, enrichmentQueued, errors };
}

/**
 * Check if startup ingestion is needed (table is empty).
 */
export async function isIngestionNeeded(): Promise<boolean> {
  const count = await prisma.startup.count();
  return count === 0;
}

// In-flight guard: concurrent refresh triggers share a single run instead of
// duplicating the (admin-only) operation.
let refreshInFlight: Promise<{ updated: number }> | null = null;

/**
 * Refresh activeJobCount for startups.
 * If targetCompanies is provided, only refreshes startups affected by those companies.
 * Otherwise, refreshes activeJobCount for all existing startups using bounded queries
 * limited to companies present in the Startup table.
 *
 * Uses precomputed normalizedCompany on Job table for fast matching.
 * Updates are applied in bounded transactions (no per-startup round trips)
 * and a concurrent trigger shares the in-flight run.
 */
export function refreshAllActiveJobCounts(targetCompanies?: string[]): Promise<{ updated: number }> {
  if (refreshInFlight) {
    console.log("[Startup Radar] Refresh already in progress — sharing in-flight run");
    return refreshInFlight;
  }
  refreshInFlight = doRefreshAllActiveJobCounts(targetCompanies).finally(() => {
    refreshInFlight = null;
  });
  return refreshInFlight;
}

export async function doRefreshAllActiveJobCounts(targetCompanies?: string[]): Promise<{ updated: number }> {
  const { getStartupRadarActiveJobWhereClause } = await import("@/lib/startup-radar/job-freshness");

  // Targeted mode: only query jobs and update startups for the specified affected companies
  if (targetCompanies && targetCompanies.length > 0) {
    const normalizedTargets = Array.from(
      new Set(targetCompanies.map((c) => normalizeCompanyName(c)).filter(Boolean) as string[])
    );
    if (normalizedTargets.length === 0) return { updated: 0 };

    // Fetch candidate startups matching target companies
    const candidateStartups = await prisma.startup.findMany({
      where: {
        OR: normalizedTargets.flatMap((target) => [
          { name: { equals: target, mode: "insensitive" as const } },
          { name: { contains: target, mode: "insensitive" as const } },
        ]),
      },
      select: { id: true, name: true, activeJobCount: true },
    });

    const affectedStartups = candidateStartups.filter((s) => {
      const sn = normalizeCompanyName(s.name);
      return sn && normalizedTargets.includes(sn);
    });

    if (affectedStartups.length === 0) {
      return { updated: 0 };
    }

    const affectedRawNames = affectedStartups.map((s) => s.name);
    const activeJobs = await prisma.job.findMany({
      where: getStartupRadarActiveJobWhereClause({
        OR: [
          { normalizedCompany: { in: normalizedTargets } },
          { company: { in: affectedRawNames } },
        ],
      }),
      select: {
        company: true,
        normalizedCompany: true,
        location: true,
        city: true,
        country: true,
        isRemote: true,
        locationType: true,
      },
    });

    const jobCountByCompany = new Map<string, number>();
    for (const job of activeJobs) {
      if (!isDelhiNcrRelevantJob(job)) continue;
      const key = normalizeCompanyName(job.normalizedCompany) || normalizeCompanyName(job.company);
      if (key) {
        jobCountByCompany.set(key, (jobCountByCompany.get(key) || 0) + 1);
      }
    }

    let updated = 0;
    const changed = affectedStartups.filter((startup) => {
      const nc = normalizeCompanyName(startup.name);
      const count = nc ? (jobCountByCompany.get(nc) || 0) : 0;
      return startup.activeJobCount !== count;
    });

    const UPDATE_BATCH = 25;
    for (let i = 0; i < changed.length; i += UPDATE_BATCH) {
      const chunk = changed.slice(i, i + UPDATE_BATCH);
      await Promise.all(
        chunk.map((startup) => {
          const nc = normalizeCompanyName(startup.name);
          const count = nc ? (jobCountByCompany.get(nc) || 0) : 0;
          return prisma.startup.update({
            where: { id: startup.id },
            data: { activeJobCount: count },
          });
        })
      );
      updated += chunk.length;
    }

    if (updated > 0) {
      try {
        await invalidateStartupRadarCache();
      } catch (cacheErr: any) {
        console.warn(`[Startup Radar] Cache invalidation after targeted activeJobCount refresh failed: ${cacheErr?.message || cacheErr}`);
      }
    }

    console.log(`[Startup Radar] Refreshed activeJobCount for ${updated} targeted startups`);
    return { updated };
  }

  // Full refresh: read all startups first so we only fetch active jobs for existing startups
  const startups = await prisma.startup.findMany({
    select: { id: true, name: true, activeJobCount: true },
  });

  if (startups.length === 0) return { updated: 0 };

  const startupNorms = new Set<string>();
  const startupRawNames: string[] = [];
  for (const s of startups) {
    const norm = normalizeCompanyName(s.name);
    if (norm) startupNorms.add(norm);
    startupRawNames.push(s.name);
  }

  // Bounded query: only fetch active jobs for companies that actually exist in Startup table
  const activeJobs = await prisma.job.findMany({
    where: getStartupRadarActiveJobWhereClause({
      OR: [
        { normalizedCompany: { in: Array.from(startupNorms) } },
        { company: { in: startupRawNames } },
      ],
    }),
    select: {
      company: true,
      normalizedCompany: true,
      location: true,
      city: true,
      country: true,
      isRemote: true,
      locationType: true,
    },
  });

  // Build lookup: normalized company name → count of active NCR-relevant jobs.
  const jobCountByCompany = new Map<string, number>();
  for (const job of activeJobs) {
    if (!isDelhiNcrRelevantJob(job)) continue;
    const key = normalizeCompanyName(job.normalizedCompany) || normalizeCompanyName(job.company);
    if (key) {
      jobCountByCompany.set(key, (jobCountByCompany.get(key) || 0) + 1);
    }
  }

  // Update startups with precomputed counts (only rows where count changed)
  let updated = 0;
  const changed = startups.filter((startup) => {
    const nc = normalizeCompanyName(startup.name);
    const count = nc ? (jobCountByCompany.get(nc) || 0) : 0;
    return startup.activeJobCount !== count;
  });

  const UPDATE_BATCH = 25;
  for (let i = 0; i < changed.length; i += UPDATE_BATCH) {
    const chunk = changed.slice(i, i + UPDATE_BATCH);
    await Promise.all(
      chunk.map((startup) => {
        const nc = normalizeCompanyName(startup.name);
        const count = nc ? (jobCountByCompany.get(nc) || 0) : 0;
        return prisma.startup.update({
          where: { id: startup.id },
          data: { activeJobCount: count },
        });
      })
    );
    updated += chunk.length;
  }

  // Invalidate Startup Radar cache layers so fresh counts are served immediately
  try {
    await invalidateStartupRadarCache();
  } catch (cacheErr: any) {
    console.warn(`[Startup Radar] Cache invalidation after activeJobCount refresh failed: ${cacheErr?.message || cacheErr}`);
  }

  console.log(`[Startup Radar] Refreshed activeJobCount for ${updated} startups`);
  return { updated };
}
