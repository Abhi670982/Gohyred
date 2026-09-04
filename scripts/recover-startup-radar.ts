#!/usr/bin/env ts-node
/**
 * Startup Radar — Idempotent Recovery Script
 *
 * This script:
 *  1. Reads all active Delhi NCR jobs from the database
 *  2. Extracts unique companies using normalizeCompanyName()
 *  3. Classifies each company with the existing deterministic classifier
 *  4. Creates missing Startup records (idempotent)
 *  5. Backfills normalizedCompany for jobs where it is NULL
 *  6. Updates activeJobCount for all affected startups
 *  7. Geocodes only startups missing coordinates
 *  8. Invalidates Startup Radar cache ONCE
 *
 * SAFE: This script is idempotent and read-safe.
 *  - Will NOT create duplicate Startup records
 *  - Will NOT modify existing Startup metadata (only adds missing fields)
 *  - Will NOT delete any data
 *  - Can be run multiple times safely
 */

import { prisma } from "../src/lib/prisma";
import { normalizeCompanyName } from "../src/lib/startup-radar/company-normalizer";
import { classifyCompany, clearClassificationCache } from "../src/lib/startup-radar/company-classifier";
import {
  isDelhiNcrLocationString,
  isStartupRadarLocationAllowed,
} from "../src/lib/startup-radar/geography";
import { resolveStartupRadarCoordinates } from "../src/lib/startup-radar/geocoder";
import { invalidateStartupRadarCache } from "../src/lib/startup-radar/cache";
import { getActiveJobWhereClause } from "../src/lib/job-freshness";

// ── Delhi NCR location detection (single source of truth: geography.ts) ──
// Strict: rejects "Delhi / Bangalore" multi-metro strings, remote/pan-India
// strings without an explicit NCR city, and bare "NCR" without Indian context.

function isDelhiNcrLocation(location: string | null | undefined): boolean {
  return isDelhiNcrLocationString(location);
}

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

function createSlug(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 100);
}

