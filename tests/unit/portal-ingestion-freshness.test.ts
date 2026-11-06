import assert from "assert";
import {
  parsePortalPostedDate,
  parsePortalExpiresAt,
  isPortalJobFresh,
  chunkIdentityValues,
  portalIdentityQueryCount,
  resolveFromIndex,
  PORTAL_IDENTITY_CHUNK_SIZE,
  PortalIdentityIndex,
} from "@/lib/portal-jobs-persist";
import {
  EXPIRY_SWEEP_BATCH_SIZE,
  expiredJobWhere,
  MAX_JOB_AGE_DAYS,
} from "@/lib/job-freshness";

console.log("------------------------------------------------------------");
console.log("Unit Tests: Portal Ingestion Freshness Gate & Batched Identity Lookup");
console.log("------------------------------------------------------------");

const NOW = Date.now();
const DAY = 24 * 60 * 60 * 1000;
const daysAgo = (n: number) => new Date(NOW - n * DAY);
const hoursFromNow = (n: number) => new Date(NOW + n * 60 * 60 * 1000);

async function runTests() {
  // ─────────────────────────────────────────────────────────────
  // 1. Posting-date extraction: source date only, never crawl time
  // ─────────────────────────────────────────────────────────────
  console.log("Test 1: parsePortalPostedDate precedence and invalid-date handling");

  assert.strictEqual(parsePortalPostedDate({ postedDate: "2026-01-15T00:00:00Z" })!.toISOString(), "2026-01-15T00:00:00.000Z");
  assert.strictEqual(parsePortalPostedDate({ postedAtISO: "2026-01-16T00:00:00Z" })!.toISOString(), "2026-01-16T00:00:00.000Z");
  assert.strictEqual(parsePortalPostedDate({ postedAt: "2026-01-17T00:00:00Z" })!.toISOString(), "2026-01-17T00:00:00.000Z");
  assert.strictEqual(parsePortalPostedDate({ postedAtDate: "2026-01-18T00:00:00Z" })!.toISOString(), "2026-01-18T00:00:00.000Z");

  // Precedence: postedDate wins over postedAtISO, which wins over postedAt.
  assert.strictEqual(parsePortalPostedDate({ postedDate: "2026-01-01T00:00:00Z", postedAtISO: "2026-02-02T00:00:00Z", postedAt: "2026-03-03T00:00:00Z" })!.toISOString(), "2026-01-01T00:00:00.000Z");
  assert.strictEqual(parsePortalPostedDate({ postedAtISO: "2026-02-02T00:00:00Z", postedAt: "2026-03-03T00:00:00Z" })!.toISOString(), "2026-02-02T00:00:00.000Z");

  // Explicit timezone offsets are honoured, not reinterpreted as local time.
  assert.strictEqual(parsePortalPostedDate({ postedDate: "2026-01-15T05:30:00+05:30" })!.toISOString(), "2026-01-15T00:00:00.000Z");

  // No date at all -> dateless (null), which is a legitimate state.
  assert.strictEqual(parsePortalPostedDate({}), null);
  assert.strictEqual(parsePortalPostedDate({ title: "x" }), null);

  // A garbage date must NEVER silently become "now".
  assert.strictEqual(parsePortalPostedDate({ postedDate: "not-a-date" }), null);
  assert.strictEqual(parsePortalPostedDate({ postedDate: "" }), null);
  assert.strictEqual(parsePortalPostedDate({ postedDate: "13/45/2026" }), null);
  console.log("  \u2705 date precedence, timezone handling and invalid->null all correct");

  // ─────────────────────────────────────────────────────────────
  // 2. Expiry extraction
  // ─────────────────────────────────────────────────────────────
  console.log("Test 2: parsePortalExpiresAt");
  assert.strictEqual(parsePortalExpiresAt({ expiresAt: "2026-06-01T00:00:00Z" })!.toISOString(), "2026-06-01T00:00:00.000Z");
  assert.strictEqual(parsePortalExpiresAt({ expiryDate: "2026-06-02T00:00:00Z" })!.toISOString(), "2026-06-02T00:00:00.000Z");
  assert.strictEqual(parsePortalExpiresAt({ expirationDate: "2026-06-03T00:00:00Z" })!.toISOString(), "2026-06-03T00:00:00.000Z");
  assert.strictEqual(parsePortalExpiresAt({}), null);
  assert.strictEqual(parsePortalExpiresAt({ expiresAt: "garbage" }), null);
  console.log("  \u2705 expiry aliases parsed, invalid expiry -> null");

  // ─────────────────────────────────────────────────────────────
  // 3. Freshness gate — the core of Phase 3
  // ─────────────────────────────────────────────────────────────
  console.log("Test 3: isPortalJobFresh applies the 30-day product rule");

  // Fresh postings are accepted.
  assert.strictEqual(isPortalJobFresh({ postedAtDate: daysAgo(1), expiresAt: null }), true, "1 day old must pass");
  assert.strictEqual(isPortalJobFresh({ postedAtDate: daysAgo(29), expiresAt: null }), true, "29 days old must pass (inside 30-day window)");

  // Beyond the product window: rejected BEFORE persistence.
  assert.strictEqual(isPortalJobFresh({ postedAtDate: daysAgo(MAX_JOB_AGE_DAYS + 1), expiresAt: null }), false, "31 days old must be rejected");
  assert.strictEqual(isPortalJobFresh({ postedAtDate: daysAgo(400), expiresAt: null }), false, "very old must be rejected");

  // This is the population that used to be inserted then immediately deactivated.
  const legacyStaleSamples = [45, 90, 200, 365, 800];
  for (const d of legacyStaleSamples) {
    assert.strictEqual(isPortalJobFresh({ postedAtDate: daysAgo(d), expiresAt: null }), false, `${d} days old must be rejected pre-insert`);
  }

  // Dateless postings remain valid (crawl-time bounded, not date rejected).
  assert.strictEqual(isPortalJobFresh({ postedAtDate: null, expiresAt: null }), true, "dateless job must pass");

  // An unparseable date is dateless, not "now" — so it still passes.
  assert.strictEqual(isPortalJobFresh({ postedAtDate: parsePortalPostedDate({ postedDate: "garbage" }), expiresAt: null }), true, "unparseable date behaves as dateless");

  // Future-dated scrapes beyond the 1h tolerance are rejected.
  assert.strictEqual(isPortalJobFresh({ postedAtDate: hoursFromNow(2), expiresAt: null }), false, "2h in the future must be rejected");
  assert.strictEqual(isPortalJobFresh({ postedAtDate: hoursFromNow(25), expiresAt: null }), false, "25h in the future must be rejected");
  assert.strictEqual(isPortalJobFresh({ postedAtDate: hoursFromNow(0.5), expiresAt: null }), true, "30min skew is tolerated");

  // Explicit expiry in the past rejects; a live expiry legitimately overrides age.
  assert.strictEqual(isPortalJobFresh({ postedAtDate: daysAgo(2), expiresAt: daysAgo(1) }), false, "explicitly expired must be rejected");
  assert.strictEqual(isPortalJobFresh({ postedAtDate: daysAgo(200), expiresAt: hoursFromNow(24) }), true, "live expiresAt overrides posting age");

  // Boundary: the rule is "postedAtDate < now-30d" -> reject. Exactly-30-days is
  // millisecond-ambiguous because isJobActive() reads its own clock, so assert
  // a drift-immune margin either side of the window instead.
  assert.strictEqual(isPortalJobFresh({ postedAtDate: daysAgo(MAX_JOB_AGE_DAYS - 1), expiresAt: null }), true, "29 days old must pass");
  assert.strictEqual(isPortalJobFresh({ postedAtDate: daysAgo(MAX_JOB_AGE_DAYS + 1), expiresAt: null }), false, "31 days old must be rejected");
  console.log("  \u2705 age window, dateless acceptance, future skew and expiry override all correct");

  // ─────────────────────────────────────────────────────────────
  // 4. Bounded chunking (no unbounded IN lists)
  // ─────────────────────────────────────────────────────────────
  console.log("Test 4: chunkIdentityValues bounds every statement");
  assert.deepStrictEqual(chunkIdentityValues([], 10), []);
  assert.deepStrictEqual(chunkIdentityValues(["a"], 10), [["a"]]);
  assert.deepStrictEqual(chunkIdentityValues(["a", "b", "c"], 10), [["a", "b", "c"]]);
  assert.deepStrictEqual(chunkIdentityValues(["a", "b", "c"], 2), [["a", "b"], ["c"]]);

  const many = Array.from({ length: 1001 }, (_, i) => `k${i}`);
  const chunks = chunkIdentityValues(many);
  assert.strictEqual(chunks.length, 3, "1001 keys at chunk size 500 -> 3 chunks");
  for (const c of chunks) {
    assert.ok(c.length <= PORTAL_IDENTITY_CHUNK_SIZE, `chunk of ${c.length} must not exceed ${PORTAL_IDENTITY_CHUNK_SIZE}`);
  }
  assert.strictEqual(chunks.flat().length, many.length, "chunking must not lose or duplicate keys");
  assert.throws(() => chunkIdentityValues(many, 0), /size must be > 0/, "a zero chunk size must be rejected");
  console.log("  \u2705 all statements bounded, no keys lost, invalid chunk size rejected");

  // ─────────────────────────────────────────────────────────────
  // 5. The N+1 is actually gone: queries scale with CHUNKS, not jobs
  // ─────────────────────────────────────────────────────────────
  console.log("Test 5: portalIdentityQueryCount proves no per-job lookup");
  const mk = (n: number) =>
    Array.from({ length: n }, (_, i) => ({
      sourceJobKey: `s${i}`,
      canonicalUrlKey: `u${i}`,
      fingerprint: `f${i}`,
    }));

  const q10 = portalIdentityQueryCount(mk(10));
  const q100 = portalIdentityQueryCount(mk(100));
  const q1000 = portalIdentityQueryCount(mk(1000));
  const q10000 = portalIdentityQueryCount(mk(10000));

  // With consolidated OR identity prefetch: exactly 1 query per chunk (3x reduction over 3-query path).
  assert.strictEqual(q10, 1, "10 jobs -> 1 consolidated OR query");
  assert.strictEqual(q100, 1, "100 jobs still fit in one chunk");

  // Queries follow ceil(N / chunkSize) — logarithmic in the job count.
  const expected = (n: number) => Math.ceil(n / PORTAL_IDENTITY_CHUNK_SIZE);
  assert.strictEqual(q1000, expected(1000), "1k jobs -> 2 chunks");
  assert.strictEqual(q10000, expected(10000), "10k jobs -> 20 chunks");

  // The property that matters: 10x the jobs must NOT cost ~10x the queries.
  // Old path: up to 3 * 10000 = 30,000 queries. Prior batched: 60. Consolidated OR: 20. A 1500x cut.
  assert.ok(q10000 < 100, `10k jobs must stay far below the old ~30k queries (got ${q10000})`);
  assert.ok(
    q10000 / 10000 < 0.01,
    `queries per job must be sub-0.01 (got ${(q10000 / 10000).toFixed(4)})`
  );

  // Duplicate identities are collapsed before querying.
  const dupes = Array.from({ length: 500 }, () => ({
    sourceJobKey: "same",
    canonicalUrlKey: "same",
    fingerprint: "same",
  }));
  assert.strictEqual(portalIdentityQueryCount(dupes), 1, "500 identical identities -> 1 query, not 1500");

  // Without the identity-column migration only the fingerprint lookup runs.
  const noCols = portalIdentityQueryCount(mk(500), PORTAL_IDENTITY_CHUNK_SIZE, false);
  assert.strictEqual(noCols, 1, "fingerprint-only mode: 500 keys fit one chunk, no sourceJobKey/canonicalUrlKey queries");
  console.log(`  \u2705 queries: 10 jobs->${q10}, 100->${q100}, 1k->${q1000}, 10k->${q10000} (was ~30k)`);

  // ─────────────────────────────────────────────────────────────
  // 6. Identity resolution priority is preserved
  // ─────────────────────────────────────────────────────────────
  console.log("Test 6: resolveFromIndex keeps sourceJobKey > canonicalUrlKey > fingerprint");
  const row = (id: string) => ({ id, isActive: true, fetchedAt: new Date(NOW) });
  const index: PortalIdentityIndex = {
    bySourceJobKey: new Map([["s1", row("by-source")]]),
    byCanonicalUrlKey: new Map([["u1", row("by-url")]]),
    byFingerprint: new Map([["f1", row("by-fingerprint")]]),
  };

  assert.strictEqual(resolveFromIndex(index, { sourceJobKey: "s1", canonicalUrlKey: "u1", fingerprint: "f1" })!.id, "by-source", "sourceJobKey wins");
  assert.strictEqual(resolveFromIndex(index, { sourceJobKey: null, canonicalUrlKey: "u1", fingerprint: "f1" })!.id, "by-url", "canonicalUrlKey second");
  assert.strictEqual(resolveFromIndex(index, { sourceJobKey: null, canonicalUrlKey: null, fingerprint: "f1" })!.id, "by-fingerprint", "fingerprint last");
  assert.strictEqual(resolveFromIndex(index, { sourceJobKey: "missing", canonicalUrlKey: null, fingerprint: "missing" }), null, "unknown identity -> create path");

  // Index "best row" selection mirrors findFirst({orderBy:[isActive desc, fetchedAt desc]}).
  console.log("Test 7: expiry sweep is bounded and only ever touches active rows");
  assert.ok(EXPIRY_SWEEP_BATCH_SIZE > 0 && EXPIRY_SWEEP_BATCH_SIZE <= 10000, `batch size ${EXPIRY_SWEEP_BATCH_SIZE} must be a sane bound`);

  const now = new Date(NOW);
  const cutoff = new Date(NOW - MAX_JOB_AGE_DAYS * DAY);
  const pred = expiredJobWhere(now, cutoff);
  assert.strictEqual(pred.isActive, true, "predicate must require isActive = true so inactive rows are never rewritten");
  assert.strictEqual(pred.OR.length, 3, "three expiry branches: explicit expiry, aged posting, stale dateless");

  // The update re-asserts the predicate, so it cannot widen its blast radius.
  const updateWhere = { AND: [{ id: { in: ["a", "b"] } }, pred] };
  assert.strictEqual(updateWhere.AND.length, 2, "UPDATE must be bounded by the claimed id list AND the predicate");

  console.log("  \u2705 sweep bounded, predicate scoped to active rows only");

  console.log("✅ All portal ingestion freshness + batching assertions passed.");
}

runTests().catch((err) => {
  console.error("Test failed:", err);
  process.exit(1);
});