import assert from "assert";

// ─────────────────────────────────────────────────────────────────────────────
// Crawler run-level finalizer — offline contract tests.
//
// The finalizer owns the cross-cutting side effects of ONE orchestrated crawl:
//   one expiry sweep → changed-jobs enrichment → count refresh (if dirty) →
//   ONE jobs-cache version bump.
//
// All dependencies are injected, so this file touches NO PostgreSQL, NO Redis
// and NO BullMQ. Pipelines only REPORT mutations; the finalizer performs the
// work exactly once and is idempotent.
// ─────────────────────────────────────────────────────────────────────────────

import {
  CrawlerRunFinalizer,
  type CrawlerRunFinalizerDeps,
  type FinalizerChangedJob,
} from "@/lib/crawler-orchestrator/run-finalizer";

console.log("------------------------------------------------------------");
console.log("Running Unit Tests: Crawler Run Finalizer");
console.log("------------------------------------------------------------");

interface Counters {
  expire: number;
  enrich: number;
  refresh: number;
  invalidate: number;
  enrichedJobs: FinalizerChangedJob[];
  invalidateArgs: Array<{ careers?: boolean; portals?: boolean; portalSources?: string[] }>;
}

function makeFinalizer(overrides: Partial<CrawlerRunFinalizerDeps> = {}) {
  const counters: Counters = {
    expire: 0,
    enrich: 0,
    refresh: 0,
    invalidate: 0,
    enrichedJobs: [],
    invalidateArgs: [],
  };
  const deps: CrawlerRunFinalizerDeps = {
    expireJobs: async () => {
      counters.expire++;
      return 0;
    },
    enrichStartups: async (jobs) => {
      counters.enrich++;
      counters.enrichedJobs.push(...jobs);
      return { startupsCreated: 1, startupsUpdated: 0 };
    },
    refreshActiveJobCounts: async () => {
      counters.refresh++;
    },
    invalidateCache: async (input) => {
      counters.invalidate++;
      counters.invalidateArgs.push(input);
    },
    ...overrides,
  };
  return { finalizer: new CrawlerRunFinalizer(deps), counters };
}

const noopDeps = (counters: Counters): Partial<CrawlerRunFinalizerDeps> => ({
  expireJobs: async () => {
    counters.expire++;
    return 0;
  },
  enrichStartups: async (jobs) => {
    counters.enrich++;
    counters.enrichedJobs.push(...jobs);
  },
  refreshActiveJobCounts: async () => {
    counters.refresh++;
  },
  invalidateCache: async (input) => {
    counters.invalidate++;
    counters.invalidateArgs.push(input);
  },
});
void noopDeps;

