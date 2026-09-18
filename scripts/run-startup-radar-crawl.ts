#!/usr/bin/env ts-node
/**
 * Startup Radar — Delhi NCR Discovery Crawler
 *
 * Production-grade orchestrator that reuses existing crawler infrastructure
 * to discover Delhi NCR startups for the Startup Radar feature.
 *
 * Architecture:
 *   1. Run JobSpy crawler with Delhi NCR-specific search configs
 *   2. Persist jobs through the existing normalization/dedup pipeline
 *   3. Discover unique Delhi NCR companies from ingested jobs
 *   4. Filter out non-startup entities (banks, govt, IT services, etc.)
 *   5. Create/update Startup records — coordinates stay NULL. A job's city
 *      text is NEVER geocoded into a company coordinate.
 *   6. Register new startups for async company-level location enrichment
 *   7. Refresh activeJobCount for all startups
 *   8. Invalidate Startup Radar cache
 *
 * Usage:
 *   npx tsx scripts/run-startup-radar-crawl.ts                    # full run (dry-run by default)
 *   npx tsx scripts/run-startup-radar-crawl.ts --write            # write to DB
 *   npx tsx scripts/run-startup-radar-crawl.ts --config scripts/jobspy_startup_config.json
 *   npx tsx scripts/run-startup-radar-crawl.ts --sources jobspy    # only JobSpy
 *   npx tsx scripts/run-startup-radar-crawl.ts --sources playwright  # only Playwright
 */

import { spawnSync } from "child_process";
import fs from "fs";
import path from "path";
import { prisma } from "../src/lib/prisma";
import { normalizeCompanyName } from "../src/lib/startup-radar/company-normalizer";
import {
  classifyCompany,
  classifyCompanies,
  getClassificationStats,
  clearClassificationCache,
} from "../src/lib/startup-radar/company-classifier";
import { getActiveJobWhereClause } from "../src/lib/job-freshness";
import { persistPortalJobs } from "../src/lib/portal-jobs-persist";
import { invalidateStartupRadarCache } from "../src/lib/startup-radar/cache";
import { ensurePendingEnrichment } from "../src/lib/startup-radar/location-registry";

// ── CLI Arguments ─────────────────────────────────────────────────────────

const args = process.argv.slice(2);
const isDryRun = !args.includes("--write") && !args.includes("--no-dry-run");
// NOTE: geocoding no longer happens at crawl time. Coordinates come ONLY from
// company-level location enrichment (scripts/backfill-startup-locations.ts).
const sources = getArgValue("--sources", "jobspy") as string; // "jobspy" | "playwright" | "both"
const configFile = getArgValue("--config", "scripts/jobspy_startup_config.json");
// Set when the JobSpy config phase persists real job mutations via
// persistPortalJobs — triggers ONE centralized jobs-cache invalidation.
let jobspyConfigPersisted = false;
// Set when the Playwright phase persists real job mutations (metrics-level),
// contributing to the SAME single end-of-run invalidation.
let playwrightJobsMutated = false;

function getArgValue(argName: string, defaultValue: string): string {
  const index = args.findIndex((a) => a.startsWith(argName));
  if (index !== -1) {
    if (args[index].includes("=")) return args[index].split("=")[1];
    return args[index + 1] || defaultValue;
  }
  return defaultValue;
}

// ── Delhi NCR Configuration ───────────────────────────────────────────────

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

function isDelhiNcrLocation(location: string | null | undefined): boolean {
  if (!location) return false;
  const lower = location.toLowerCase();
  return DELHI_NCR_KEYWORDS.some((k) => lower.includes(k));
}

// ── Helpers ───────────────────────────────────────────────────────────────

function createSlug(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 100);
}

function inferCity(locations: string[]): string | null {
  for (const loc of locations) {
    const lower = loc.toLowerCase();
    if (lower.includes("gurgaon") || lower.includes("gurugram")) return "Gurugram";
    if (lower.includes("noida")) return "Noida";
    if (lower.includes("faridabad")) return "Faridabad";
    if (lower.includes("ghaziabad")) return "Ghaziabad";
    if (lower.includes("greater noida")) return "Noida";
    if (lower.includes("new delhi")) return "Delhi";
    if (lower.includes("delhi")) return "Delhi";
  }
  return "Delhi NCR";
}

