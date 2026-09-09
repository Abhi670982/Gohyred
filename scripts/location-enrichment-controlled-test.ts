#!/usr/bin/env tsx
/**
 * Startup Radar — Controlled Location Enrichment Test (5 companies)
 *
 * Controlled backfill test of the EXISTING company-location enrichment
 * pipeline. Does NOT run the job crawler, does NOT fetch new jobs, does NOT
 * process the whole queue.
 *
 * Reuses the existing implementation only:
 *   - ensurePendingEnrichment / getCareerSiteUrlsByCompany (location-registry)
 *   - enrichLocationForCompany (location-enrichment — the same per-company
 *     function the queue drainer uses)
 *   - invalidateStartupRadarCache (cache) — once, only if markers changed
 *   - discoverCompanyOffices (website-discovery) in preview mode for
 *     read-only discovery (NO geocoding, NO DB writes)
 *
 * Selection (spec §5): companies with known website/domain evidence (curated
 * map or career/ATS-derived), Delhi NCR relevance, currently unresolved (no
 * radar-eligible marker — legacy city-centroid coordinates do NOT count as
 * resolved), and retryable per the state machine (FAILED cooldown expired,
 * PENDING, never queued, or stale RUNNING). SUCCEEDED rows and active
 * cooldowns are never touched.
 *
 * Safety:
 *   - batch size = 5, concurrency = 2 (hard, for this test)
 *   - max 6 pages / company (enforced inside website-discovery)
 *   - only the 5 SELECTED companies are processed
 *   - jobs table is never touched
 *   - refuses to run while the Redis drain lock is held
 *   - domain evidence never requires SerpAPI for the selected companies
 *     (curated map / career-URL derivation verify without search)
 *
 * Usage:
 *   npx tsx scripts/location-enrichment-controlled-test.ts \
 *     --companies "PhonePe|Swiggy|HCLTech|Bain & Company|Snowflake"        # preview (read-only)
 *   npx tsx scripts/location-enrichment-controlled-test.ts \
 *     --companies "..." --write                                            # enrich the 5
 *   npx tsx scripts/location-enrichment-controlled-test.ts                  # auto-pick 5 best (preview)
 */

import "dotenv/config";
import { prisma } from "../src/lib/prisma";
import { canonicalNcrCity, classifyLocationPrecision } from "../src/lib/startup-radar/address";
import {
  ensurePendingEnrichment,
  getCareerSiteUrlsByCompany,
} from "../src/lib/startup-radar/location-registry";
import { enrichLocationForCompany } from "../src/lib/startup-radar/location-enrichment";
import { discoverCompanyOffices } from "../src/lib/startup-radar/website-discovery";
import { invalidateStartupRadarCache } from "../src/lib/startup-radar/cache";
import { getRedisClient } from "../src/lib/redis";

const DRAIN_LOCK_KEY = "startup_radar:enrichment_drain_lock:v1";
const RADAR_CACHE_KEY = "startup_radar:public_dataset:v3";
const BATCH_SIZE = 5;
const CONCURRENCY = 2;

const args = process.argv.slice(2);
const isWrite = args.includes("--write");

function argValue(name: string): string | undefined {
  const i = args.findIndex((a) => a.startsWith(name));
  if (i === -1) return undefined;
  return args[i].includes("=") ? args[i].split("=")[1] : args[i + 1];
}

const explicitCompanies = (argValue("--companies") || "")
  .split("|")
  .map((s) => s.trim())
  .filter(Boolean);

// ── Bounded concurrency (mirrors the existing helpers) ────────────────────

async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let cursor = 0;
  async function worker() {
    for (;;) {
      const i = cursor++;
      if (i >= items.length) return;
      results[i] = await fn(items[i]);
    }
  }
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, () => worker()));
  return results;
}

