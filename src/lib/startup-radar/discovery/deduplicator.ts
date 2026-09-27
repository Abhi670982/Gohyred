/**
 * Startup Radar — Candidate Deduplication & Matcher
 *
 * Implements intra-batch deduplication and single-query database matching
 * against existing Startup and Discovery Candidate records.
 */

import { prisma } from "@/lib/prisma";
import type { NormalizedCandidate, ProcessedCandidate } from "./types";

function createSlug(name: string): string {
  return name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 100);
}

/**
 * Deduplicate candidates in memory first (Intra-batch deduplication),
 * then match against existing PostgreSQL Startup records in ONE bounded query.
 */
export async function deduplicateAndMatchBatch(
  candidates: NormalizedCandidate[]
): Promise<ProcessedCandidate[]> {
  if (candidates.length === 0) return [];

  // ── 1. Intra-Batch Deduplication (In-Memory) ─────────────────────────────
  const seenDomains = new Map<string, number>(); // domain -> first seen index
  const seenNames = new Map<string, number>(); // normalizedName -> first seen index
  const intraDeduplicated: Array<{ candidate: NormalizedCandidate; originalIndex: number; isDuplicate: boolean; duplicateOfIndex?: number }> = [];

  candidates.forEach((cand, idx) => {
    let isDup = false;
    let dupOf: number | undefined;

    if (cand.normalizedDomain) {
      if (seenDomains.has(cand.normalizedDomain)) {
        isDup = true;
        dupOf = seenDomains.get(cand.normalizedDomain);
      } else {
        seenDomains.set(cand.normalizedDomain, idx);
      }
    } else {
      if (seenNames.has(cand.normalizedName)) {
        isDup = true;
        dupOf = seenNames.get(cand.normalizedName);
      } else {
        seenNames.set(cand.normalizedName, idx);
      }
    }

    intraDeduplicated.push({
      candidate: cand,
      originalIndex: idx,
      isDuplicate: isDup,
      duplicateOfIndex: dupOf,
    });
  });

  // ── 2. Batch Query Database for Matching Startups (1 Query) ─────────────
  const uniqueNonEmptyDomains = Array.from(
    new Set(
      intraDeduplicated
        .filter((item) => !item.isDuplicate && item.candidate.normalizedDomain)
        .map((item) => item.candidate.normalizedDomain!)
    )
  );

  const uniqueSlugs = Array.from(
    new Set(
      intraDeduplicated
        .filter((item) => !item.isDuplicate)
        .map((item) => createSlug(item.candidate.rawName))
    )
  );

  const uniqueExternalIds = Array.from(
    new Set(
      intraDeduplicated
        .filter((item) => !item.isDuplicate && item.candidate.externalSourceId)
        .map((item) => item.candidate.externalSourceId!)
    )
  );

  const orPredicates: any[] = [];
  if (uniqueNonEmptyDomains.length > 0) {
    orPredicates.push({ domain: { in: uniqueNonEmptyDomains } });
  }
  if (uniqueSlugs.length > 0) {
    orPredicates.push({ slug: { in: uniqueSlugs } });
  }
  if (uniqueExternalIds.length > 0) {
    orPredicates.push({ externalSourceId: { in: uniqueExternalIds } });
  }

  // Single bounded indexed read
  const existingStartups = orPredicates.length > 0
    ? await prisma.startup.findMany({
        where: { OR: orPredicates },
        select: {
          id: true,
          name: true,
          domain: true,
          slug: true,
          externalSourceId: true,
          isDeleted: true,
          verified: true,
          dataSource: true,
        },
      })
    : [];

  // Build quick lookup maps
  const byDomain = new Map<string, typeof existingStartups[0]>();
  const bySlug = new Map<string, typeof existingStartups[0]>();
  const byExternalId = new Map<string, typeof existingStartups[0]>();

  existingStartups.forEach((s) => {
    if (s.domain) byDomain.set(s.domain.toLowerCase(), s);
    if (s.slug) bySlug.set(s.slug.toLowerCase(), s);
    if (s.externalSourceId) byExternalId.set(s.externalSourceId, s);
  });

  // ── 3. Evaluate Match Decisions ──────────────────────────────────────────
  const results: ProcessedCandidate[] = [];

  for (const item of intraDeduplicated) {
    const { candidate, isDuplicate, duplicateOfIndex } = item;

    if (isDuplicate) {
      results.push({
        candidate,
        decision: { type: "INTRA_BATCH_DUPLICATE", originalIndex: duplicateOfIndex ?? 0 },
        status: "REJECTED",
        needsReviewReason: `Duplicate of candidate #${duplicateOfIndex} in the same batch`,
      });
      continue;
    }

    // Strong match: exact domain
    if (candidate.normalizedDomain && byDomain.has(candidate.normalizedDomain)) {
      const match = byDomain.get(candidate.normalizedDomain)!;
      results.push({
        candidate,
        decision: { type: "EXACT_DOMAIN_MATCH", startupId: match.id, domain: match.domain! },
        status: "MATCHED",
        matchedStartupId: match.id,
        needsReviewReason: match.isDeleted ? "Matched to a soft-deleted startup" : null,
      });
      continue;
    }

    // Strong match: external source id
    if (candidate.externalSourceId && byExternalId.has(candidate.externalSourceId)) {
      const match = byExternalId.get(candidate.externalSourceId)!;
      results.push({
        candidate,
        decision: { type: "EXTERNAL_ID_MATCH", startupId: match.id, externalId: candidate.externalSourceId },
        status: "MATCHED",
        matchedStartupId: match.id,
      });
      continue;
    }

    // Ambiguous match: slug/name collision with different domain
    const candSlug = createSlug(candidate.rawName);
    if (bySlug.has(candSlug)) {
      const match = bySlug.get(candSlug)!;
      if (candidate.normalizedDomain && match.domain && candidate.normalizedDomain !== match.domain) {
        // Name matches but domains differ → AMBIGUOUS, requires human admin review
        results.push({
          candidate,
          decision: {
            type: "AMBIGUOUS_NAME_MATCH",
            startupId: match.id,
            reason: `Name slug matches existing startup "${match.name}" (${match.domain}), but discovered domain is "${candidate.normalizedDomain}"`,
          },
          status: "NEEDS_REVIEW",
          matchedStartupId: match.id,
          needsReviewReason: `Name matches existing startup "${match.name}" but domain differs. Requires admin verification.`,
        });
        continue;
      }
    }

    // Unique new candidate
    results.push({
      candidate,
      decision: { type: "UNIQUE_NEW_STARTUP" },
      status: "UNMATCHED",
    });
  }

  return results;
}