// ── Phase 1: JobSpy Crawl ────────────────────────────────────────────────

interface SearchConfig {
  keywords: string;
  location: string;
  results_wanted: number;
  sites: string;
}

interface CrawlStats {
  totalFetched: number;
  accepted: number;
  rejected: number;
  duplicates: number;
  newRecords: number;
  errors: string[];
}

async function runJobSpyCrawl(): Promise<CrawlStats> {
  console.log("\n═══════════════════════════════════════════════════════════════");
  console.log("  PHASE 1: JobSpy Delhi NCR Crawl");
  console.log("═══════════════════════════════════════════════════════════════\n");

  if (!fs.existsSync(configFile)) {
    console.error(`[Error] Config file not found: ${configFile}`);
    process.exit(1);
  }

  const configData = JSON.parse(fs.readFileSync(configFile, "utf-8"));
  const configurations: SearchConfig[] = configData.search_configurations || [];
  console.log(`[Config] Loaded ${configurations.length} search configurations from ${path.basename(configFile)}`);

  const pythonPath = path.join(process.cwd(), ".venv-jobspy", "Scripts", "python.exe");
  const pythonScript = path.join(process.cwd(), "scripts", "jobspy_crawler.py");
  const tempOutputFile = path.join(process.cwd(), "scripts", "jobspy_bulk_output.json");

  if (!fs.existsSync(pythonPath)) {
    console.error(`[Error] Python venv not found at ${pythonPath}`);
    process.exit(1);
  }

  const stats: CrawlStats = {
    totalFetched: 0,
    accepted: 0,
    rejected: 0,
    duplicates: 0,
    newRecords: 0,
    errors: [],
  };

  for (let i = 0; i < configurations.length; i++) {
    const config = configurations[i];

    if (i > 0) {
      await new Promise((r) => setTimeout(r, 1500)); // Rate limit
    }

    console.log(`\n--- Configuration [${i + 1}/${configurations.length}] ---`);
    console.log(`Keywords: "${config.keywords}" | Location: "${config.location}" | Sites: ${config.sites}`);

    const spawnRes = spawnSync(
      pythonPath,
      [
        pythonScript,
        "--keywords", config.keywords,
        "--location", config.location,
        "--results-wanted", String(config.results_wanted),
        "--sites", config.sites,
        "--output", tempOutputFile,
      ],
      { stdio: "inherit" }
    );

    if (spawnRes.status !== 0) {
      stats.errors.push(`Config ${i + 1} failed with status ${spawnRes.status}`);
      continue;
    }

    if (!fs.existsSync(tempOutputFile)) {
      stats.errors.push(`Config ${i + 1}: output file not found`);
      continue;
    }

    try {
      const fileData = JSON.parse(fs.readFileSync(tempOutputFile, "utf-8"));
      const metadata = fileData.metadata || {};
      const jobs = fileData.jobs || [];

      stats.totalFetched += metadata.total_raw_fetched || 0;
      stats.accepted += jobs.length;

      if (!isDryRun && jobs.length > 0) {
        const mappedJobs = jobs.map((raw: any) => ({
          title: raw.title,
          company: raw.company,
          location: raw.location,
          source: raw.site || "indeed",
          sourceId: raw.id ? String(raw.id) : null,
          applyUrl: raw.job_url_direct || raw.job_url,
          sourceUrl: raw.job_url,
          postedAtDate: raw.date_posted ? new Date(raw.date_posted) : null,
          description: raw.description,
          skills: raw.skills,
          isRemote: !!raw.is_remote,
          jobType: raw.job_type,
        }));

        try {
          const metrics = await persistPortalJobs(mappedJobs);
          stats.newRecords += metrics.jobsInserted;
          stats.duplicates += metrics.duplicatesSkipped + metrics.jobsSkippedKnown;
          if (
            metrics.jobsInserted > 0 ||
            metrics.jobsUpdated > 0 ||
            metrics.expiredJobsDeactivated > 0
          ) {
            jobspyConfigPersisted = true;
          }
        } catch (persistErr: any) {
          console.warn(`[Crawl Warning] Persistence error: ${persistErr.message}`);
        }
      }
    } catch (err: any) {
      stats.errors.push(`Config ${i + 1}: parse error: ${err.message}`);
    } finally {
      try { fs.unlinkSync(tempOutputFile); } catch {}
    }
  }

  return stats;
}

