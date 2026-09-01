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
 *   Create new Startup records
 *           ↓
 *   (Optional) Geocode location
 *           ↓
 *   Compute activeJobCount
 */

import { prisma } from "@/lib/prisma";
import { normalizeCompanyName } from "./company-normalizer";
import { geocodeLocation, validateCoordinates } from "./geocoder";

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
 */
async function discoverDelhiNcrCompanies(): Promise<DiscoveredCompany[]> {
  const activeJobs = await prisma.job.findMany({
    where: {
      isActive: true,
      NOT: { postedAtDate: { gt: new Date(Date.now() + 60 * 60 * 1000) } },
    },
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
  geocoded: number;
  errors: number;
}> {
  const companies = await discoverDelhiNcrCompanies();
  // Reset cache for this ingestion run
  clearStartupNameCache();
  let created = 0;
  let skipped = 0;
  let geocoded = 0;
  let errors = 0;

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

      // Create startup with precomputed activeJobCount and null coordinates initially.
      const startup = await prisma.startup.create({
        data: {
          name: company.name,
          slug,
          city,
          logoUrl: company.logoUrl || null,
          dataSource: "crawler",
          latitude: null,
          longitude: null,
          activeJobCount: company.jobCount,
        },
      });

      created++;
      // Invalidate cache so subsequent checks see the new startup
      clearStartupNameCache();

      // Try to geocode using the first location
      if (company.locations.length > 0) {
        const geoResult = await geocodeLocation(company.locations[0], city);
        if (geoResult && validateCoordinates(geoResult.latitude, geoResult.longitude)) {
          await prisma.startup.update({
            where: { id: startup.id },
            data: {
              latitude: geoResult.latitude,
              longitude: geoResult.longitude,
            },
          });
          geocoded++;
        }
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error(`[Startup Ingestion] Error for "${company.name}":`, msg);
      errors++;
    }
  }

  return { created, skipped, geocoded, errors };
}

/**
 * Check if startup ingestion is needed (table is empty).
 */
export async function isIngestionNeeded(): Promise<boolean> {
  const count = await prisma.startup.count();
  return count === 0;
}

/**
 * Refresh activeJobCount for ALL startups.
 * Called during batch ingestion or admin-triggered rebuild.
 *
 * Uses precomputed normalizedCompany on Job table for fast matching.
 */
export async function refreshAllActiveJobCounts(): Promise<{ updated: number }> {
  const { getActiveJobWhereClause } = await import("@/lib/job-freshness");
  const activeJobClause = getActiveJobWhereClause();

  // Get all active jobs grouped by normalizedCompany
  const activeJobs = await prisma.job.findMany({
    where: activeJobClause,
    select: { normalizedCompany: true },
  });

  // Build lookup: normalized company name → count of active jobs.
  // We normalize job company names the same way we normalize startup names
  // so the lookup is consistent.
  const jobCountByCompany = new Map<string, number>();
  for (const job of activeJobs) {
    // Use normalizeCompanyName to get the canonical key, matching how
    // discoverDelhiNcrCompanies() groups companies during ingestion.
    const key = normalizeCompanyName(job.normalizedCompany);
    if (key) {
      jobCountByCompany.set(key, (jobCountByCompany.get(key) || 0) + 1);
    }
  }

  // Update all startups with precomputed counts
  let updated = 0;
  let offset = 0;
  const BATCH = 500;

  while (true) {
    const startups = await prisma.startup.findMany({
      take: BATCH,
      skip: offset,
      select: { id: true, name: true },
    });

    if (startups.length === 0) break;

    for (const startup of startups) {
      // Use normalizeCompanyName to match the same canonical key used
      // when building jobCountByCompany above.
      const nc = normalizeCompanyName(startup.name);
      const count = jobCountByCompany.get(nc) || 0;
      await prisma.startup.update({
        where: { id: startup.id },
        data: { activeJobCount: count },
      });
      updated++;
    }

    offset += startups.length;
  }

  console.log(`[Startup Radar] Refreshed activeJobCount for ${updated} startups`);
  return { updated };
}
