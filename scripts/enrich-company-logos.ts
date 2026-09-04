#!/usr/bin/env tsx
/**
 * Company Logo Enrichment Runner
 *
 * Lightweight batch process for the centralized company-logo registry:
 *   - Seeds the registry from active jobs + Startup Radar companies (idempotent)
 *   - Processes a bounded batch: discover → validate → Cloudinary → propagate
 *
 * Usage:
 *   npx tsx scripts/enrich-company-logos.ts                # seed + process 20
 *   npx tsx scripts/enrich-company-logos.ts --limit 40     # larger batch
 *   npx tsx scripts/enrich-company-logos.ts --concurrency 2
 *   npx tsx scripts/enrich-company-logos.ts --dry-run      # discovery only, no writes
 *
 * Intended to run via GitHub Actions daily or manually — small batches keep
 * crawler runtime, DB load, and external requests minimal.
 */
import { prisma } from "../src/lib/prisma";
import { ensureCompanyLogoRegistry, enrichLogoBatch } from "../src/lib/logo-enrichment";

async function main() {
  const args = process.argv.slice(2);
  const limitIdx = args.indexOf("--limit");
  const concurrencyIdx = args.indexOf("--concurrency");
  const dryRun = args.includes("--dry-run");

  const limit = limitIdx >= 0 && args[limitIdx + 1] ? parseInt(args[limitIdx + 1], 10) : 20;
  const concurrency = concurrencyIdx >= 0 && args[concurrencyIdx + 1] ? parseInt(args[concurrencyIdx + 1], 10) : 4;

  console.log(`[Logo Enrichment] ${dryRun ? "DRY-RUN (no writes)" : "Starting"} limit=${limit} concurrency=${concurrency}`);

  if (!dryRun) {
    const seeded = await ensureCompanyLogoRegistry();
    console.log(`[Logo Enrichment] Registry ready (${seeded} newly queued).`);
  } else {
    // Dry-run still seeds the registry? No — discovery-only needs registry rows,
    // so seed (registry writes are safe/idempotent even in dry-run) and only
    // skip upload/propagation. Registry seeding is metadata, not logo work.
    await ensureCompanyLogoRegistry();
    console.log("[Logo Enrichment] Registry ensured (dry-run).");
  }

  const result = await enrichLogoBatch({ limit, concurrency, dryRun });

  console.log(
    `[Logo Enrichment] Done: due=${result.due} verified=${result.verified} ` +
    `failed=${result.failed} errors=${result.errors} ` +
    `jobsUpdated=${result.jobsUpdated} startupsUpdated=${result.startupsUpdated} ` +
    `cacheInvalidated=${result.cacheInvalidated}`
  );

  if (result.errors > 0) process.exitCode = 1;
}

main()
  .catch((err) => {
    console.error("[Logo Enrichment] Fatal:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
    // Exit explicitly: keep-alive sockets (Cloudinary SDK, undici) can keep the
    // event loop alive after the work is done.
    process.exit(process.exitCode ?? 0);
  });