// ── Phase 2: Playwright Crawl ────────────────────────────────────────────

async function runPlaywrightCrawl(): Promise<CrawlStats> {
  console.log("\n═══════════════════════════════════════════════════════════════");
  console.log("  PHASE 1b: Playwright Delhi NCR Crawl");
  console.log("═══════════════════════════════════════════════════════════════\n");

  const { crawlPlaywrightJobs } = await import("../src/lib/playwright-crawler");
  const { persistPlaywrightJobs } = await import("../src/lib/playwright-crawler/persistence-bridge");

  const stats: CrawlStats = {
    totalFetched: 0,
    accepted: 0,
    rejected: 0,
    duplicates: 0,
    newRecords: 0,
    errors: [],
  };

  const delhiQueries = [
    { query: "software engineer", location: "Delhi NCR" },
    { query: "frontend developer", location: "Delhi NCR" },
    { query: "full stack developer", location: "Delhi NCR" },
    { query: "data analyst", location: "Delhi NCR" },
    { query: "product manager", location: "Delhi NCR" },
  ];

  for (const q of delhiQueries) {
    try {
      console.log(`\n[Playwright] Crawling: "${q.query}" in "${q.location}"`);
      const result = await crawlPlaywrightJobs({
        query: q.query,
        location: q.location,
        country: "IN",
        maxPages: 3,
      });

      stats.totalFetched += result.deduplicatedJobs.length;
      stats.accepted += result.deduplicatedJobs.length;

      if (!isDryRun && result.deduplicatedJobs.length > 0) {
        console.log(`[Playwright] Persisting ${result.deduplicatedJobs.length} jobs...`);
        // invalidateCache=false: this script defers cache invalidation to ONE
        // aggregate call at the end of the run (see main), so multiple phases
        // cannot multiply the jobs-version bumps.
        const metrics = await persistPlaywrightJobs(result.deduplicatedJobs, [], undefined, false);
        stats.newRecords += metrics.jobsInserted;
        stats.duplicates += metrics.duplicatesSkipped + metrics.jobsSkippedKnown;
        if (
          metrics.jobsInserted > 0 ||
          metrics.jobsUpdated > 0 ||
          metrics.expiredJobsDeactivated > 0
        ) {
          playwrightJobsMutated = true;
        }
      }

      // Rate limit between queries
      await new Promise((r) => setTimeout(r, 2000));
    } catch (err: any) {
      stats.errors.push(`Playwright query "${q.query}": ${err.message}`);
    }
  }

  return stats;
}

// ── Phase 3: Discover Delhi NCR Companies ─────────────────────────────────

interface DiscoveredCompany {
  name: string;
  normalizedName: string;
  logoUrl?: string | null;
  jobCount: number;
  locations: string[];
  sources: string[];
}

async function discoverDelhiNcrCompanies(): Promise<DiscoveredCompany[]> {
  console.log("\n═══════════════════════════════════════════════════════════════");
  console.log("  PHASE 2: Discover Delhi NCR Companies from Existing Jobs");
  console.log("═══════════════════════════════════════════════════════════════\n");

  const activeJobs = await prisma.job.findMany({
    where: getActiveJobWhereClause(),
    select: {
      company: true,
      companyLogo: true,
      location: true,
      city: true,
      source: true,
      normalizedCompany: true,
    },
  });

  console.log(`[Discovery] Scanned ${activeJobs.length} active jobs`);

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
      if (!existing.logoUrl && validLogo) existing.logoUrl = validLogo;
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

  const companies = Array.from(companyMap.values());
  console.log(`[Discovery] Found ${companies.length} unique Delhi NCR companies`);
  return companies;
}

// ── Phase 4: Classify & Filter ───────────────────────────────────────────

