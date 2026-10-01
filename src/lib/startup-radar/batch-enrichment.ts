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
 *   6. Upsert startup records (bounded batch writes) — coordinates stay NULL
 *      (a job's city is NEVER geocoded into a company coordinate)
 *   7. Register new startups for async company-level location enrichment
 *   8. Enqueue async company email discovery for qualified startups (startup-only)
 *   9. Invalidate Startup Radar cache ONCE
 *
 * Performance characteristics:
 *   - O(unique_companies) DB queries, NOT O(jobs)
 *   - Single cache invalidation per batch
 *   - Location enrichment runs async + bounded (never on the crawl path)
 *   - Email discovery is enqueued only (never executed here, no provider I/O)
 *   - Non-blocking: enrichment failure never loses persisted jobs
 */

import { prisma } from "@/lib/prisma";
import { normalizeCompanyName } from "./company-normalizer";
import { classifyCompany, clearClassificationCache } from "./company-classifier";
import { getCanonicalCompanyDomain } from "./company-domains";
import { invalidateStartupRadarCache } from "./cache";
import { ensurePendingEnrichment } from "./location-registry";
import { isDelhiNcrRelevantJob } from "./job-location";
import { normalizeOutreachCompanyName } from "@/lib/outreach/domain";
import { enqueueOutreachForStartupIds } from "@/lib/outreach/enqueue";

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
  /** New startups registered for company-level location enrichment (async). */
  enrichmentQueued: number;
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
    enrichmentQueued: 0,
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
  const rawNames = startupCompanies.map(([, c]) => c.name);

  // Query only startups that could match companies in this batch (raw company
  // names), instead of reading the entire startups table. Final matching is
  // still done in memory via normalized names.
  const existingStartups = await prisma.startup.findMany({
    where: { name: { in: rawNames } },
    select: {
      id: true,
      name: true,
      city: true,
      latitude: true,
      longitude: true,
      logoUrl: true,
      activeJobCount: true,
      outreachName: true,
    },
  });

  // Build lookup: normalized name → startup record
  const startupLookup = new Map<string, typeof existingStartups[0]>();
  for (const s of existingStartups) {
    const sn = normalizeCompanyName(s.name);
    if (sn) startupLookup.set(sn, s);
  }

  // Variant spellings (e.g. "Open AI Pvt Ltd" vs "OpenAI") won't match the
  // raw-name pre-filter. If any batch company is unmatched, load remaining
  // candidates by normalized-token containment — an over-approximation, so the
  // in-memory normalized lookup still decides the final match.
  const unmatchedCompanies = startupCompanies.filter(([, c]) => !startupLookup.has(c.normalizedName));
  if (unmatchedCompanies.length > 0) {
    const tokens = new Set<string>();
    for (const [, c] of unmatchedCompanies) {
      for (const tok of c.normalizedName.split(" ")) {
        if (tok.length >= 3) tokens.add(tok);
      }
    }
    const extraStartups = await prisma.startup.findMany({
      where: { OR: Array.from(tokens).map((t) => ({ name: { contains: t, mode: "insensitive" as const } })) },
      select: {
        id: true,
        name: true,
        city: true,
        latitude: true,
        longitude: true,
        logoUrl: true,
        activeJobCount: true,
        outreachName: true,
      },
    });
    for (const s of extraStartups) {
      const sn = normalizeCompanyName(s.name);
      if (sn && !startupLookup.has(sn)) startupLookup.set(sn, s);
    }
  }

  // ── Step 4: Batch-query active job counts for affected companies ───
  // We need to know the current activeJobCount for companies we're about to update.
  // Instead of per-company COUNT queries, do a single grouped query.
  const affectedNormalizedNames = startupCompanies.map(([, c]) => c.normalizedName);

  // Get all active jobs for these companies in one query
  const { getStartupRadarActiveJobWhereClause } = await import("@/lib/startup-radar/job-freshness");
  const activeJobClause = getStartupRadarActiveJobWhereClause();

  const activeJobs = await prisma.job.findMany({
    where: {
      ...activeJobClause,
      normalizedCompany: { in: affectedNormalizedNames },
    },
    select: {
      normalizedCompany: true,
      location: true,
      city: true,
      country: true,
      isRemote: true,
      locationType: true,
    },
  });

  // Build count map: normalizedCompany → count of active NCR-relevant jobs
  const jobCountByCompany = new Map<string, number>();
  for (const job of activeJobs) {
    if (!isDelhiNcrRelevantJob(job)) continue;
    const nc = job.normalizedCompany;
    if (nc) {
      jobCountByCompany.set(nc, (jobCountByCompany.get(nc) || 0) + 1);
    }
  }

  // ── Step 5: Upsert startup records ────────────────────────────────
  // New startups are created WITHOUT coordinates (never geocoded from a job's
  // city text). They are registered for company-level location enrichment,
  // which runs async + bounded and may discover verified offices later.
  const newStartupIds: string[] = [];
  /** Startups whose normalized join key may be missing and must be backfilled. */
  const startupIdsNeedingOutreach: string[] = [];

  for (const [normalized, company] of startupCompanies) {
    try {
      const existingStartup = startupLookup.get(normalized);
      const activeJobCount = jobCountByCompany.get(normalized) || 0;
      const city = inferCity(company.locations) || "Delhi NCR";

      // Exact normalized company name — the join key used by the email
      // availability read model. Written here (and repaired below) so listing
      // pages never have to fuzzy-match a company name at render time.
      const outreachName = normalizeOutreachCompanyName(company.name);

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

        // Backfill the outreach join key if it predates this feature.
        if (outreachName && !existingStartup.outreachName) {
          updateData.outreachName = outreachName;
        }

        if (Object.keys(updateData).length > 0) {
          await prisma.startup.update({
            where: { id: existingStartup.id },
            data: updateData,
          });
          result.startupsUpdated++;
        }

        startupIdsNeedingOutreach.push(existingStartup.id);
      } else {
        // ── CREATE new startup ───────────────────────────────────
        let slug = createSlug(company.name);
        let slugSuffix = 1;
        // Ensure unique slug
        while (await prisma.startup.findUnique({ where: { slug } })) {
          slug = `${createSlug(company.name)}-${slugSuffix}`;
          slugSuffix++;
        }

        const domain = getCanonicalCompanyDomain(company.name) || null;
        const website = domain ? `https://${domain}` : null;

        const startup = await prisma.startup.create({
          data: {
            name: company.name,
            slug,
            city,
            domain,
            website,
            logoUrl: company.logoUrl || null,
            dataSource: "crawler",
            latitude: null,
            longitude: null,
            activeJobCount,
            outreachName,
          },
        });

        result.startupsCreated++;
        newStartupIds.push(startup.id);
        startupIdsNeedingOutreach.push(startup.id);
      }
    } catch (err: any) {
      console.error(`[Startup Radar Enrichment] Error processing "${company.name}": ${err.message}`);
      result.errors++;
      // Non-fatal: continue with remaining companies
    }
  }

  result.activeJobCountsUpdated = result.startupsCreated + result.startupsUpdated;

  // Register every new startup for async company-level location enrichment.
  // Companies with an existing verified location are left untouched.
  if (newStartupIds.length > 0) {
    try {
      const queued = await ensurePendingEnrichment(newStartupIds);
      result.enrichmentQueued = queued.length;
    } catch (err: any) {
      console.warn(`[Startup Radar Enrichment] Failed registering enrichment: ${err.message}`);
    }
  }

  // ── Step 6b: Queue company email discovery (ENQUEUE ONLY) ──────────
  // Runs for every startup-eligible company in the batch, not just new ones —
  // an existing startup may have gained a resolvable domain, and its cooldown
  // may have expired. The helper itself does two indexed queries for the whole
  // batch, re-checks startup qualification server-side, honours the DB cooldown
  // ledger, and returns without throwing. It NEVER calls a provider and never
  // waits on Docker, so job persistence stays exactly as fast as before.
  if (startupIdsNeedingOutreach.length > 0) {
    try {
      const outreach = await enqueueOutreachForStartupIds(startupIdsNeedingOutreach);
      if (outreach.enqueued > 0) {
        console.log(
          `[Startup Radar Enrichment] Email discovery queued for ${outreach.enqueued}/${outreach.qualified} qualified startups ` +
            `(${outreach.onCooldown} on cooldown, ${outreach.rejected} not qualified)`
        );
      }
    } catch (err: any) {
      // Non-fatal by contract; this helper should not throw, but a crawl must
      // never fail because of an optional outreach side-effect.
      console.warn(`[Startup Radar Enrichment] Email discovery enqueue skipped: ${err.message}`);
    }
  }

  // ── Step 7: Invalidate Startup Radar cache ONCE ───────────────────
  // Reached ONLY when a startup row was created or a dataset-visible field
  // (activeJobCount/logoUrl) actually changed — the update path no-ops
  // unchanged rows, and callers (persistPortalJobs / pipeline) never invoke
  // this sync when a crawl produced zero inserts/updates. So a re-crawl that
  // changes nothing cannot invalidate, and each changed batch invalidates
  // exactly once — no invalidation storm.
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
    `${result.enrichmentQueued} queued for location enrichment, ${result.errors} errors, ` +
    `cache=${result.cacheInvalidated ? "invalidated" : "unchanged"}`
  );

  return result;
}
