/**
 * Startup Radar — Batch Enrichment
 *
 * Incrementally syncs Startup records from a batch of newly persisted jobs.
 * Called after persistPortalJobs() returns, so job persistence is NOT coupled
 * to startup enrichment — if enrichment fails, jobs are already safe in DB.
 *
 * Architecture:
 *   1. Extract unique normalized companies IN MEMORY from the batch
 *   2. Filter Delhi NCR locations IN MEMORY
 *   3. Classify startups IN MEMORY (existing deterministic classifier)
 *   4. Batch-query existing startups (1 DB query)
 *   5. Batch-query active job counts for affected companies (1 DB query)
 *   6. Upsert startup records (bounded batch writes)
 *   7. Geocode only new startups with missing coordinates (rate-limited)
 *   8. Invalidate Startup Radar cache ONCE
 *
 * Performance characteristics:
 *   - O(unique_companies) DB queries, NOT O(jobs)
 *   - Single cache invalidation per batch
 *   - Geocoding only for genuinely new/missing startups
 *   - Non-blocking: enrichment failure never loses persisted jobs
 */

import { prisma } from "@/lib/prisma";
import { normalizeCompanyName } from "./company-normalizer";
import { classifyCompany, clearClassificationCache } from "./company-classifier";
import { geocodeLocation, validateCoordinates } from "./geocoder";
import { invalidateStartupRadarCache } from "./cache";

// ── Delhi NCR location detection ────────────────────────────────────────

const DELHI_NCR_KEYWORDS = [
  // Full names
  "delhi",
  "gurugram",
  "gurgaon",
  "noida",
  "faridabad",
  "ghaziabad",
  "greater noida",
  "new delhi",
  // Common abbreviations (Indeed returns "DL, IN" format)
  "dl,",
  "dl ",
  // State/city codes
  "ncr",
];

function isDelhiNcrLocation(location: string | null | undefined): boolean {
  if (!location) return false;
  const lower = location.toLowerCase();
  return DELHI_NCR_KEYWORDS.some((k) => lower.includes(k));
}

// ── City inference from job locations ────────────────────────────────────

function inferCity(locations: string[]): string | null {
  for (const loc of locations) {
    const lower = loc.toLowerCase();
    if (lower.includes("greater noida")) return "Noida";
    if (lower.includes("gurgaon") || lower.includes("gurugram")) return "Gurugram";
    if (lower.includes("noida")) return "Noida";
    if (lower.includes("faridabad")) return "Faridabad";
    if (lower.includes("ghaziabad")) return "Ghaziabad";
    if (lower.includes("new delhi")) return "Delhi";
    if (lower.includes("delhi")) return "Delhi";
  }
  return null;
}

// ── Slug generation ─────────────────────────────────────────────────────

function createSlug(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 100);
}

// ── Batch enrichment result ─────────────────────────────────────────────

export interface EnrichmentResult {
  companiesExtracted: number;
  delhiNcrCompanies: number;
  startupEligible: number;
  startupsCreated: number;
  startupsUpdated: number;
  activeJobCountsUpdated: number;
  geocoded: number;
  geocodeFailed: number;
  cacheInvalidated: boolean;
  errors: number;
}

/**
 * Sync Startup records from a batch of newly persisted jobs.
 *
 * This is the primary incremental path. It processes ONLY the companies
 * present in the current crawl batch — no full table scan of 20k+ jobs.
 *
 * @param jobs - The batch of jobs that were just persisted by persistPortalJobs().
 *               Each job should have: company, location, city, source fields.
 * @returns EnrichmentResult with statistics
 */