function filterStartupCompanies(
  companies: DiscoveredCompany[]
): { startups: DiscoveredCompany[]; excluded: DiscoveredCompany[] } {
  console.log("\n═══════════════════════════════════════════════════════════════");
  console.log("  PHASE 3: Classify Companies (Startup vs Non-Startup)");
  console.log("═══════════════════════════════════════════════════════════════\n");

  clearClassificationCache();

  const startups: DiscoveredCompany[] = [];
  const excluded: DiscoveredCompany[] = [];

  for (const company of companies) {
    const classification = classifyCompany(company.name);
    if (classification.isStartup) {
      startups.push(company);
    } else {
      excluded.push(company);
    }
  }

  const allClassifications = classifyCompanies(companies.map((c) => c.name));
  const stats = getClassificationStats(allClassifications);

  console.log(`[Classification] Total: ${stats.total}`);
  console.log(`[Classification] Startups: ${stats.startups}`);
  console.log(`[Classification] Excluded: ${stats.excluded}`);
  console.log(`[Classification] Confidence: high=${stats.byConfidence.high}, medium=${stats.byConfidence.medium}, low=${stats.byConfidence.low}`);

  if (excluded.length > 0) {
    console.log(`\n[Classification] Excluded companies (first 20):`);
    for (const c of excluded.slice(0, 20)) {
      const classification = classifyCompany(c.name);
      console.log(`  ✗ ${c.name} (${classification.reason})`);
    }
  }

  return { startups, excluded };
}

// ── Phase 5: Create/Update Startup Records ────────────────────────────────

async function upsertStartupRecords(
  companies: DiscoveredCompany[],
  dryRun: boolean
): Promise<{ created: number; updated: number; enrichmentQueued: number; errors: number }> {
  const newStartupIds: string[] = [];
  console.log("\n═══════════════════════════════════════════════════════════════");
  console.log("  PHASE 4: Create/Update Startup Records");
  console.log("═══════════════════════════════════════════════════════════════\n");

  let created = 0;
  let updated = 0;
  let enrichmentQueued = 0;
  let errors = 0;

  // Move the query OUTSIDE the loop to prevent N+1 queries
  const allStartups = await prisma.startup.findMany({
    select: { id: true, name: true, latitude: true, longitude: true, activeJobCount: true, logoUrl: true },
  });

  for (const company of companies) {
    try {
      const existing = allStartups.find((s) => {
        const sn = normalizeCompanyName(s.name);
        return sn === company.normalizedName;
      });

      if (existing) {
        // Update activeJobCount and logo if missing (coordinates are handled
        // exclusively by the location registry — never updated from jobs here).
        const needsUpdate = existing.activeJobCount !== company.jobCount || (company.logoUrl && !existing.logoUrl);

        if (needsUpdate) {
          if (!dryRun) {
            const updateData: any = { activeJobCount: company.jobCount };
            if (company.logoUrl && !existing.logoUrl) updateData.logoUrl = company.logoUrl;
            await prisma.startup.update({
              where: { id: existing.id },
              data: updateData,
            });
          }
          updated++;
        }
        continue;
      }

      // Create new startup
      const city = inferCity(company.locations) || "Delhi NCR";
      const baseSlug = createSlug(company.name);
      let slug = baseSlug;
      let slugSuffix = 1;

      if (!dryRun) {
        while (await prisma.startup.findUnique({ where: { slug } })) {
          slug = `${baseSlug}-${slugSuffix}`;
          slugSuffix++;
        }
      }

      if (!dryRun) {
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
        // No geocoding: the job's city must never become the company location.
        // The startup stays coordinate-less until location enrichment verifies
        // an actual office address from the company's own website.
        newStartupIds.push(startup.id);
      }

      created++;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error(`[Error] "${company.name}": ${msg}`);
      errors++;
    }
  }

  if (!dryRun && newStartupIds.length > 0) {
    try {
      enrichmentQueued = (await ensurePendingEnrichment(newStartupIds)).length;
      console.log(`[Upsert] Registered ${enrichmentQueued} new startups for location enrichment`);
    } catch (err: any) {
      console.warn(`[Upsert] Failed registering location enrichment: ${err.message}`);
    }
  }

  return { created, updated, enrichmentQueued, errors };
}