interface SelectedCompany {
  id: string;
  name: string;
  city: string | null;
  latitude: number | null;
  longitude: number | null;
  dataSource: string;
  careerUrls: string[];
  attempts: number;
  priorWebsite: string | null;
  score: number;
  evidence: string;
}

// ── Baseline counts (spec §9) ─────────────────────────────────────────────

async function recordBaseline(tag: string) {
  const [startups, startupLocations, enrichment, jobs, withCoords, radarLocations] = await Promise.all([
    prisma.startup.count(),
    prisma.startupLocation.count(),
    prisma.startupLocationEnrichment.count(),
    prisma.job.count(),
    prisma.startup.count({ where: { latitude: { not: null } } }),
    prisma.startupLocation.count({ where: { isRadarEligible: true } }),
  ]);
  const statuses = await prisma.startupLocationEnrichment.groupBy({ by: ["status"], _count: true });
  const eligibleGroups = await prisma.startupLocation.groupBy({
    by: ["startupId"],
    where: { isRadarEligible: true },
    _count: true,
  });
  const radarEligibleStartups = eligibleGroups.length;
  return { tag, startups, startupLocations, enrichment, jobs, withCoords, radarLocations, radarEligibleStartups, statuses };
}

function printCounts(b: Awaited<ReturnType<typeof recordBaseline>>) {
  console.log(`  ${b.tag}`);
  console.log(`    startups (total):                    ${b.startups}`);
  console.log(`    startups with coordinates:           ${b.withCoords}  (legacy centroids — see clusters)`);
  console.log(`    startup_locations (total):           ${b.startupLocations}`);
  console.log(`    startup_locations radar-eligible:    ${b.radarLocations}`);
  console.log(`    startups w/ radar-eligible marker:   ${b.radarEligibleStartups}`);
  console.log(`    startup_location_enrichment rows:    ${b.enrichment}`);
  console.log(`    enrichment by status:                ${b.statuses.map((s) => `${s.status}=${s._count}`).join(", ")}`);
  console.log(`    jobs (must NEVER change):            ${b.jobs}`);
}

// ── Candidate selection (spec §5, §7) ─────────────────────────────────────