export async function syncStartupsFromJobBatch(
  jobs: any[]
): Promise<EnrichmentResult> {
  const result: EnrichmentResult = {
    companiesExtracted: 0,
    delhiNcrCompanies: 0,
    startupEligible: 0,
    startupsCreated: 0,
    startupsUpdated: 0,
    activeJobCountsUpdated: 0,
    geocoded: 0,
    geocodeFailed: 0,
    cacheInvalidated: false,
    errors: 0,
  };

  if (!jobs || jobs.length === 0) return result;

  const startTime = Date.now();

  // ── Step 1: Extract unique companies IN MEMORY from the batch ──────
  const companyMap = new Map<
    string,
    { name: string; normalizedName: string; locations: string[]; sources: string[]; logoUrl: string | null }
  >();

  for (const job of jobs) {
    const company = job.company;
    if (!company || typeof company !== "string" || company.trim().length === 0) continue;

    const normalized = normalizeCompanyName(company);
    if (!normalized) continue;

    // Check if this company is in Delhi NCR
    const location = job.location || null;
    const city = job.city || null;
    const isDelhiNcr = isDelhiNcrLocation(location) || isDelhiNcrLocation(city);

    if (!isDelhiNcr) continue;

    const existing = companyMap.get(normalized);
    if (existing) {
      if (location && !existing.locations.includes(location)) {
        existing.locations.push(location);
      }
      const src = job.source || null;
      if (src && !existing.sources.includes(src)) {
        existing.sources.push(src);
      }
      // Update logo if we don't have one yet
      if (!existing.logoUrl && job.companyLogo && job.companyLogo.trim()) {
        existing.logoUrl = job.companyLogo;
      }
    } else {
      companyMap.set(normalized, {
        name: company.trim(),
        normalizedName: normalized,
        locations: location ? [location] : [],
        sources: job.source ? [job.source] : [],
        logoUrl: job.companyLogo && job.companyLogo.trim() ? job.companyLogo : null,
      });
    }
  }

  result.companiesExtracted = companyMap.size;
  result.delhiNcrCompanies = companyMap.size;

  if (companyMap.size === 0) {
    console.log(`[Startup Radar Enrichment] No Delhi NCR companies found in batch of ${jobs.length} jobs. Skipping.`);
    return result;
  }

  // ── Step 2: Classify companies IN MEMORY ───────────────────────────
  clearClassificationCache();
  const classifiedMap = new Map<string, boolean>();
  for (const [normalized, company] of companyMap) {
    const classification = classifyCompany(company.name);
    classifiedMap.set(normalized, classification.isStartup);
  }

  const startupCompanies = Array.from(companyMap.entries()).filter(
    ([normalized]) => classifiedMap.get(normalized) === true
  );

  result.startupEligible = startupCompanies.length;

  if (startupCompanies.length === 0) {
    console.log(`[Startup Radar Enrichment] ${companyMap.size} Delhi NCR companies extracted, 0 startup-eligible. Skipping DB operations.`);
    return result;
  }

  console.log(
    `[Startup Radar Enrichment] Batch: ${jobs.length} jobs → ${companyMap.size} Delhi NCR companies → ${startupCompanies.length} startup-eligible`
  );

  // ── Step 3: Batch-query existing startups (1 DB query) ────────────
  const normalizedNames = startupCompanies.map(([, c]) => c.normalizedName);

  // Query all existing startups and build a normalized-name lookup
  const existingStartups = await prisma.startup.findMany({
    select: {
      id: true,
      name: true,
      city: true,
      latitude: true,
      longitude: true,
      logoUrl: true,
      activeJobCount: true,
    },
  });

  // Build lookup: normalized name → startup record
  const startupLookup = new Map<string, typeof existingStartups[0]>();
  for (const s of existingStartups) {
    const sn = normalizeCompanyName(s.name);
    if (sn) startupLookup.set(sn, s);
  }

  // ── Step 4: Batch-query active job counts for affected companies ───
  // We need to know the current activeJobCount for companies we're about to update.
  // Instead of per-company COUNT queries, do a single grouped query.
  const affectedNormalizedNames = startupCompanies.map(([, c]) => c.normalizedName);

  // Get all active jobs for these companies in one query
  const { getActiveJobWhereClause } = await import("@/lib/job-freshness");
  const activeJobClause = getActiveJobWhereClause();

  const activeJobs = await prisma.job.findMany({
    where: {
      ...activeJobClause,
      normalizedCompany: { in: affectedNormalizedNames },
    },
    select: { normalizedCompany: true },
  });

  // Build count map: normalizedCompany → count
  const jobCountByCompany = new Map<string, number>();
  for (const job of activeJobs) {
    const nc = job.normalizedCompany;
    if (nc) {
      jobCountByCompany.set(nc, (jobCountByCompany.get(nc) || 0) + 1);
    }
  }

  // ── Step 5: Upsert startup records ────────────────────────────────
  const now = new Date();

  for (const [normalized, company] of startupCompanies) {
    try {
      const existingStartup = startupLookup.get(normalized);
      const activeJobCount = jobCountByCompany.get(normalized) || 0;
      const city = inferCity(company.locations) || "Delhi NCR";

      if (existingStartup) {
        // ── UPDATE existing startup ──────────────────────────────
        const updateData: any = {};

        // Update activeJobCount if changed
        if (existingStartup.activeJobCount !== activeJobCount) {
          updateData.activeJobCount = activeJobCount;
        }

        // Update logo if we have a better one
        if (!existingStartup.logoUrl && company.logoUrl) {
          updateData.logoUrl = company.logoUrl;
        }

        if (Object.keys(updateData).length > 0) {
          await prisma.startup.update({
            where: { id: existingStartup.id },
            data: updateData,
          });
          result.startupsUpdated++;
        }
      } else {
        // ── CREATE new startup ───────────────────────────────────
        let slug = createSlug(company.name);
        let slugSuffix = 1;
        // Ensure unique slug
        while (await prisma.startup.findUnique({ where: { slug } })) {
          slug = `${createSlug(company.name)}-${slugSuffix}`;
          slugSuffix++;
        }

        const startup = await prisma.startup.create({
          data: {
            name: company.name,
            slug,
            city,
            logoUrl: company.logoUrl || null,
            dataSource: "crawler",
            latitude: null,
            longitude: null,
            activeJobCount,
          },
        });

        result.startupsCreated++;

        // ── Geocode only genuinely new startup with missing coords ──
        if (company.locations.length > 0) {
          try {
            const geoResult = await geocodeLocation(company.locations[0], city);
            if (geoResult && validateCoordinates(geoResult.latitude, geoResult.longitude)) {
              await prisma.startup.update({
                where: { id: startup.id },
                data: {
                  latitude: geoResult.latitude,
                  longitude: geoResult.longitude,
                },
              });
              result.geocoded++;
            } else {
              result.geocodeFailed++;
            }
          } catch (geoErr: any) {
            console.warn(`[Startup Radar Enrichment] Geocoding failed for "${company.name}": ${geoErr.message}`);
            result.geocodeFailed++;
            // Non-fatal: startup is created, geocoding can be retried later
          }
        }
      }
    } catch (err: any) {
      console.error(`[Startup Radar Enrichment] Error processing "${company.name}": ${err.message}`);
      result.errors++;
      // Non-fatal: continue with remaining companies
    }
  }

  result.activeJobCountsUpdated = result.startupsCreated + result.startupsUpdated;

  // ── Step 6: Invalidate Startup Radar cache ONCE ───────────────────
  if (result.startupsCreated > 0 || result.startupsUpdated > 0) {
    try {
      await invalidateStartupRadarCache();
      result.cacheInvalidated = true;
      console.log(`[Startup Radar Enrichment] Cache invalidated after batch enrichment`);
    } catch (cacheErr: any) {
      console.warn(`[Startup Radar Enrichment] Cache invalidation failed: ${cacheErr.message}`);
      // Non-fatal: cache will expire naturally
    }
  }

  const elapsed = Date.now() - startTime;
  console.log(
    `[Startup Radar Enrichment] Complete in ${elapsed}ms: ` +
    `${result.startupsCreated} created, ${result.startupsUpdated} updated, ` +
    `${result.geocoded} geocoded, ${result.errors} errors, ` +
    `cache=${result.cacheInvalidated ? "invalidated" : "unchanged"}`
  );

  return result;
}
