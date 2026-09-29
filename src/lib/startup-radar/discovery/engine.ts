/**
 * Startup Radar — Independent Discovery Engine
 *
 * Executes bounded, idempotent discovery batches:
 * 1. Claims / registers a StartupDiscoveryBatch
 * 2. Fetches raw candidates from a StartupDiscoverySource
 * 3. Normalizes candidate identity (name, website, domain)
 * 4. Deduplicates in-memory & matches against existing PostgreSQL records in ONE query
 * 5. Persists StartupDiscoveryCandidate records with full provenance
 * 6. Promotes clean new candidates to Startup (dataSource: 'discovery', null coordinates)
 * 7. Safely registers new startups for async location enrichment (0 guessed coordinates)
 * 8. Finalizes batch metrics and records audit log
 */

import { prisma } from "@/lib/prisma";
import { StartupDataSource } from "@prisma/client";
import { normalizeDiscoveryItem, computeDiscoveryDataQuality } from "./normalizer";
import { deduplicateAndMatchBatch } from "./deduplicator";
import { ensurePendingEnrichment } from "../location-registry";
import { invalidateStartupRadarCache } from "../cache";
import type {
  StartupDiscoverySource,
  DiscoveryInput,
  DiscoveryBatchSummary,
  DiscoveryDataQualityMetrics,
  NormalizedCandidate,
} from "./types";

function createSlug(name: string): string {
  return name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 100);
}

// In-flight guard: concurrent discovery executions share a single run
let discoveryInFlight: Promise<DiscoveryBatchSummary> | null = null;

/**
 * Execute a complete, bounded discovery batch for a given source.
 * Thread-safe: concurrent triggers share the active in-flight run.
 */
export async function runDiscoveryBatch(
  source: StartupDiscoverySource,
  input?: DiscoveryInput
): Promise<DiscoveryBatchSummary> {
  if (discoveryInFlight) {
    console.log(`[Discovery Engine] Batch already in progress — returning in-flight run`);
    return discoveryInFlight;
  }

  discoveryInFlight = doRunDiscoveryBatch(source, input).finally(() => {
    discoveryInFlight = null;
  });

  return discoveryInFlight;
}

