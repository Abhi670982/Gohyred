/**
 * Unified Crawler Orchestrator — run-level finalization.
 *
 * A single crawl run (four pipelines, many sources) must perform its
 * cross-cutting side effects exactly ONCE, after all persistence is done:
 *
 *   1. expire stale/expired jobs            (one sweep, not one per source)
 *   2. Startup Radar enrichment             (only the jobs that changed)
 *   3. Startup activeJobCount refresh       (only when closures/expiry changed counts)
 *   4. jobs cache invalidation              (one logical version bump, all flags)
 *
 * Pipelines report mutations into this finalizer instead of doing the work
 * themselves. Standalone callers (worker, scripts, admin single-pipeline runs)
 * keep their existing self-finalizing behavior by simply not passing one.
 *
 * The finalizer is deliberately dependency-injected so the whole contract can
 * be regression-tested offline without PostgreSQL/Redis.
 */

export interface FinalizerChangedJob {
  id?: string | null;
  company?: string | null;
  title?: string | null;
  location?: string | null;
  city?: string | null;
  source?: string | null;
  [key: string]: unknown;
}

export interface CrawlerRunFinalizerDeps {
  /** Deactivate expired/stale jobs WITHOUT refreshing startup counts. */
  expireJobs: () => Promise<number>;
  /** Sync Startup Radar rows for the changed jobs only. */
  enrichStartups: (jobs: FinalizerChangedJob[]) => Promise<unknown>;
  /** Recompute Startup Radar activeJobCount for all startups. */
  refreshActiveJobCounts: () => Promise<unknown>;
  /** One logical jobs-cache version bump for the whole run. */
  invalidateCache: (input: {
    careers?: boolean;
    portals?: boolean;
    portalSources?: string[];
  }) => Promise<void>;
}

export interface FinalizerSummary {
  expiredDeactivated: number;
  changedJobs: number;
  careersMutated: boolean;
  portalsMutated: boolean;
  portalSources: string[];
  countsRefreshed: boolean;
  cacheInvalidated: boolean;
  enrichmentRan: boolean;
}

function changedJobKey(job: FinalizerChangedJob): string | null {
  if (job.id) return `id:${job.id}`;
  const company = String(job.company ?? "").trim().toLowerCase();
  if (!company) return null;
  const title = String(job.title ?? "").trim().toLowerCase();
  const location = String(job.location ?? job.city ?? "").trim().toLowerCase();
  const source = String(job.source ?? "").trim().toLowerCase();
  return `k:${source}|${company}|${title}|${location}`;
}

export class CrawlerRunFinalizer {
  private careersMutated = false;
  private portalsMutated = false;
  private readonly portalSources = new Set<string>();
  private readonly changedJobs = new Map<string, FinalizerChangedJob>();
  private countsDirty = false;
  private expiredDeactivated = 0;
  private beginDone = false;
  private finalized = false;

  constructor(private readonly deps: CrawlerRunFinalizerDeps) {}

  get hasMutations(): boolean {
    return this.careersMutated || this.portalsMutated || this.expiredDeactivated > 0;
  }

  get expiredCount(): number {
    return this.expiredDeactivated;
  }

  markCareersMutated(): void {
    this.careersMutated = true;
  }

  markPortalMutated(source?: string | null): void {
    this.portalsMutated = true;
    const s = typeof source === "string" ? source.trim() : "";
    if (s) this.portalSources.add(s);
  }

  markChangedJob(job: FinalizerChangedJob | null | undefined): void {
    if (!job) return;
    const key = changedJobKey(job);
    if (!key || this.changedJobs.has(key)) return;
    this.changedJobs.set(key, job);
  }

  markChangedJobs(jobs: ReadonlyArray<FinalizerChangedJob | null | undefined>): void {
    for (const job of jobs) this.markChangedJob(job);
  }

  markCountsDirty(): void {
    this.countsDirty = true;
  }

  markReconciliationClosed(closed: number): void {
    if (closed > 0) this.countsDirty = true;
  }

  /**
   * Run the single expiry sweep for the run BEFORE pipelines persist. Splitting
   * this out preserves the existing semantics (newly inserted jobs are not
   * immediately expired by the same pass that precedes them).
   */
  async begin(): Promise<number> {
    if (this.beginDone) return this.expiredDeactivated;
    this.beginDone = true;
    try {
      const count = await this.deps.expireJobs();
      this.expiredDeactivated = Math.max(0, count || 0);
      if (this.expiredDeactivated > 0) this.countsDirty = true;
    } catch (err: any) {
      console.warn(`[RunFinalizer] Expiry sweep failed (non-fatal): ${err?.message || err}`);
    }
    return this.expiredDeactivated;
  }

  /** Aggregated, idempotent run finalization. Never throws. */
  async finalize(): Promise<FinalizerSummary> {
    if (!this.beginDone) await this.begin();

    const summary: FinalizerSummary = {
      expiredDeactivated: this.expiredDeactivated,
      changedJobs: this.changedJobs.size,
      careersMutated: this.careersMutated,
      portalsMutated: this.portalsMutated,
      portalSources: [...this.portalSources],
      countsRefreshed: false,
      cacheInvalidated: false,
      enrichmentRan: false,
    };

    if (this.finalized) return summary;
    this.finalized = true;

    const changed = [...this.changedJobs.values()];

    if (changed.length > 0) {
      try {
        await this.deps.enrichStartups(changed);
        summary.enrichmentRan = true;
      } catch (err: any) {
        console.warn(`[RunFinalizer] Startup Radar enrichment failed (non-fatal): ${err?.message || err}`);
      }
    }

    if (this.countsDirty) {
      try {
        await this.deps.refreshActiveJobCounts();
        summary.countsRefreshed = true;
      } catch (err: any) {
        console.warn(`[RunFinalizer] activeJobCount refresh failed (non-fatal): ${err?.message || err}`);
      }
    }

    const expireTouchedBoth = this.expiredDeactivated > 0;
    const careers = this.careersMutated || expireTouchedBoth;
    const portals = this.portalsMutated || expireTouchedBoth;

    if (careers || portals) {
      try {
        await this.deps.invalidateCache({
          careers,
          portals,
          portalSources: [...this.portalSources],
        });
        summary.cacheInvalidated = true;
      } catch (err: any) {
        console.warn(`[RunFinalizer] Cache invalidation failed (non-fatal): ${err?.message || err}`);
      }
    }

    return summary;
  }
}

export function createDefaultFinalizerDeps(): CrawlerRunFinalizerDeps {
  return {
    expireJobs: async () =>
      (await import("../job-freshness")).markExpiredJobsInactive({ refreshCounts: false }),
    enrichStartups: async (jobs) =>
      (await import("../startup-radar/batch-enrichment")).syncStartupsFromJobBatch(jobs),
    refreshActiveJobCounts: async () =>
      (await import("../startup-radar/startup-ingestion")).refreshAllActiveJobCounts(),
    invalidateCache: async (input) =>
      (await import("../jobs-cache")).invalidateJobsCacheAfterMutation(input),
  };
}

export function createCrawlerRunFinalizer(
  deps: CrawlerRunFinalizerDeps = createDefaultFinalizerDeps()
): CrawlerRunFinalizer {
  return new CrawlerRunFinalizer(deps);
}