// ── Phase 6: Refresh Active Job Counts ────────────────────────────────────

async function refreshActiveJobCounts(): Promise<number> {
  console.log("\n═══════════════════════════════════════════════════════════════");
  console.log("  PHASE 5: Refresh activeJobCount for All Startups");
  console.log("═══════════════════════════════════════════════════════════════\n");

  const activeJobClause = getActiveJobWhereClause();

  const activeJobs = await prisma.job.findMany({
    where: activeJobClause,
    select: { normalizedCompany: true },
  });

  const jobCountByCompany = new Map<string, number>();
  for (const job of activeJobs) {
    const key = normalizeCompanyName(job.normalizedCompany);
    if (key) {
      jobCountByCompany.set(key, (jobCountByCompany.get(key) || 0) + 1);
    }
  }

  console.log(`[Refresh] ${activeJobs.length} active jobs across ${jobCountByCompany.size} unique companies`);

  let updated = 0;
  let offset = 0;
  const BATCH = 500;
  // Apply updates in bounded non-interactive transactions instead of one
  // round trip per startup — same final counts, ~100x fewer DB round trips.
  // The array form of $transaction sends all statements in ONE round trip
  // (no 5s interactive-transaction timeout), so slow connections cannot
  // abort the batch mid-way.
  const UPDATE_TX_BATCH = 50;

  while (true) {
    const startups = await prisma.startup.findMany({
      take: BATCH,
      skip: offset,
      select: { id: true, name: true },
    });

    if (startups.length === 0) break;

    for (let i = 0; i < startups.length; i += UPDATE_TX_BATCH) {
      const chunk = startups.slice(i, i + UPDATE_TX_BATCH);
      const updates = chunk.map((startup) => {
        const nc = normalizeCompanyName(startup.name);
        const count = jobCountByCompany.get(nc) || 0;
        return prisma.startup.update({
          where: { id: startup.id },
          data: { activeJobCount: count },
        });
      });
      await prisma.$transaction(updates, { timeout: 30_000 });
      updated += updates.length;
    }

    offset += startups.length;
    if (offset % 500 === 0) {
      console.log(`  ...processed ${updated} startups`);
    }
  }

  console.log(`[Refresh] Updated ${updated} startups`);
  return updated;
}

// ── Phase 7: Invalidate Cache ─────────────────────────────────────────────

async function invalidateCache(): Promise<void> {
  console.log("\n═══════════════════════════════════════════════════════════════");
  console.log("  PHASE 6: Invalidate Startup Radar Cache");
  console.log("═══════════════════════════════════════════════════════════════\n");

  await invalidateStartupRadarCache();
  console.log("[Cache] Startup Radar cache invalidated");
}

// ── Main ──────────────────────────────────────────────────────────────────