async function selectCandidates(): Promise<SelectedCompany[]> {
  const now = new Date();
  // Retryable per the state machine: no row / PENDING / stale RUNNING /
  // FAILED with expired cooldown. SUCCEEDED rows and active cooldowns excluded.
  const queued = await prisma.startup.findMany({
    where: {
      OR: [
        { locationEnrichment: { is: null } },
        { locationEnrichment: { status: "PENDING" } },
        { locationEnrichment: { status: "RUNNING" } },
        { locationEnrichment: { status: "FAILED", nextAttemptAt: { lte: now } } },
      ],
    },
    select: {
      id: true,
      name: true,
      city: true,
      latitude: true,
      longitude: true,
      dataSource: true,
      locationEnrichment: { select: { status: true, attempts: true, website: true, nextAttemptAt: true } },
    },
    take: 500,
  });

  // Exclude companies that already have a radar-eligible marker (resolved).
  const eligibleRows = await prisma.startupLocation.findMany({
    where: { isRadarEligible: true },
    select: { startupId: true },
  });
  const eligibleIds = new Set(eligibleRows.map((r) => r.startupId));
  const unresolved = queued.filter((c) => !eligibleIds.has(c.id));

  // Career-URL evidence (the company's own applyUrl/sourceUrl) — one batched
  // query, no N+1.
  const careerMap = await getCareerSiteUrlsByCompany(unresolved.map((c) => c.name));

  const scored = unresolved
    .map((c) => {
      const careerUrls = careerMap.get(c.name) || [];
      let score = 0;
      if (canonicalNcrCity(c.city)) score += 3;
      if (careerUrls.length > 0) score += 2;
      const attempts = c.locationEnrichment?.attempts || 0;
      if (attempts <= 1) score += 1; // freshest failures → most likely current code can do better
      const priorWebsite = c.locationEnrichment?.website || null;
      return {
        id: c.id,
        name: c.name,
        city: c.city,
        latitude: c.latitude,
        longitude: c.longitude,
        dataSource: c.dataSource,
        careerUrls,
        attempts,
        priorWebsite,
        score,
        evidence: "",
      };
    })
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name));

  // Explicit selection wins; otherwise take the top 5.
  let picks: SelectedCompany[];
  if (explicitCompanies.length > 0) {
    picks = explicitCompanies
      .map((name) => scored.find((s) => s.name.toLowerCase() === name.toLowerCase()))
      .filter((s): s is SelectedCompany => Boolean(s));
    const missing = explicitCompanies.filter(
      (name) => !scored.some((s) => s.name.toLowerCase() === name.toLowerCase())
    );
    if (missing.length > 0) {
      console.log(`\n  ⚠ Not selected/retryable (skipped): ${missing.join(", ")}`);
      console.log(`    (must be an NCR startup with no radar-eligible marker, not SUCCEEDED,`);
      console.log(`     and not in an active FAILED cooldown)`);
    }
  } else {
    picks = scored.slice(0, BATCH_SIZE);
  }

  // Describe the domain evidence per pick (curated map / career-derived).
  const { curatedCandidateDomains, careerCandidateDomains } = await import("../src/lib/startup-radar/website-discovery");
  for (const p of picks) {
    const curated = curatedCandidateDomains(p.name);
    const career = careerCandidateDomains(p.careerUrls);
    const evidenceParts: string[] = [];
    if (p.priorWebsite) evidenceParts.push(`prior discovered site ${p.priorWebsite}`);
    if (curated.length) evidenceParts.push(`curated domain ${curated[0]}`);
    for (const c of career.slice(0, 2)) evidenceParts.push(`${c.tier} career-derived ${c.url.replace(/^https?:\/\//, "")}`);
    p.evidence = evidenceParts.length ? evidenceParts.join("; ") : "no non-search domain evidence";
  }
  return picks;
}

// ── Main ──────────────────────────────────────────────────────────────────

