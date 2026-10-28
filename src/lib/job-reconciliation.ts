import { prisma } from "./prisma";
import type { CompanyCrawlerCompanyOutcome } from "./company-crawler/live-status";

/**
 * Safety guard against a single incomplete crawl mass-closing a source's
 * inventory. A truncated/partial fetch can silently report success; closing
 * ~all currently-active rows in that case is far more likely to be a crawl
 * failure than genuine board turnover. Small sources/turnover are unaffected.
 */
export const RECONCILE_MASS_CLOSE_RATIO = 0.8;
export const RECONCILE_MIN_CANDIDATES_FOR_GUARD = 20;

export function shouldSkipMassClosure(
  candidateCount: number,
  toCloseCount: number,
  options: { maxCloseRatio?: number; minCandidates?: number } = {}
): boolean {
  const maxRatio = options.maxCloseRatio ?? RECONCILE_MASS_CLOSE_RATIO;
  const minCandidates = options.minCandidates ?? RECONCILE_MIN_CANDIDATES_FOR_GUARD;
  if (toCloseCount <= 0) return false;
  if (candidateCount < minCandidates) return false;
  return toCloseCount / candidateCount > maxRatio;
}

/**
 * Source reconciliation — detects jobs the source no longer lists.
 *
 * After a successful crawl that covered postings down to `crawlWindowStart`,
 * any ACTIVE job from that source with a STABLE identity (sourceJobKey) that
 * was posted inside the covered window but was NOT re-discovered in this run
 * is very likely closed/removed at the source. It is soft-deactivated
 * (isActive = false + expiresAt), so it disappears from all public listings
 * while the row stays for analytics.
 *
 * Guards against false closes:
 *   - Only runs when the run actually saw stable source job IDs.
 *   - Only touches jobs with a sourceJobKey (never hash/URL-only rows).
 *   - Only touches jobs posted inside the window the run actually covered.
 *   - Self-healing: if a job was closed by mistake and the source still has
 *     it, the next crawl that re-discovers it revives it (persist sets
 *     isActive = true).
 */
