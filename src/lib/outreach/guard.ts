/**
 * Server-side startup qualification guard.
 *
 * Enforced before ANY email discovery work — including a manually queued job
 * with a company id. Frontend filtering is never a substitute for this.
 *
 * ─── WHY `Startup` AND NOT `Company` ───────────────────────────────────────
 * Gohyred has a `Company` table, but it is crawler bookkeeping only: it has no
 * domain, no relation to `Job` or `Startup`, and is written exclusively by the
 * company-careers crawler. It cannot answer "is this a qualified startup?".
 *
 * The existing, single startup-qualification system lives in
 * `src/lib/startup-radar/company-classifier.ts` and is applied in
 * `batch-enrichment.ts`, the one ingestion path that filters through it. We
 * REUSE it rather than introducing a competing classifier. A `Startup` row
 * exists only for companies that passed it.
 *
 * The guard therefore requires BOTH:
 *   1. a live (non-deleted) `Startup` row, and
 *   2. `classifyCompany(startup.name).isStartup === true`.
 *
 * Checking (2) as well as (1) is deliberate: two other code paths
 * (`startup-ingestion.ts` empty-table recovery and `discovery/engine.ts`) write
 * `Startup` rows WITHOUT running the classifier. Re-checking here closes that
 * hole at the only place where it matters — before spending money.
 */

import { classifyCompany } from "@/lib/startup-radar/company-classifier";
import { getCanonicalCompanyDomain, isRealCompanyDomain } from "@/lib/startup-radar/company-domains";
import { normalizeHost } from "./domain";
import { outreachLog } from "./logging";

export interface StartupQualification {
  qualified: boolean;
  reason: string;
  startupId?: string;
  startupSlug?: string;
  startupName?: string;
  domain?: string;
  confidence?: "high" | "medium" | "low";
}

/**
 * Minimal structural type for the startup lookup, so this module stays testable
 * without a database and without importing Prisma.
 */
export interface StartupGuardRow {
  id: string;
  name: string;
  slug: string;
  domain?: string | null;
  website?: string | null;
  isDeleted?: boolean;
  isSuspiciousWebsite?: boolean | null;
}

/** Resolve the canonical business domain for a startup. */
export function resolveStartupDomain(row: Pick<StartupGuardRow, "domain" | "website" | "name">): string | null {
  const fromDomain = normalizeHost(row.domain);
  if (fromDomain && isRealCompanyDomain(fromDomain)) return fromDomain;

  // A stored website often carries a better host than the `domain` column
  // (e.g. a regional domain vs the marketing site).
  const websiteHost = row.website ? normalizeHost(row.website) : null;
  if (websiteHost && isRealCompanyDomain(websiteHost)) return websiteHost;

  const derived = getCanonicalCompanyDomain(row.name);
  if (derived && isRealCompanyDomain(derived)) return normalizeHost(derived);

  return null;
}

/**
 * Pure decision function, separated from the database read so the startup-only
 * rule can be unit-tested without a DB.
 */
export function evaluateStartupQualification(
  row: StartupGuardRow | null,
): StartupQualification {
  if (!row) {
    return { qualified: false, reason: "startup not found" };
  }

  if (row.isDeleted) {
    return { qualified: false, reason: "startup is soft-deleted", startupId: row.id, startupSlug: row.slug, startupName: row.name };
  }

  // A startup flagged as having a suspicious website is not a safe crawl target.
  if (row.isSuspiciousWebsite) {
    return {
      qualified: false,
      reason: "startup flagged suspicious website",
      startupId: row.id,
      startupSlug: row.slug,
      startupName: row.name,
    };
  }

  const classification = classifyCompany(row.name);
  if (!classification.isStartup) {
    outreachLog.info("outreach.guard.blocked", {
      startupId: row.id,
      startupSlug: row.slug,
      startupName: row.name,
      isStartup: false,
      startupConfidence: classification.confidence,
      qualifiedBy: "company-classifier",
      outcome: classification.reason ?? "not-a-startup",
    });
    return {
      qualified: false,
      reason: `not a qualified startup: ${classification.reason ?? "classifier rejected"}`,
      startupId: row.id,
      startupSlug: row.slug,
      startupName: row.name,
      confidence: classification.confidence,
    };
  }

  const domain = resolveStartupDomain(row);
  if (!domain) {
    return {
      qualified: false,
      reason: "no resolvable business domain",
      startupId: row.id,
      startupSlug: row.slug,
      startupName: row.name,
      confidence: classification.confidence,
    };
  }

  return {
    qualified: true,
    reason: "qualified startup with resolvable domain",
    startupId: row.id,
    startupSlug: row.slug,
    startupName: row.name,
    domain,
    confidence: classification.confidence,
  };
}

/**
 * Load a startup and run the guard. This is the ONLY entry point the worker and
 * the enqueue path are allowed to use to decide whether discovery may run.
 */
export async function assertStartupQualified(
  startupId: string,
): Promise<StartupQualification & { domain: string }> {
  // Imported lazily so unit tests of the guard's pure logic do not need Prisma.
  const { prisma } = await import("@/lib/prisma");

  const row = await prisma.startup.findUnique({
    where: { id: startupId },
    select: {
      id: true,
      name: true,
      slug: true,
      domain: true,
      website: true,
      isDeleted: true,
      isSuspiciousWebsite: true,
    },
  });

  const verdict = evaluateStartupQualification(row);
  if (!verdict.qualified) {
    outreachLog.info("outreach.guard.blocked", {
      startupId,
      isStartup: false,
      qualifiedBy: "company-classifier",
      outcome: verdict.reason,
    });
    throw new NotAQualifiedStartupError(verdict.reason, verdict);
  }

  return { ...verdict, domain: verdict.domain as string };
}

/** Typed failure so the worker can mark the run SKIPPED instead of FAILED. */
export class NotAQualifiedStartupError extends Error {
  readonly verdict: StartupQualification;
  constructor(reason: string, verdict: StartupQualification) {
    super(`startup is not qualified for email discovery: ${reason}`);
    this.name = "NotAQualifiedStartupError";
    this.verdict = verdict;
  }
}