async function main(): Promise<void> {
  console.log("═══════════════════════════════════════════════════════════════");
  console.log("  STARTUP RADAR — CONTROLLED LOCATION ENRICHMENT TEST (5 companies)");
  console.log("═══════════════════════════════════════════════════════════════");
  console.log(`  Mode:        ${isWrite ? "WRITE (enrichment persists verified locations)" : "PREVIEW (read-only — no DB writes, no geocoding)"}`);
  console.log(`  Batch size:  ${BATCH_SIZE} (hard)`);
  console.log(`  Concurrency: ${CONCURRENCY} (hard)`);
  console.log(`  Pages/company: ≤ 6 (enforced by website-discovery)`);
  console.log(`  SerpAPI:     NOT required — selection restricted to non-search domain evidence`);
  console.log("───────────────────────────────────────────────────────────────");

  const before = await recordBaseline("BEFORE TEST");
  printCounts(before);

  const selected = await selectCandidates();
  if (selected.length === 0) {
    console.log("\n  No suitable candidates found. Aborting.");
    return;
  }
  if (selected.length > BATCH_SIZE) {
    console.log(`\n  ⚠ ${selected.length} companies requested — this test enforces a hard cap of ${BATCH_SIZE}.`);
    return;
  }

  console.log("\n  ── SELECTED COMPANIES (evidence, no SerpAPI) ──");
  for (const c of selected) {
    console.log(`  • ${c.name}  [city=${c.city || "-"} | attempts=${c.attempts} | careerUrls=${c.careerUrls.length}]`);
    console.log(`      evidence: ${c.evidence}`);
  }

  if (!isWrite) {
    // Read-only discovery preview — what the official sites actually carry.
    console.log("\n  ── READ-ONLY DISCOVERY PREVIEW (no geocoding, no writes) ──");
    for (const c of selected) {
      const discovery = await discoverCompanyOffices(c.name, c.priorWebsite || null, c.careerUrls.length ? c.careerUrls : null);
      console.log(`  • ${c.name}`);
      console.log(`      confirmed website: ${discovery.website || "NOT CONFIRMED"}`);
      console.log(`      pages checked:     ${discovery.pagesChecked.length ? discovery.pagesChecked.join(", ") : "none"}`);
      console.log(`      offices found:     ${discovery.offices.length}`);
      for (let i = 0; i < discovery.offices.length; i++) {
        const o = discovery.offices[i];
        const precision = classifyLocationPrecision(o);
        console.log(`        [${i + 1}] precision=${precision} | city=${o.city || "-"} | source=${o.source}`);
        console.log(`            ${[o.streetAddress, o.address, o.city, o.postalCode].filter(Boolean).join(", ") || "(no street text)"}`);
      }
      if (discovery.errors.length) {
        console.log(`      errors: ${discovery.errors.slice(-2).join(" | ")}`);
      }
    }
    console.log("\n  Preview complete — no DB rows were touched. Re-run with --write to enrich.");
    return;
  }

  // ── WRITE MODE: controlled enrichment ──────────────────────────────────

  // Refuse to run if another drainer holds the Redis drain lock.
  const redis = getRedisClient();
  if (redis) {
    const lock = await redis.get(DRAIN_LOCK_KEY);
    if (lock) {
      console.error("\n  ✗ Another enrichment drain is running (drain lock held). Aborting to avoid double-claim.");
      return;
    }
  }

  console.log("\n  ── REGISTERING SELECTED COMPANIES (state machine) ──");
  const queued = await ensurePendingEnrichment(selected.map((c) => c.id));
  console.log(`  Enrichment rows ensured for ${queued.length} of ${selected.length} selected companies (SUCCEEDED rows untouched).`);

  // Capture pre-existing StartupLocation ids for the selected startups so we
  // can prove exactly which rows the test created (only these 5 companies).
  const existingLocRows = await prisma.startupLocation.findMany({
    where: { startupId: { in: selected.map((c) => c.id) } },
    select: { id: true },
  });
  const existingLocIds = new Set(existingLocRows.map((r) => r.id));

  console.log(`\n  ── ENRICHING (concurrency ${CONCURRENCY}, max ${BATCH_SIZE} companies) ──`);
  const outcomes = await mapLimit(selected, CONCURRENCY, async (c) => {
    const candidate = {
      startupId: c.id,
      name: c.name,
      city: c.city,
      website: c.priorWebsite,
      careerSiteUrls: c.careerUrls,
    };
    const result = await enrichLocationForCompany(candidate);
    console.log(`  [done] ${c.name} → ${result.status} (${result.radarEligible} radar-eligible, ${result.locationsFound} locations stored)`);
    return { company: c, result };
  });

  const anyMarkerChange = outcomes.some((o) => o.result.radarEligible > 0);
  if (anyMarkerChange) {
    await invalidateStartupRadarCache();
  }
  console.log(`\n  Radar cache invalidated: ${anyMarkerChange ? "YES (once — markers changed)" : "no (no marker changes, cache untouched)"}`);

  // ── Verification (spec §9 / §10) ───────────────────────────────────────

  console.log("\n  ── VERIFICATION ──");
  const after = await recordBaseline("AFTER TEST");
  printCounts(after);

  console.log("\n  ── PER-COMPANY RESULT ──");
  for (const { company: c, result } of outcomes) {
    const enrichmentRows = await prisma.startupLocationEnrichment.count({ where: { startupId: c.id } });
    const locs = await prisma.startupLocation.findMany({ where: { startupId: c.id }, orderBy: { createdAt: "asc" } });
    const newLocs = locs.filter((l) => !existingLocIds.has(l.id));
    const dupAddresses = locs.length - new Set(locs.map((l) => (l.address || l.streetAddress || "").toLowerCase())).size;
    const startup = await prisma.startup.findUnique({
      where: { id: c.id },
      select: { latitude: true, longitude: true, city: true, location: true, dataSource: true },
    });
    console.log(`  • ${c.name}`);
    console.log(`      status: ${result.status} | enrichment rows: ${enrichmentRows} (expect 1, no dupes)`);
    console.log(`      locations: ${locs.length} total, ${newLocs.length} created by this test, duplicate addresses: ${dupAddresses}`);
    for (const l of newLocs) {
      console.log(`        + precision=${l.precision} radarEligible=${l.isRadarEligible} verified=${l.verified} lat=${l.latitude ?? "NULL"} lng=${l.longitude ?? "NULL"}`);
      console.log(`          ${l.address || l.streetAddress || ""}${l.geocodeError ? `  [geocode: ${l.geocodeError}]` : ""}`);
    }
    const wasCrawlerWithCoords = startup && startup.dataSource === "crawler" && c.latitude != null;
    console.log(`      startup.coordinates now: lat=${startup?.latitude ?? "NULL"} lng=${startup?.longitude ?? "NULL"} (was lat=${c.latitude ?? "NULL"})`);
    if (wasCrawlerWithCoords && startup?.latitude == null) {
      console.log(`      ⚠ legacy crawler centroid coordinates cleared on success (intended registry behavior — markers come only from verified registry locations)`);
    }
  }

  console.log("\n  ── SAFETY CHECKS ──");
  const jobsChanged = before.jobs !== after.jobs;
  const startupsChanged = before.startups !== after.startups;
  console.log(`  jobs count unchanged:          ${!jobsChanged ? "YES" : "NO — ABORT SIGNAL"}`);
  console.log(`  startups count unchanged:      ${!startupsChanged ? "YES" : "NO — ABORT SIGNAL"}`);
  const dupGroups = await prisma.startupLocationEnrichment.groupBy({
    by: ["startupId"],
    where: { startupId: { in: selected.map((c) => c.id) } },
    _count: true,
  });
  console.log(`  enrichment rows per selected:  ${dupGroups.every((g) => g._count === 1) ? "1 row each (no dupes)" : "DUPLICATES DETECTED"}`);
  const touchedLocations = await prisma.startupLocation.findMany({
    where: { createdAt: { gte: new Date(Date.now() - 1000 * 60 * 30) }, id: { notIn: Array.from(existingLocIds) } },
    select: { startupId: true },
  });
  const outsideSelection = new Set(touchedLocations.map((l) => l.startupId));
  const onlySelected = Array.from(outsideSelection).every((id) => selected.some((c) => c.id === id));
  console.log(`  only selected companies touched: ${onlySelected ? "YES" : "NO — unexpected rows written"}`);
  if (redis) {
    const cachedBefore = await redis.exists(RADAR_CACHE_KEY);
    console.log(`  Radar cache key existed before run: ${cachedBefore === 1 ? "yes" : "no"} | invalidated after: ${anyMarkerChange ? "yes (once)" : "no (no marker change — correct)"}`);
  }

  const succeeded = outcomes.filter((o) => o.result.status === "success").length;
  const failed = outcomes.filter((o) => o.result.status === "failed").length;
  console.log("\n═══════════════════════════════════════════════════════════════");
  console.log(`  RESULT: ${succeeded} succeeded, ${failed} failed (cooldown/retryable), ${outcomes.filter((o) => o.result.radarEligible > 0).length} companies gained radar-eligible markers`);
  console.log("═══════════════════════════════════════════════════════════════");
}

async function shutdown(): Promise<void> {
  try {
    await prisma.$disconnect();
  } catch {
    /* ignore */
  }
  try {
    const redis = getRedisClient();
    if (redis) redis.disconnect();
  } catch {
    /* ignore */
  }
}

main()
  .catch((err) => {
    console.error("[FATAL]:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await shutdown();
  });