async function doRunDiscoveryBatch(
  source: StartupDiscoverySource,
  input?: DiscoveryInput
): Promise<DiscoveryBatchSummary> {
  const startTime = Date.now();
  const isDryRun = Boolean(input?.dryRun);
  console.log(
    `[Discovery Engine] Starting batch for source "${source.name}" (${source.id})${isDryRun ? " [DRY RUN SIMULATION]" : ""}...`
  );

  let totalDiscovered = 0;
  let totalNormalized = 0;
  let totalDuplicates = 0;
  let totalMatched = 0;
  let totalPromoted = 0;
  let totalNeedsReview = 0;
  let totalFailed = 0;

  if (isDryRun) {
    try {
      // 1. Fetch raw items from source
      const rawItems = await source.discover(input);
      totalDiscovered = rawItems.length;

      // 2. Normalize in memory
      const normalizedList: NormalizedCandidate[] = [];
      for (const raw of rawItems) {
        try {
          const norm = normalizeDiscoveryItem(raw, source.id);
          if (norm) {
            normalizedList.push(norm);
          } else {
            totalFailed++;
          }
        } catch (normErr) {
          totalFailed++;
        }
      }
      totalNormalized = normalizedList.length;

      // 3. Deduplicate & Match against database in ONE bounded query
      const processed = await deduplicateAndMatchBatch(normalizedList);

      for (const p of processed) {
        if (p.decision.type === "INTRA_BATCH_DUPLICATE") {
          totalDuplicates++;
        } else if (p.decision.type === "EXACT_DOMAIN_MATCH" || p.decision.type === "EXTERNAL_ID_MATCH") {
          totalMatched++;
        } else if (p.decision.type === "AMBIGUOUS_NAME_MATCH") {
          totalNeedsReview++;
        } else if (p.decision.type === "UNIQUE_NEW_STARTUP") {
          totalPromoted++;
        }
      }

      // 4. Compute per-run Data Quality metrics across discovered candidates
      const dataQuality = computeDiscoveryDataQuality(normalizedList, totalDiscovered);

      const durationMs = Date.now() - startTime;
      console.log(
        `[Discovery Engine] [DRY RUN] Simulation finished in ${durationMs}ms: ${totalDiscovered} discovered, ${totalPromoted} potential promotions, ${totalMatched} matched existing, ${totalDuplicates} dups, ${totalNeedsReview} needs review. Quality: ${dataQuality.websitePresent} web, ${dataQuality.addressPresent} addr, ${dataQuality.websiteAndAddress} both, ${dataQuality.neitherWebsiteNorAddress} neither.`
      );

      return {
        batchId: `dry-run-${Date.now()}`,
        source: source.id,
        sourceName: source.name,
        status: "COMPLETED",
        dryRun: true,
        totalDiscovered,
        totalNormalized,
        totalDuplicates,
        totalMatched,
        totalPromoted,
        totalNeedsReview,
        totalFailed,
        durationMs,
        dataQuality,
      };
    } catch (dryError: any) {
      const durationMs = Date.now() - startTime;
      const msg = dryError?.message || String(dryError);
      console.error(`[Discovery Engine] [DRY RUN] Simulation failed:`, msg);

      return {
        batchId: `dry-run-${Date.now()}`,
        source: source.id,
        sourceName: source.name,
        status: "FAILED",
        dryRun: true,
        totalDiscovered,
        totalNormalized,
        totalDuplicates,
        totalMatched,
        totalPromoted,
        totalNeedsReview,
        totalFailed,
        durationMs,
        dataQuality: computeDiscoveryDataQuality([], totalDiscovered),
        errorMessage: msg,
      };
    }
  }

  // Live execution mode:
  // 1. Create Batch record
  const batch = await prisma.startupDiscoveryBatch.create({
    data: {
      source: source.id,
      sourceName: source.name,
      status: "RUNNING",
      startedAt: new Date(),
    },
  });


  try {
    // 2. Fetch raw items from source
    const rawItems = await source.discover(input);
    totalDiscovered = rawItems.length;

    // 3. Normalize in memory
    const normalizedList: NormalizedCandidate[] = [];
    for (const raw of rawItems) {
      try {
        const norm = normalizeDiscoveryItem(raw, source.id);
        if (norm) {
          normalizedList.push(norm);
        } else {
          totalFailed++;
        }
      } catch (normErr) {
        console.warn(`[Discovery Engine] Normalization error for item:`, normErr);
        totalFailed++;
      }
    }
    totalNormalized = normalizedList.length;

    // 4. Deduplicate & Match against database in ONE bounded query
    const processed = await deduplicateAndMatchBatch(normalizedList);

    // 5. Categorize match counts
    const newCandidatesToPromote: typeof processed = [];
    const candidateDataToInsert: any[] = [];

    for (const p of processed) {
      if (p.decision.type === "INTRA_BATCH_DUPLICATE") {
        totalDuplicates++;
      } else if (p.decision.type === "EXACT_DOMAIN_MATCH" || p.decision.type === "EXTERNAL_ID_MATCH") {
        totalMatched++;
      } else if (p.decision.type === "AMBIGUOUS_NAME_MATCH") {
        totalNeedsReview++;
      } else if (p.decision.type === "UNIQUE_NEW_STARTUP") {
        newCandidatesToPromote.push(p);
      }
    }

    // 6. Promote unique candidates to Startup records (Bounded transactions)
    const newlyCreatedStartupIds: string[] = [];

    for (const p of newCandidatesToPromote) {
      try {
        const cand = p.candidate;
        const baseSlug = createSlug(cand.rawName) || "startup";
        let slug = baseSlug;
        let suffix = 1;

        // Ensure unique slug
        while (await prisma.startup.findUnique({ where: { slug }, select: { id: true } })) {
          slug = `${baseSlug}-${suffix}`;
          suffix++;
        }

        // Create Startup with clean zero coordinates (relying exclusively on location registry later)
        const startup = await prisma.startup.create({
          data: {
            name: cand.rawName,
            slug,
            website: cand.rawWebsite,
            domain: cand.normalizedDomain,
            description: cand.description,
            sector: cand.sector || "Technology",
            city: cand.city || "Delhi NCR",
            area: cand.area,
            logoUrl: cand.logoUrl,
            dataSource: StartupDataSource.discovery,
            verified: false,
            activeJobCount: 0,
            discoveredViaUrl: cand.sourceUrl,
            externalSourceId: cand.externalSourceId,
            discoveryBatchId: batch.id,
            discoveryConfidence: cand.discoveryConfidence,
            latitude: null,
            longitude: null,
          },
        });

        p.status = "PROMOTED";
        p.matchedStartupId = startup.id;
        newlyCreatedStartupIds.push(startup.id);
        totalPromoted++;
      } catch (promoteErr: any) {
        console.error(`[Discovery Engine] Failed to promote candidate "${p.candidate.rawName}":`, promoteErr?.message || promoteErr);
        p.status = "FAILED";
        p.needsReviewReason = `Promotion error: ${promoteErr?.message || String(promoteErr)}`;
        totalFailed++;
      }
    }

    // 7. Persist Candidate Records for full audit trail
    for (const p of processed) {
      candidateDataToInsert.push({
        batchId: batch.id,
        source: p.candidate.source,
        sourceUrl: p.candidate.sourceUrl,
        externalSourceId: p.candidate.externalSourceId,
        rawName: p.candidate.rawName,
        normalizedName: p.candidate.normalizedName,
        rawWebsite: p.candidate.rawWebsite,
        normalizedDomain: p.candidate.normalizedDomain,
        city: p.candidate.city,
        area: p.candidate.area,
        sector: p.candidate.sector,
        description: p.candidate.description,
        logoUrl: p.candidate.logoUrl,
        rawMetadata: p.candidate.rawMetadata || undefined,
        discoveryConfidence: p.candidate.discoveryConfidence,
        status: p.status,
        dedupeStatus: p.decision.type,
        matchedStartupId: p.matchedStartupId || null,
        needsReviewReason: p.needsReviewReason || null,
      });
    }

    if (candidateDataToInsert.length > 0) {
      await prisma.startupDiscoveryCandidate.createMany({
        data: candidateDataToInsert,
      });
    }

    // 8. Register promoted startups for async location enrichment
    if (newlyCreatedStartupIds.length > 0) {
      try {
        await ensurePendingEnrichment(newlyCreatedStartupIds);
      } catch (enrichErr) {
        console.warn(`[Discovery Engine] Failed registering location enrichment for batch:`, enrichErr);
      }
      try {
        await invalidateStartupRadarCache();
      } catch (cacheErr: any) {
        console.warn(`[Discovery Engine] Cache invalidation failed: ${cacheErr?.message || cacheErr}`);
      }
    }

    // 9. Compute per-run Data Quality metrics across discovered candidates
    const dataQuality = computeDiscoveryDataQuality(normalizedList, totalDiscovered);

    // 10. Update Batch record with final metrics & quality breakdown
    const durationMs = Date.now() - startTime;
    await prisma.startupDiscoveryBatch.update({
      where: { id: batch.id },
      data: {
        status: "COMPLETED",
        totalDiscovered,
        totalNormalized,
        totalDuplicates,
        totalMatched,
        totalPromoted,
        totalNeedsReview,
        totalFailed,
        qualityWebsitePresent: dataQuality.websitePresent,
        qualityAddressPresent: dataQuality.addressPresent,
        qualityWebsiteAndAddress: dataQuality.websiteAndAddress,
        qualityNeither: dataQuality.neitherWebsiteNorAddress,
        qualityWebsiteOnly: dataQuality.websiteOnly,
        qualityAddressOnly: dataQuality.addressOnly,
        completedAt: new Date(),
      },
    });

    console.log(
      `[Discovery Engine] Batch ${batch.id} finished in ${durationMs}ms: ${totalDiscovered} discovered, ${totalPromoted} promoted, ${totalMatched} matched existing, ${totalDuplicates} dups, ${totalNeedsReview} needs review. Quality: ${dataQuality.websitePresent} web, ${dataQuality.addressPresent} addr, ${dataQuality.websiteAndAddress} both, ${dataQuality.neitherWebsiteNorAddress} neither.`
    );

    return {
      batchId: batch.id,
      source: source.id,
      sourceName: source.name,
      status: "COMPLETED",
      totalDiscovered,
      totalNormalized,
      totalDuplicates,
      totalMatched,
      totalPromoted,
      totalNeedsReview,
      totalFailed,
      durationMs,
      dataQuality,
    };
  } catch (error: any) {
    const durationMs = Date.now() - startTime;
    const msg = error?.message || String(error);
    console.error(`[Discovery Engine] Batch ${batch.id} failed:`, msg);

    await prisma.startupDiscoveryBatch.update({
      where: { id: batch.id },
      data: {
        status: "FAILED",
        errorMessage: msg.slice(0, 2000),
        completedAt: new Date(),
      },
    });

    return {
      batchId: batch.id,
      source: source.id,
      sourceName: source.name,
      status: "FAILED",
      totalDiscovered,
      totalNormalized,
      totalDuplicates,
      totalMatched,
      totalPromoted,
      totalNeedsReview,
      totalFailed,
      durationMs,
      dataQuality: computeDiscoveryDataQuality([], totalDiscovered),
      errorMessage: msg,
    };
  }
}
