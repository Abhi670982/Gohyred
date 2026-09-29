import assert from "assert";
import {
  getJobsVersion,
  bumpJobsVersion,
  getSourceVersion,
  bumpSourceVersion,
} from "@/lib/jobs-cache";

console.log("------------------------------------------------------------");
console.log("Running Unit Tests: Jobs-Cache Version Micro-Cache");
console.log("------------------------------------------------------------");

/**
 * Contract under test (no Redis configured in unit env → dev-memory path):
 *
 * 1. getJobsVersion/getSourceVersion return "0" with no data.
 * 2. bumpJobsVersion/bumpSourceVersion increment monotonically and the next
 *    get() reflects the bump IMMEDIATELY (synchronous local-cache refresh —
 *    the invalidating process must never read back its own stale version).
 * 3. Repeated get() calls within the micro-cache TTL resolve from the local
 *    cache (same value, no re-fetch needed) — the property that removes one
 *    sequential Redis round trip from every /api/jobs + /api/portal-jobs hit.
 * 4. get() after TTL expiry still resolves correctly (falls back to store).
 */

async function runTests() {
  // ── 1. Baseline ────────────────────────────────────────────────────────
  const initialGlobal = await getJobsVersion();
  const initialSource = await getSourceVersion("careers");
  assert.strictEqual(typeof initialGlobal, "string", "global version must be a string");
  assert.strictEqual(typeof initialSource, "string", "source version must be a string");
  console.log(`✅ 1. Baseline versions readable (global=${initialGlobal}, careers=${initialSource})`);

  // ── 2. Bump then immediate read ────────────────────────────────────────
  const bumpedGlobal = await bumpJobsVersion();
  assert.strictEqual(
    await getJobsVersion(),
    bumpedGlobal,
    "getJobsVersion must reflect the bump immediately (synchronous refresh)"
  );

  const bumpedSource = await bumpSourceVersion("careers");
  assert.strictEqual(
    await getSourceVersion("careers"),
    bumpedSource,
    "getSourceVersion must reflect the bump immediately (synchronous refresh)"
  );
  console.log(`✅ 2. Bump → immediate read consistency (global=${bumpedGlobal}, careers=${bumpedSource})`);

  // ── 3. Read-back stability within TTL ──────────────────────────────────
  const a = await getJobsVersion();
  const b = await getJobsVersion();
  assert.strictEqual(a, b, "repeated reads within TTL must return the cached version");
  assert.strictEqual(a, bumpedGlobal, "cached version must equal the last bump");
  console.log("✅ 3. Repeated reads stable within the micro-cache TTL");

  // ── 4. Independent source namespaces ───────────────────────────────────
  const portalsBefore = await getSourceVersion("portals");
  const careersBefore = await getSourceVersion("careers");
  await bumpSourceVersion("portals");
  assert.strictEqual(
    await getSourceVersion("careers"),
    careersBefore,
    "bumping portals must not touch the careers namespace"
  );
  const portalsAfter = await getSourceVersion("portals");
  assert.strictEqual(
    parseInt(portalsAfter, 10),
    parseInt(portalsBefore, 10) + 1,
    "portals version must have advanced by exactly one bump"
  );
  console.log("✅ 4. Source namespaces are independent (careers vs portals)");

  console.log("------------------------------------------------------------");
  console.log("✅ All jobs-cache version micro-cache tests passed");
  console.log("------------------------------------------------------------");
}

runTests().catch((err) => {
  console.error("❌ Test failed:", err);
  process.exit(1);
});