async function runTests() {
  // ── 1. A no-mutation run performs NO work and NO cache bump ──────────────
  {
    const { finalizer, counters } = makeFinalizer();
    const n = await finalizer.begin();
    assert.strictEqual(n, 0, "begin() returns 0 when nothing expired");
    const summary = await finalizer.finalize();
    assert.strictEqual(counters.expire, 1, "expiry sweep runs exactly once");
    assert.strictEqual(counters.invalidate, 0, "no cache bump when nothing mutated");
    assert.strictEqual(counters.enrich, 0, "no enrichment when nothing changed");
    assert.strictEqual(counters.refresh, 0, "no count refresh when nothing changed");
    assert.strictEqual(summary.cacheInvalidated, false);
  }

  // ── 2. begin() expiry marks counts dirty and touches BOTH caches ─────────
  {
    const { finalizer, counters } = makeFinalizer({
      expireJobs: async () => {
        counters.expire++;
        return 5;
      },
    });
    const n = await finalizer.begin();
    assert.strictEqual(n, 5, "begin() reports expired count");
    await finalizer.finalize();
    assert.strictEqual(counters.refresh, 1, "expiry > 0 triggers exactly one count refresh");
    assert.strictEqual(counters.invalidate, 1, "expiry triggers exactly one cache bump");
    const args = counters.invalidateArgs[0];
    assert.strictEqual(args.careers, true, "expiry invalidates careers cache");
    assert.strictEqual(args.portals, true, "expiry invalidates portals cache");
  }

  // ── 3. begin() is idempotent (one sweep even if called twice) ────────────
  {
    const { finalizer, counters } = makeFinalizer();
    await finalizer.begin();
    await finalizer.begin();
    await finalizer.finalize();
    assert.strictEqual(counters.expire, 1, "begin() sweeps once");
  }

  // ── 4. finalize() runs begin() implicitly when not called ────────────────
  {
    const { finalizer, counters } = makeFinalizer();
    await finalizer.finalize();
    assert.strictEqual(counters.expire, 1, "finalize() performs the sweep if begin() was skipped");
  }

  // ── 5. Changed jobs are enriched ONCE, deduped by id / stable key ────────
  {
    const { finalizer, counters } = makeFinalizer();
    finalizer.markChangedJob({ id: "a", company: "Acme", title: "Dev", location: "Pune", source: "linkedin" });
    finalizer.markChangedJob({ id: "a", company: "Acme", title: "Dev", location: "Pune", source: "linkedin" });
    // Same stable key (no id) as the next → deduped by company+title+location+source.
    finalizer.markChangedJob({ company: "Beta", title: "QA", location: "Delhi", source: "naukri" });
    finalizer.markChangedJob({ company: "Beta", title: "QA", location: "Delhi", source: "naukri" });
    finalizer.markPortalMutated("linkedin");
    finalizer.markPortalMutated("naukri");

    const summary = await finalizer.finalize();
    assert.strictEqual(summary.changedJobs, 2, "duplicate changes collapse to 2 unique jobs");
    assert.strictEqual(counters.enrich, 1, "enrichment runs exactly once for the run");
    assert.strictEqual(counters.enrichedJobs.length, 2, "only unique changed jobs are enriched");
    assert.strictEqual(counters.invalidate, 1, "one cache bump for the whole run");
    const args = counters.invalidateArgs[0];
    assert.strictEqual(args.careers, false, "portal-only run does not touch careers flag");
    assert.strictEqual(args.portals, true, "portal mutation sets portals flag");
    assert.deepStrictEqual([...args.portalSources!].sort(), ["linkedin", "naukri"]);
  }

  // ── 6. markReconciliationClosed(0) does NOT dirty counts ─────────────────
  {
    const { finalizer, counters } = makeFinalizer();
    finalizer.markCareersMutated();
    finalizer.markReconciliationClosed(0);
    await finalizer.finalize();
    assert.strictEqual(counters.refresh, 0, "zero closures do not force a count refresh");
    assert.strictEqual(counters.invalidate, 1, "careers mutation still bumps the cache");
    assert.strictEqual(counters.invalidateArgs[0].careers, true);
  }

  // ── 7. Closures + retention dirty counts → exactly one refresh ───────────
  {
    const { finalizer, counters } = makeFinalizer();
    finalizer.markReconciliationClosed(3);
    finalizer.markCountsDirty();
    await finalizer.finalize();
    assert.strictEqual(counters.refresh, 1, "counts refresh exactly once despite two dirty signals");
  }

  // ── 8. finalize() is idempotent — a second call performs no extra work ───
  {
    const { finalizer, counters } = makeFinalizer();
    finalizer.markPortalMutated("linkedin");
    finalizer.markChangedJob({ id: "x", company: "Acme", title: "Dev", location: "Pune", source: "linkedin" });
    await finalizer.finalize();
    await finalizer.finalize();
    assert.strictEqual(counters.enrich, 1, "enrichment not repeated");
    assert.strictEqual(counters.invalidate, 1, "cache bump not repeated");
  }

  // ── 9. Error isolation: a failing enrichment must not block invalidation ─
  {
    const { finalizer, counters } = makeFinalizer({
      enrichStartups: async () => {
        counters.enrich++;
        throw new Error("enrichment boom");
      },
    });
    finalizer.markPortalMutated("linkedin");
    finalizer.markChangedJob({ id: "x", company: "Acme", title: "Dev", location: "Pune", source: "linkedin" });
    const summary = await finalizer.finalize();
    assert.strictEqual(counters.invalidate, 1, "cache still invalidated after enrichment failure");
    assert.strictEqual(summary.enrichmentRan, false, "failed enrichment is reported honestly");
    assert.strictEqual(summary.cacheInvalidated, true);
  }

  // ── 10. Error isolation: failing expiry/counts/cache never throws ────────
  {
    const { finalizer, counters } = makeFinalizer({
      expireJobs: async () => {
        counters.expire++;
        throw new Error("expiry boom");
      },
      refreshActiveJobCounts: async () => {
        counters.refresh++;
        throw new Error("counts boom");
      },
      invalidateCache: async () => {
        counters.invalidate++;
        throw new Error("cache boom");
      },
    });
    finalizer.markPortalMutated("linkedin");
    const summary = await finalizer.finalize();
    assert.strictEqual(counters.expire, 1);
    assert.strictEqual(summary.cacheInvalidated, false, "cache failure is reported, not thrown");
  }

  // ── 11. markChangedJobs bulk path ────────────────────────────────────────
  {
    const { finalizer, counters } = makeFinalizer();
    finalizer.markChangedJobs([
      { id: "1", company: "Acme", title: "A", location: "Pune", source: "careers" },
      { id: "2", company: "Beta", title: "B", location: "Delhi", source: "careers" },
      null,
      undefined,
    ]);
    finalizer.markCareersMutated();
    await finalizer.finalize();
    assert.strictEqual(counters.enrichedJobs.length, 2, "null/undefined entries are ignored");
    assert.strictEqual(counters.invalidateArgs[0].careers, true);
    assert.strictEqual(counters.invalidateArgs[0].portals, false, "careers-only run does not set portals");
  }

  console.log(`crawler-run-finalizer.test.ts: all assertions passed`);
}

runTests().catch((err) => {
  console.error("crawler-run-finalizer.test.ts FAILED");
  console.error(err);
  process.exit(1);
});