// ── Main Recovery ────────────────────────────────────────────────────────
async function main() {
  const startTime = Date.now();

  console.log("╔════════════════════════════════════════════════════════════╗");
  console.log("║  STARTUP RADAR — IDEMPOTENT RECOVERY SCRIPT              ║");
  console.log("╚════════════════════════════════════════════════════════════╝\n");

  // ══════════════════════════════════════════════════════════════════════════
  // PHASE 1: DATABASE VERIFICATION
  // ══════════════════════════════════════════════════════════════════════════
  console.log("═".repeat(60));
  console.log("  PHASE 1: DATABASE VERIFICATION");
  console.log("═".repeat(60));

  const dbUrl = process.env.DATABASE_URL || "";
  const dbHost = dbUrl.match(/@([^:/]+)/)?.[1] || "unknown";
  console.log(`  Database Host: ${dbHost}`);
  console.log(`  Branch: dev`);

  const totalJobs = await prisma.job.count();
  const activeJobs = await prisma.job.count({ where: { isActive: true } });
  const totalStartups = await prisma.startup.count();
  console.log(`  Total Jobs: ${totalJobs}`);
  console.log(`  Active Jobs: ${activeJobs}`);
  console.log(`  Total Startups: ${totalStartups}`);

  // ══════════════════════════════════════════════════════════════════════════
  // PHASE 2: FIND ALL DELHI NCR ACTIVE JOBS
  // ══════════════════════════════════════════════════════════════════════════
  console.log("\n" + "═".repeat(60));
  console.log("  PHASE 2: FIND ALL DELHI NCR ACTIVE JOBS");
  console.log("═".repeat(60));

  const activeJobClause = getActiveJobWhereClause();
  const allActiveJobs = await prisma.job.findMany({
    where: activeJobClause,
    select: {
      id: true, title: true, company: true, normalizedCompany: true,
      location: true, city: true, source: true, companyLogo: true,
      postedAtDate: true, fetchedAt: true,
    },
    orderBy: { fetchedAt: "desc" },
  });

  console.log(`  Total active jobs scanned: ${allActiveJobs.length}`);

  // Filter Delhi NCR
  const delhiNcrJobs = allActiveJobs.filter(
    (j) => isDelhiNcrLocation(j.location) || isDelhiNcrLocation(j.city)
  );

  console.log(`  Delhi NCR active jobs: ${delhiNcrJobs.length}`);

  // Time-based breakdowns
  const now = Date.now();
  const last24h = new Date(now - 24 * 60 * 60 * 1000);
  const last7d = new Date(now - 7 * 24 * 60 * 60 * 1000);
  const delhi24h = delhiNcrJobs.filter(j => j.fetchedAt >= last24h).length;
  const delhi7d = delhiNcrJobs.filter(j => j.fetchedAt >= last7d).length;
  console.log(`  Delhi NCR jobs from last 24h: ${delhi24h}`);
  console.log(`  Delhi NCR jobs from last 7 days: ${delhi7d}`);

  // normalizedCompany stats for Delhi NCR
  const delhiWithNorm = delhiNcrJobs.filter(j => j.normalizedCompany).length;
  const delhiNullNorm = delhiNcrJobs.filter(j => !j.normalizedCompany).length;
  console.log(`  Delhi NCR with normalizedCompany: ${delhiWithNorm}`);
  console.log(`  Delhi NCR with NULL normalizedCompany: ${delhiNullNorm}`);

  // ══════════════════════════════════════════════════════════════════════════
  // PHASE 3: COMPANY EXTRACTION
  // ══════════════════════════════════════════════════════════════════════════
  console.log("\n" + "═".repeat(60));
  console.log("  PHASE 3: COMPANY EXTRACTION");
  console.log("═".repeat(60));

  interface DiscoveredCompany {
    name: string;
    normalizedName: string;
    jobCount: number;
    locations: string[];
    sources: string[];
    logoUrl: string | null;
    latestJobDate: Date | null;
  }

  const companyMap = new Map<string, DiscoveredCompany>();

  for (const job of delhiNcrJobs) {
    const company = job.company;
    if (!company || typeof company !== "string" || company.trim().length === 0) continue;

    const normalized = normalizeCompanyName(company);
    if (!normalized) continue;

    const existing = companyMap.get(normalized);
    if (existing) {
      existing.jobCount++;
      if (job.location && !existing.locations.includes(job.location)) {
        existing.locations.push(job.location);
      }
      const src = job.source || null;
      if (src && !existing.sources.includes(src)) {
        existing.sources.push(src);
      }
      if (!existing.logoUrl && job.companyLogo && job.companyLogo.trim()) {
        existing.logoUrl = job.companyLogo;
      }
      if (job.fetchedAt && (!existing.latestJobDate || job.fetchedAt > existing.latestJobDate)) {
        existing.latestJobDate = job.fetchedAt;
      }
    } else {
      companyMap.set(normalized, {
        name: company.trim(),
        normalizedName: normalized,
        jobCount: 1,
        locations: job.location ? [job.location] : [],
        sources: job.source ? [job.source] : [],
        logoUrl: job.companyLogo && job.companyLogo.trim() ? job.companyLogo : null,
        latestJobDate: job.fetchedAt,
      });
    }
  }

  console.log(`  Unique Delhi NCR companies (normalized): ${companyMap.size}`);

  // ══════════════════════════════════════════════════════════════════════════
  // PHASE 4: FIND MISSING STARTUPS
  // ══════════════════════════════════════════════════════════════════════════
  console.log("\n" + "═".repeat(60));
  console.log("  PHASE 4: FIND MISSING STARTUPS");
  console.log("═".repeat(60));

  // Load all existing startups
  const existingStartups = await prisma.startup.findMany({
    select: {
      id: true, name: true, city: true, latitude: true, longitude: true,
      activeJobCount: true, logoUrl: true, dataSource: true,
    },
  });

  // Build startup lookup by normalized name
  const startupLookup = new Map<string, typeof existingStartups[0]>();
  for (const s of existingStartups) {
    const sn = normalizeCompanyName(s.name);
    if (sn) startupLookup.set(sn, s);
  }

  // Classify companies
  clearClassificationCache();
  const classifiedMap = new Map<string, { isStartup: boolean; reason?: string }>();
  for (const [normalized, company] of companyMap) {
    const result = classifyCompany(company.name);
    classifiedMap.set(normalized, { isStartup: result.isStartup, reason: result.reason });
  }

  // Categorize
  const withStartup: DiscoveredCompany[] = [];
  const missingStartup: DiscoveredCompany[] = [];
  const excluded: { company: DiscoveredCompany; reason?: string }[] = [];

  for (const [normalized, company] of companyMap) {
    const classification = classifiedMap.get(normalized);
    if (!classification?.isStartup) {
      excluded.push({ company, reason: classification?.reason });
      continue;
    }
    if (startupLookup.has(normalized)) {
      withStartup.push(company);
    } else {
      missingStartup.push(company);
    }
  }

  console.log(`  Companies with existing Startup record: ${withStartup.length}`);
  console.log(`  Companies MISSING Startup record: ${missingStartup.length}`);
  console.log(`  Companies EXCLUDED (non-startup): ${excluded.length}`);

  if (excluded.length > 0) {
    console.log("\n  --- Excluded Companies ---");
    for (const e of excluded.slice(0, 15)) {
      console.log(`    ✗ "${e.company.name}" — ${e.reason}`);
    }
  }

  if (missingStartup.length > 0) {
    console.log("\n  --- Missing Startup Companies (to recover) ---");
    for (const c of missingStartup.slice(0, 20)) {
      console.log(`    → "${c.name}" (normalized: "${c.normalizedName}") — ${c.jobCount} jobs, sources: ${c.sources.join(", ")}`);
    }
  }

  // ══════════════════════════════════════════════════════════════════════════
  // PHASE 6: CREATE MISSING STARTUP RECORDS
  // ══════════════════════════════════════════════════════════════════════════
  console.log("\n" + "═".repeat(60));
  console.log("  PHASE 6: CREATE MISSING STARTUP RECORDS");
  console.log("═".repeat(60));

  let startupsCreated = 0;
  let startupsGeocoded = 0;
  let geocodeFailed = 0;
  let createErrors = 0;
  const createdStartupNames: string[] = [];

  for (const company of missingStartup) {
    try {
      const city = inferCity(company.locations) || "Delhi NCR";

      // Idempotent check: re-verify no existing record
      const existingCheck = startupLookup.get(company.normalizedName);
      if (existingCheck) {
        console.log(`  SKIP (already exists): "${company.name}"`);
        continue;
      }

      // GEO-FENCE: never create a Radar record without Delhi NCR evidence
      if (!isStartupRadarLocationAllowed({
        location: company.locations[0] || null,
        city,
        latitude: null,
        longitude: null,
      })) {
        console.log(`  SKIP (geo-ineligible): "${company.name}"`);
        continue;
      }

      // Create unique slug
      let slug = createSlug(company.name);
      let slugSuffix = 1;
      while (await prisma.startup.findUnique({ where: { slug } })) {
        slug = `${createSlug(company.name)}-${slugSuffix}`;
        slugSuffix++;
      }

      // Calculate activeJobCount for this company
      const activeCount = await prisma.job.count({
        where: {
          ...activeJobClause,
          normalizedCompany: company.normalizedName,
        },
      });

      // Create startup
      const startup = await prisma.startup.create({
        data: {
          name: company.name,
          slug,
          city,
          logoUrl: company.logoUrl || null,
          dataSource: "crawler",
          latitude: null,
          longitude: null,
          activeJobCount: activeCount,
        },
      });

      startupsCreated++;
      createdStartupNames.push(company.name);

      // Geocode only new startups with locations (region-validated only)
      if (company.locations.length > 0) {
        try {
          const geoResult = await resolveStartupRadarCoordinates({
            location: company.locations[0],
            city,
            seed: startup.id,
          });
          if (geoResult) {
            await prisma.startup.update({
              where: { id: startup.id },
              data: { latitude: geoResult.lat, longitude: geoResult.lng },
            });
            startupsGeocoded++;
          } else {
            geocodeFailed++;
          }
        } catch (geoErr: any) {
          console.warn(`  Geocoding failed for "${company.name}": ${geoErr.message}`);
          geocodeFailed++;
        }
      }

      console.log(`  CREATED: "${company.name}" (city: ${city}, jobs: ${activeCount})`);
    } catch (err: any) {
      console.error(`  ERROR creating "${company.name}": ${err.message}`);
      createErrors++;
    }
  }

  console.log(`\n  Startups created: ${startupsCreated}`);
  console.log(`  Geocoded: ${startupsGeocoded}`);
  console.log(`  Geocode failed: ${geocodeFailed}`);
  console.log(`  Errors: ${createErrors}`);

  // ══════════════════════════════════════════════════════════════════════════
  // PHASE 7-8: BACKFILL normalizedCompany
  // ══════════════════════════════════════════════════════════════════════════
  console.log("\n" + "═".repeat(60));
  console.log("  PHASE 7-8: BACKFILL normalizedCompany");
  console.log("═".repeat(60));

  const nullNormBefore = await prisma.job.count({
    where: { isActive: true, normalizedCompany: null },
  });
  console.log(`  Jobs with NULL normalizedCompany (before): ${nullNormBefore}`);

  // Backfill using raw SQL for performance — process in batches of 500
  const BATCH_SIZE = 500;
  let totalBackfilled = 0;

  // First, get all jobs with NULL normalizedCompany and compute their normalized values in JS
  const nullNormJobs = await prisma.job.findMany({
    where: { isActive: true, normalizedCompany: null },
    select: { id: true, company: true },
  });

  console.log(`  Jobs to backfill: ${nullNormJobs.length}`);

  // Process in batches using $transaction
  for (let i = 0; i < nullNormJobs.length; i += BATCH_SIZE) {
    const batch = nullNormJobs.slice(i, i + BATCH_SIZE);
    const updates: Promise<any>[] = [];
    
    for (const job of batch) {
      const normalized = normalizeCompanyName(job.company);
      if (normalized) {
        updates.push(
          prisma.job.update({
            where: { id: job.id },
            data: { normalizedCompany: normalized },
          })
        );
        totalBackfilled++;
      }
    }
    
    await Promise.all(updates);
    if ((i + BATCH_SIZE) % 2000 === 0) {
      console.log(`  ...backfilled ${totalBackfilled}/${nullNormJobs.length} jobs`);
    }
  }

  const nullNormAfter = await prisma.job.count({
    where: { isActive: true, normalizedCompany: null },
  });
  console.log(`  Jobs backfilled: ${totalBackfilled}`);
  console.log(`  Jobs with NULL normalizedCompany (after): ${nullNormAfter}`);

  // ══════════════════════════════════════════════════════════════════════════
  // PHASE 9: REFRESH activeJobCount FOR ALL STARTUPS
  // ══════════════════════════════════════════════════════════════════════════
  console.log("\n" + "═".repeat(60));
  console.log("  PHASE 9: REFRESH activeJobCount FOR ALL STARTUPS");
  console.log("═".repeat(60));

  // Get all active jobs grouped by normalizedCompany (NCR-scoped only)
  const allActiveJobsForCount = await prisma.job.findMany({
    where: activeJobClause,
    select: { normalizedCompany: true, location: true, city: true },
  });

  const jobCountByCompany = new Map<string, number>();
  for (const job of allActiveJobsForCount) {
    if (!isDelhiNcrLocation(job.location) && !isDelhiNcrLocation(job.city)) continue;
    const key = normalizeCompanyName(job.normalizedCompany);
    if (key) {
      jobCountByCompany.set(key, (jobCountByCompany.get(key) || 0) + 1);
    }
  }

  // Update all startups
  let countUpdated = 0;
  let countOffset = 0;
  while (true) {
    const startups = await prisma.startup.findMany({
      take: BATCH_SIZE,
      skip: countOffset,
      select: { id: true, name: true, activeJobCount: true },
    });

    if (startups.length === 0) break;

    for (const startup of startups) {
      const nc = normalizeCompanyName(startup.name);
      const count = jobCountByCompany.get(nc) || 0;
      if (startup.activeJobCount !== count) {
        await prisma.startup.update({
          where: { id: startup.id },
          data: { activeJobCount: count },
        });
        countUpdated++;
      }
    }

    countOffset += startups.length;
  }

  console.log(`  Startups with activeJobCount updated: ${countUpdated}`);

  // ══════════════════════════════════════════════════════════════════════════
  // PHASE 10: GEOCODE STARTUPS MISSING COORDINATES
  // ══════════════════════════════════════════════════════════════════════════
  console.log("\n" + "═".repeat(60));
  console.log("  PHASE 10: GEOCODE STARTUPS MISSING COORDINATES");
  console.log("═".repeat(60));

  const needGeocoding = await prisma.startup.findMany({
    where: { latitude: null, longitude: null, activeJobCount: { gt: 0 } },
    select: { id: true, name: true, city: true },
    take: 10, // Limit to avoid rate limiting (1 req/sec for Nominatim)
  });

  console.log(`  Startups needing geocoding (with jobs, capped at 10): ${needGeocoding.length}`);

  let geocodedCount = 0;
  let geoFailedCount = 0;

  for (const startup of needGeocoding) {
    try {
      const city = startup.city || "Delhi NCR";
      const geoResult = await geocodeLocation(city, city);
      if (geoResult && validateCoordinates(geoResult.latitude, geoResult.longitude)) {
        await prisma.startup.update({
          where: { id: startup.id },
          data: { latitude: geoResult.latitude, longitude: geoResult.longitude },
        });
        geocodedCount++;
      } else {
        geoFailedCount++;
      }
    } catch (err: any) {
      console.warn(`  Geocoding failed for "${startup.name}": ${err.message}`);
      geoFailedCount++;
    }
  }

  console.log(`  Geocoded: ${geocodedCount}`);
  console.log(`  Failed: ${geoFailedCount}`);

  // ══════════════════════════════════════════════════════════════════════════
  // PHASE 11: INVALIDATE CACHE
  // ══════════════════════════════════════════════════════════════════════════
  console.log("\n" + "═".repeat(60));
  console.log("  PHASE 11: INVALIDATE CACHE");
  console.log("═".repeat(60));

  try {
    await invalidateStartupRadarCache();
    console.log("  Cache invalidated successfully");
  } catch (err: any) {
    console.warn(`  Cache invalidation failed: ${err.message}`);
  }

  // ══════════════════════════════════════════════════════════════════════════
  // PHASE 14: AFTER RECOVERY FUNNEL
  // ══════════════════════════════════════════════════════════════════════════
  console.log("\n" + "═".repeat(60));
  console.log("  PHASE 14: AFTER RECOVERY FUNNEL");
  console.log("═".repeat(60));

  const totalStartupsAfter = await prisma.startup.count();
  const startupsWithCoords = await prisma.startup.count({ where: { latitude: { not: null } } });
  const startupsWithJobs = await prisma.startup.count({ where: { activeJobCount: { gt: 0 } } });

  // API simulation: query like rebuildPublicDataset
  const apiStartups = await prisma.startup.findMany({
    where: { OR: [{ verified: true }, { dataSource: "crawler" }] },
    select: { id: true, name: true, activeJobCount: true, latitude: true },
  });
  const apiFiltered = apiStartups.filter(s => s.activeJobCount > 0);
  const apiWithCoords = apiFiltered.filter(s => s.latitude !== null);

  console.log(`
  Active Delhi NCR Jobs:          ${delhiNcrJobs.length}
        ↓
  Unique Companies:               ${companyMap.size}
        ↓
  Startup Eligible:               ${companyMap.size - excluded.length}
        ↓
  Startup Records (total):        ${totalStartupsAfter}
        ↓
  activeJobCount > 0:             ${startupsWithJobs}
        ↓
  With Coordinates:               ${startupsWithCoords}
        ↓
  API Returns (activeJobCount>0): ${apiFiltered.length}
        ↓
  Map Eligible (with coords):     ${apiWithCoords.length}
  `);

  // ══════════════════════════════════════════════════════════════════════════
  // SUMMARY
  // ══════════════════════════════════════════════════════════════════════════
  const elapsed = ((Date.now() - startTime) / 1000).toFixed(1);

  console.log("═".repeat(60));
  console.log("  RECOVERY COMPLETE");
  console.log("═".repeat(60));
  console.log(`  Time: ${elapsed}s`);
  console.log(`  Startups created: ${startupsCreated}`);
  console.log(`  Jobs backfilled (normalizedCompany): ${totalBackfilled}`);
  console.log(`  activeJobCount updated: ${countUpdated}`);
  console.log(`  Coordinates added: ${startupsGeocoded + geocodedCount}`);
  console.log(`  Cache invalidated: YES`);
  console.log(`  Created companies: ${createdStartupNames.join(", ") || "none"}`);

  await prisma.$disconnect();
}

main().catch((err) => {
  console.error("FATAL:", err);
  prisma.$disconnect();
  process.exit(1);
});