export async function reconcileSourceJobs(
  source: string,
  seenSourceJobKeys: Set<string>,
  crawlWindowStart: Date,
  runStartedAt?: Date
): Promise<number> {
  if (!seenSourceJobKeys || seenSourceJobKeys.size === 0) return 0;

  try {
    const now = new Date();

    const candidates = await prisma.job.findMany({
      where: {
        source,
        isActive: true,
        sourceJobKey: { not: null },
        postedAtDate: { gte: crawlWindowStart, lte: now },
      },
      select: { id: true, sourceJobKey: true },
    });

    const toClose = candidates.filter((j) => !seenSourceJobKeys.has(j.sourceJobKey as string));

    if (toClose.length === 0) return 0;

    if (shouldSkipMassClosure(candidates.length, toClose.length)) {
      console.warn(
        `[Reconciliation] ${source}: SKIPPED mass closure (${toClose.length}/${candidates.length} candidates would be closed, ` +
        `> ${Math.round(RECONCILE_MASS_CLOSE_RATIO * 100)}%) — treating this run as an incomplete fetch rather than source truth.`
      );
      return 0;
    }

    const closed = await prisma.job.updateMany({
      where: { id: { in: toClose.map((j) => j.id) } },
      data: { isActive: false, expiresAt: new Date() },
    });

    if (closed.count > 0) {
      console.log(
        `[Reconciliation] ${source}: marked ${closed.count} job(s) inactive (no longer listed by source within crawled window).`
      );
    }
    return closed.count;
  } catch (err: any) {
    console.warn(`[Reconciliation] Failed for ${source}:`, err.message);
    return 0;
  } finally {
    void runStartedAt;
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// PER-COMPANY RECONCILIATION (Company Careers)
// ─────────────────────────────────────────────────────────────────────────────
//
// The careers source is a federation of ~90 independent company boards. A
// single failed/backoff board must NOT block reconciliation for every OTHER
// board (the old global gate did exactly that). Conversely, a board we could
// not read must NEVER have its jobs deactivated.
//
// Trust rule (per company):
//   - ATS board returned (with or without jobs)  → TRUSTED  (reachable)
//   - ATS board PARTIAL (reachable, incomplete)  → EXCLUDED (cannot prove absence)
//   - ATS board in backoff / failed fetch        → EXCLUDED (no evidence)
//   - SerpAPI "unknown" company with >=1 match   → TRUSTED  (partial evidence)
//   - SerpAPI company with no match              → EXCLUDED (cannot prove absence)
//
// The planner is pure (unit-testable offline); the orchestrator performs ONE
// bulk findMany + ONE bulk updateMany (no N+1).

export interface CompanyReconcileTarget {
  company: string;
  seenKeys: ReadonlySet<string>;
}

export interface CompanyReconcileCompanyResult {
  reconciled: boolean;
  scanned: number;
  closed: number;
  reason: string;
}

export interface CompanyReconcileResult {
  closed: number;
  perCompany: Record<string, CompanyReconcileCompanyResult>;
}

export interface CompanyReconcileCandidate {
  id: string;
  company: string | null;
  sourceJobKey: string | null;
}

/**
 * Pure eligibility gate: given this run's per-company outcomes and the stable
 * job keys observed PER company, returns the companies safe to reconcile and,
 * for the rest, why they were skipped.
 */
export function selectCompanyReconcileTargets(
  outcomes: Record<string, { outcome: CompanyCrawlerCompanyOutcome }>,
  seenKeysByCompany: ReadonlyMap<string, ReadonlySet<string>>
): { targets: CompanyReconcileTarget[]; skipped: Record<string, string> } {
  const targets: CompanyReconcileTarget[] = [];
  const skipped: Record<string, string> = {};

  for (const [company, info] of Object.entries(outcomes || {})) {
    const outcome = info?.outcome;
    if (outcome === "success" || outcome === "empty") {
      targets.push({ company, seenKeys: seenKeysByCompany.get(company) ?? new Set<string>() });
    } else if (outcome === "failed") {
      skipped[company] = "COMPANY_FETCH_FAILED";
    } else if (outcome === "backoff_skipped") {
      skipped[company] = "COMPANY_IN_BACKOFF";
    } else if (outcome === "partial") {
      // Reachable but provably incomplete (mid-board pagination failure/cap):
      // absence of a key among the partial set is NOT evidence of closure.
      skipped[company] = "COMPANY_CRAWL_PARTIAL";
    } else {
      skipped[company] = "COMPANY_NOT_VERIFIED";
    }
  }

  return { targets, skipped };
}

/**
 * Pure close planner. Buckets candidates by company and closes only rows whose
 * company is a trusted target AND whose stable key was NOT seen for THAT
 * company. Per-company bucketing makes cross-company sourceJobKey collisions
 * strictly safer (a collision can only cause a missed close, never a wrong one).
 *
 * MASS-CLOSE GUARD (per company, mirrors the board crawler's guard): a trusted
 * board that reports but whose unseen-active ratio exceeds the mass-close
 * threshold is treated as an incomplete fetch, not source truth — its closures
 * are skipped and reported as `SKIPPED_MASS_CLOSURE` instead of deactivating
 * ~all of the board's active jobs. Small boards (below the min-candidate
 * threshold) are unaffected.
 */
export function planCompanyClosures(
  candidates: CompanyReconcileCandidate[],
  targets: CompanyReconcileTarget[]
): { toClose: { id: string; company: string }[]; perCompany: Record<string, CompanyReconcileCompanyResult> } {
  const targetMap = new Map<string, CompanyReconcileTarget>();
  for (const target of targets) targetMap.set(target.company, target);

  const perCompany: Record<string, CompanyReconcileCompanyResult> = {};
  for (const company of targetMap.keys()) {
    perCompany[company] = { reconciled: true, scanned: 0, closed: 0, reason: "RECONCILED" };
  }

  const closeIdsByCompany = new Map<string, string[]>();
  for (const row of candidates) {
    if (!row.company) continue;
    const target = targetMap.get(row.company);
    if (!target) continue; // Untrusted this run — never close.
    const entry = perCompany[row.company];
    entry.scanned++;
    if (!row.sourceJobKey || !target.seenKeys.has(row.sourceJobKey)) {
      const ids = closeIdsByCompany.get(row.company) ?? [];
      ids.push(row.id);
      closeIdsByCompany.set(row.company, ids);
    }
  }

  const toClose: { id: string; company: string }[] = [];
  for (const [company, ids] of closeIdsByCompany) {
    const entry = perCompany[company];
    if (shouldSkipMassClosure(entry.scanned, ids.length)) {
      entry.reconciled = false;
      entry.reason = "SKIPPED_MASS_CLOSURE";
      console.warn(
        `[Reconciliation] careers: SKIPPED mass closure for "${company}" ` +
        `(${ids.length}/${entry.scanned} active candidates would be closed).`
      );
      continue;
    }
    for (const id of ids) toClose.push({ id, company });
    entry.closed = ids.length;
  }

  for (const entry of Object.values(perCompany)) {
    if (entry.reason === "SKIPPED_MASS_CLOSURE") {
      // Guard-failed board: reason already set, its jobs were never closed.
    } else if (entry.closed > 0) {
      entry.reason = "CLOSED_UNLISTED_JOBS";
    } else if (entry.scanned === 0) {
      entry.reason = "NO_ACTIVE_JOBS_IN_WINDOW";
    } else {
      entry.reason = "ALL_JOBS_RELISTED";
    }
  }

  return { toClose, perCompany };
}

/**
 * Per-company careers reconciliation: exactly TWO bulk queries (one findMany,
 * one updateMany) regardless of how many companies are reconciled.
 */
export async function reconcileCareersByCompany(
  source: string,
  targets: CompanyReconcileTarget[],
  crawlWindowStart: Date
): Promise<CompanyReconcileResult> {
  if (!targets || targets.length === 0) {
    return { closed: 0, perCompany: {} };
  }

  try {
    const now = new Date();
    const candidates = await prisma.job.findMany({
      where: {
        source,
        isActive: true,
        sourceJobKey: { not: null },
        postedAtDate: { gte: crawlWindowStart, lte: now },
        company: { in: targets.map((t) => t.company) },
      },
      select: { id: true, company: true, sourceJobKey: true },
    });

    const { toClose, perCompany } = planCompanyClosures(candidates, targets);

    let closed = 0;
    if (toClose.length > 0) {
      const result = await prisma.job.updateMany({
        where: { id: { in: toClose.map((r) => r.id) } },
        data: { isActive: false, expiresAt: new Date() },
      });
      closed = result.count;
    }

    if (closed > 0) {
      console.log(
        `[Reconciliation] ${source}: per-company pass closed ${closed} job(s) across ${targets.length} trusted company board(s).`
      );
    }
    return { closed, perCompany };
  } catch (err: any) {
    console.warn(`[Reconciliation] Per-company pass failed for ${source}:`, err?.message);
    return { closed: 0, perCompany: {} };
  }
}
