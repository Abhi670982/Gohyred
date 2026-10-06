/**
 * Integration test safety guard.
 *
 * Several tests in this folder are NOT safe to run unconditionally, because
 * their side effects land on whatever DATABASE_URL / REDIS_URL the environment
 * points at — which in CI and on developer machines is frequently the PRODUCTION
 * database and Redis.
 *
 * Two known hazards:
 *   1. WRITE + ENQUEUE: tests that call prisma.<model>.create/deleteMany and then
 *      drive code paths that call enqueueCrawlJob(). This can enqueue REAL crawl
 *      jobs and can hang for many minutes waiting on the queue/DB.
 *   2. REAL REDIS QUEUE: tests that call getCrawlQueue() and inspect or register
 *      repeatable jobs. These mutate (or depend on) live scheduler state.
 *
 * Policy implemented here:
 *   - By default these tests REFUSE TO RUN and exit 0 with a clear SKIP notice,
 *     so a blanket `run all integration tests` sweep cannot touch production.
 *   - Opting in is explicit and per-run via INTEGRATION_WRITE_TESTS=1.
 *   - The guard also refuses to run when the target looks like production even
 *     if the flag is set, unless INTEGRATION_ALLOW_PRODUCTION=1 is ALSO set.
 *     That keeps an accidental `set` on a prod machine from doing damage.
 */

const WRITE_FLAG = "INTEGRATION_WRITE_TESTS";
const PRODUCTION_FLAG = "INTEGRATION_ALLOW_PRODUCTION";

/** Heuristics that indicate the configured database/Redis is production. */
function looksLikeProduction(): boolean {
  const url = process.env.DATABASE_URL || process.env.REDIS_URL || "";
  if (!url) return false;
  return /prod|production|live|primary|main-cluster|rds\.|rediss:\/\//i.test(url);
}

export interface IntegrationGuardOptions {
  /** Human-readable label used in the skip/opt-in output. */
  label: string;
  /** Why this specific test needs the opt-in. */
  reasons: string[];
}

/**
 * Returns true when the test may proceed. Prints a SKIP notice and returns
 * false otherwise — the caller is expected to skip its body.
 */
export function allowUnsafeIntegrationTest(options: IntegrationGuardOptions): boolean {
  const { label, reasons } = options;

  if (process.env[WRITE_FLAG] !== "1") {
    console.log("============================================================");
    console.log(`SKIPPED (opt-in required): ${label}`);
    console.log(`  Set ${WRITE_FLAG}=1 to run it explicitly.`);
    console.log("  Reasons it is gated:");
    for (const reason of reasons) console.log(`   - ${reason}`);
    console.log("============================================================");
    return false;
  }

  if (looksLikeProduction() && process.env[PRODUCTION_FLAG] !== "1") {
    console.log("============================================================");
    console.log(`SKIPPED (refusing production): ${label}`);
    console.log(`  DATABASE_URL/REDIS_URL looks like production.`);
    console.log(`  Re-run with ${PRODUCTION_FLAG}=1 only if that is intended.`);
    console.log("============================================================");
    return false;
  }

  console.log(`⚠️  RUNNING UNSAFE INTEGRATION TEST: ${label}`);
  for (const reason of reasons) console.log(`   - ${reason}`);
  return true;
}