async function main() {
  const startTime = Date.now();

  console.log("═══════════════════════════════════════════════════════════════");
  console.log("  GOHYRED STARTUP RADAR — DELHI NCR DISCOVERY CRAWLER");
  console.log("═══════════════════════════════════════════════════════════════");
  console.log(`  Mode: ${isDryRun ? "DRY-RUN (no DB writes)" : "PRODUCTION (DB writes enabled)"}`);
  console.log(`  Sources: ${sources}`);
  console.log(`  Geocoding: NOT RUN AT CRAWL TIME (company-level location enrichment only)`);
  console.log(`  Config: ${configFile}`);
  console.log("═══════════════════════════════════════════════════════════════\n");

  // Validate DB connection
  if (!isDryRun) {
    try {
      await prisma.$queryRaw`SELECT 1`;
      console.log("[DB] Connection successful");
    } catch (err: any) {
      console.error(`[DB] Connection failed: ${err.message}`);
      process.exit(1);
    }
  }

  // Phase 1: Crawl
  let crawlStats: CrawlStats = {
    totalFetched: 0,
    accepted: 0,
    rejected: 0,
    duplicates: 0,
    newRecords: 0,
    errors: [],
  };

  if (sources === "jobspy" || sources === "both") {
    const jobspyStats = await runJobSpyCrawl();
    crawlStats.totalFetched += jobspyStats.totalFetched;
    crawlStats.accepted += jobspyStats.accepted;
    crawlStats.errors.push(...jobspyStats.errors);
  }

  if (sources === "playwright" || sources === "both") {
    const playwrightStats = await runPlaywrightCrawl();
    crawlStats.totalFetched += playwrightStats.totalFetched;
    crawlStats.accepted += playwrightStats.accepted;
    crawlStats.newRecords += playwrightStats.newRecords;
    crawlStats.duplicates += playwrightStats.duplicates;
    crawlStats.errors.push(...playwrightStats.errors);
  }

  // Phase 2: Discover companies
  const allCompanies = await discoverDelhiNcrCompanies();

  // Phase 3: Classify
  const { startups, excluded } = filterStartupCompanies(allCompanies);

  // Phase 4: Upsert startup records
  const upsertResult = await upsertStartupRecords(startups, isDryRun);

  // Phase 5: Refresh active job counts
  let refreshCount = 0;
  if (!isDryRun) {
    refreshCount = await refreshActiveJobCounts();
  }

  // Phase 6: Invalidate cache
  if (!isDryRun) {
    await invalidateCache();
  }

  // The JobSpy config phase persists through persistPortalJobs (bypassing the
  // portal crawler) and the Playwright phase defers its own invalidation to this
  // aggregate, so the ENTIRE script run issues exactly ONE jobs-version bump no
  // matter how many phases persisted jobs.
  if (!isDryRun && (jobspyConfigPersisted || playwrightJobsMutated)) {
    try {
      const { invalidateJobsCacheAfterMutation } = await import("../src/lib/jobs-cache");
      await invalidateJobsCacheAfterMutation({ portals: true });
      console.log("[Cache] Jobs cache invalidated (Startup Radar crawl phases persisted jobs)");
    } catch (invErr: any) {
      console.warn(`[Cache] Jobs cache invalidation failed:`, invErr?.message);
    }
  }

  // ── Final Report ──────────────────────────────────────────────────────

  const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);

  console.log("\n═══════════════════════════════════════════════════════════════");
  console.log("  STARTUP RADAR DISCOVERY — FINAL REPORT");
  console.log("═══════════════════════════════════════════════════════════════");
  console.log(`  Mode:                ${isDryRun ? "DRY-RUN" : "PRODUCTION"}`);
  console.log(`  Time:                ${elapsed}s`);
  console.log(`  ───────────────────────────────────────────────────────────`);
  console.log(`  Crawl Phase:`);
  console.log(`    Raw jobs fetched:  ${crawlStats.totalFetched}`);
  console.log(`    Accepted:          ${crawlStats.accepted}`);
  console.log(`    Errors:            ${crawlStats.errors.length}`);
  console.log(`  ───────────────────────────────────────────────────────────`);
  console.log(`  Discovery Phase:`);
  console.log(`    Total Delhi NCR companies:  ${allCompanies.length}`);
  console.log(`    Startup-eligible:           ${startups.length}`);
  console.log(`    Excluded (non-startup):     ${excluded.length}`);
  console.log(`  ───────────────────────────────────────────────────────────`);
  console.log(`  Database Phase:`);
  console.log(`    Startups created:   ${upsertResult.created}`);
  console.log(`    Startups updated:   ${upsertResult.updated}`);
  console.log(`    Queued for enrichment: ${upsertResult.enrichmentQueued}`);
  console.log(`    Errors:             ${upsertResult.errors}`);
  console.log(`    Active counts refreshed: ${refreshCount}`);
  console.log(`  ───────────────────────────────────────────────────────────`);
  console.log(`  Cache:`);
  console.log(`    Invalidated:        ${!isDryRun ? "YES" : "NO (dry-run)"}`);
  console.log(`═══════════════════════════════════════════════════════════════\n`);

  if (crawlStats.errors.length > 0) {
    console.log("[Errors]:");
    for (const err of crawlStats.errors) {
      console.log(`  ✗ ${err}`);
    }
  }
}

main().catch((err) => {
  console.error("[FATAL]:", err);
  process.exit(1);
});
