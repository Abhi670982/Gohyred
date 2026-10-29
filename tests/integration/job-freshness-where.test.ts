import assert from "assert";

// ─────────────────────────────────────────────────────────────────────────────
// Job freshness + reconciliation mass-close guards — offline contract tests.
//
// 1. getActiveJobWhereClause() must mirror isJobActive() EXACTLY. A minimal
//    evaluator interprets the emitted Prisma clause for representative rows and
//    asserts both agree — this would have caught the previous doc/impl drift.
// 2. shouldSkipMassClosure() must only trip on large, ~total closures.
//
// No DB / Redis / network is touched (prisma is imported lazily by the module
// under test and never called).
// ─────────────────────────────────────────────────────────────────────────────

import { isJobActive, getActiveJobWhereClause, MAX_JOB_AGE_DAYS } from "@/lib/job-freshness";
import { PrismaClient, PrismaClientValidationError } from "@prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";
import { Pool } from "pg";
import {
  shouldSkipMassClosure,
  RECONCILE_MASS_CLOSE_RATIO,
  RECONCILE_MIN_CANDIDATES_FOR_GUARD,
} from "@/lib/job-reconciliation";

console.log("------------------------------------------------------------");
console.log("Running Unit Tests: Job Freshness Where-Clause + Mass-Close Guard");
console.log("------------------------------------------------------------");

const DAY = 24 * 60 * 60 * 1000;

/** Minimal evaluator for the operators getActiveJobWhereClause() emits. */
function evalClause(clause: any, job: any): boolean {
  if (!clause) return false;
  if (clause.isActive !== undefined && (job.isActive ?? null) !== clause.isActive) return false;
  if (Array.isArray(clause.AND) && !clause.AND.every((c: any) => evalClause(c, job))) return false;
  if (Array.isArray(clause.OR) && !clause.OR.some((c: any) => evalClause(c, job))) return false;

  for (const key of ["expiresAt", "postedAtDate", "fetchedAt"] as const) {
    if (!(key in clause)) continue;
    const cond = clause[key];
    const val = job[key] ?? null;

    if (cond === null) {
      if (val !== null) return false;
      continue;
    }
    if (typeof cond === "object") {
      if ("not" in cond) {
        if (cond.not === null && val === null) return false;
      }
      const time = val === null ? null : new Date(val).getTime();
      if (cond.gte !== undefined && (time === null || time < cond.gte.getTime())) return false;
      if (cond.lte !== undefined && (time === null || time > cond.lte.getTime())) return false;
      if (cond.gt !== undefined && (time === null || time <= cond.gt.getTime())) return false;
      if (cond.lt !== undefined && (time === null || time >= cond.lt.getTime())) return false;
      continue;
    }
    if (val !== cond) return false;
  }
  return true;
}

async function runTests() {
  const now = Date.now();
  const where = getActiveJobWhereClause();

  // ── 1. Structural shape: one canonical active condition ───────────────────
  assert.strictEqual(where.isActive, true, "clause requires isActive=true");
  assert.ok(Array.isArray(where.AND) && where.AND.length === 3, "clause has the 3 expected AND branches");
  assert.ok(
    where.AND[2].OR.some((o: any) => o && o.expiresAt && o.expiresAt.not === null),
    "freshness branch bypasses age bound when an explicit expiry exists"
  );
  assert.ok(
    where.AND[2].OR.some((o: any) => o && o.postedAtDate === null && o.fetchedAt && o.fetchedAt.gte),
    "dateless jobs are bounded by fetchedAt"
  );

  // ── 2. additionalWhere wraps inside a top-level AND ───────────────────────
  const wrapped = getActiveJobWhereClause({ source: "careers" });
  assert.ok(Array.isArray(wrapped.AND) && wrapped.AND.length === 2, "additionalWhere is ANDed with the active condition");
  assert.strictEqual(wrapped.AND[1].source, "careers");

  // ── 3. getActiveJobWhereClause mirrors isJobActive for representative rows
  const fixtures: Array<{ name: string; job: any }> = [
    {
      name: "active dated 5d, no expiry, fetched 1d ago",
      job: { isActive: true, postedAtDate: new Date(now - 5 * DAY), expiresAt: null, fetchedAt: new Date(now - 1 * DAY) },
    },
    {
      name: "active dated 45d (stale)",
      job: { isActive: true, postedAtDate: new Date(now - 45 * DAY), expiresAt: null, fetchedAt: new Date(now) },
    },
    {
      name: "dateless fetched 5d ago",
      job: { isActive: true, postedAtDate: null, expiresAt: null, fetchedAt: new Date(now - 5 * DAY) },
    },
    {
      name: "dateless fetched 45d ago (stale)",
      job: { isActive: true, postedAtDate: null, expiresAt: null, fetchedAt: new Date(now - 45 * DAY) },
    },
    {
      name: "future-dated +3d (suspicious)",
      job: { isActive: true, postedAtDate: new Date(now + 3 * DAY), expiresAt: null, fetchedAt: new Date(now) },
    },
    {
      name: "explicit future expiry overrides old date",
      job: { isActive: true, postedAtDate: new Date(now - 100 * DAY), expiresAt: new Date(now + 10 * DAY), fetchedAt: new Date(now) },
    },
    {
      name: "explicit past expiry",
      job: { isActive: true, postedAtDate: new Date(now - 1 * DAY), expiresAt: new Date(now - 1 * DAY), fetchedAt: new Date(now) },
    },
    {
      name: "inactive",
      job: { isActive: false, postedAtDate: new Date(now - 1 * DAY), expiresAt: null, fetchedAt: new Date(now) },
    },
  ];

  for (const { name, job } of fixtures) {
    const expected = isJobActive(job);
    const actual = evalClause(where, job);
    assert.strictEqual(
      actual,
      expected,
      `where-clause vs isJobActive mismatch for "${name}" (expected ${expected}, got ${actual})`
    );
  }

  // ── 4. MAX_JOB_AGE_DAYS stays the shared age constant ────────────────────
  assert.strictEqual(MAX_JOB_AGE_DAYS, 30, "max job age constant unchanged");

  // ── 5. Mass-close guard only trips on large, near-total closures ─────────
  assert.strictEqual(RECONCILE_MASS_CLOSE_RATIO, 0.8, "ratio threshold is 0.8");
  assert.strictEqual(RECONCILE_MIN_CANDIDATES_FOR_GUARD, 20, "min candidate floor is 20");

  assert.strictEqual(shouldSkipMassClosure(0, 0), false, "nothing to close");
  assert.strictEqual(shouldSkipMassClosure(10, 9), false, "small sources bypass the guard even at 90%");
  assert.strictEqual(shouldSkipMassClosure(50, 10), false, "20% closure is normal turnover");
  assert.strictEqual(shouldSkipMassClosure(50, 40), false, "exactly 80% is not > threshold");
  assert.strictEqual(shouldSkipMassClosure(50, 41), true, "81% of a large source is suspicious");
  assert.strictEqual(shouldSkipMassClosure(50, 50), true, "100% closure of a large board is skipped");
  assert.strictEqual(shouldSkipMassClosure(19, 19), false, "below the min-candidate floor the guard stays off");

  // ── 6. REGRESSION: getActiveJobWhereClause() must pass Prisma 7 client     ─
  //    validation. Prisma 7 rejects a literal `null` compared against a
  //    non-nullable field with PrismaClientValidationError
  //    ("Argument `fetchedAt` is missing") BEFORE any DB round trip — that bug
  //    made every jobs listing fall back to "No jobs found" (commit history:
  //    a leaf `{ postedAtDate: null, fetchedAt: null }` was added under
  //    Prisma 7; fetchedAt is NOT NULL DEFAULT now() so that state cannot
  //    exist). We run the GENERATED client's own validation over the exact
  //    query shapes the site issues, against an unreachable local endpoint:
  //    a successful validation attempt can only fail with a CONNECTION error,
  //    never a structural PrismaClientValidationError.
  const valPool = new Pool({
    connectionString: "postgresql://invalid:invalid@127.0.0.1:1/none",
    connectionTimeoutMillis: 300,
  });
  const valClient = new PrismaClient({ adapter: new PrismaPg(valPool) } as any);

  const nowMs = Date.now();
  const validationQueries: Array<{ name: string; args: Record<string, unknown> }> = [
    {
      name: "bare active clause (__ clarity) → findMany",
      args: { where: getActiveJobWhereClause(), take: 1 },
    },
    {
      name: "portal-jobs first-page query shape (clause + source filter)",
      args: {
        where: getActiveJobWhereClause({ source: "linkedin" }),
        orderBy: [{ postedAtDate: { sort: "desc", nulls: "last" } }, { id: "desc" }],
        take: 21,
      },
    },
    {
      name: "portal-jobs cursor-continuation query shape (keyset where ANDed)",
      args: {
        where: {
          AND: [
            getActiveJobWhereClause({ source: "linkedin" }),
            {
              OR: [
                {
                  AND: [
                    { postedAtDate: { not: null } },
                    {
                      OR: [
                        { postedAtDate: { lt: new Date(nowMs - DAY) } },
                        { postedAtDate: new Date(nowMs - DAY), id: { lt: "cursor-id" } },
                      ],
                    },
                  ],
                },
                { postedAtDate: null },
              ],
            },
          ],
        },
        orderBy: [{ postedAtDate: { sort: "desc", nulls: "last" } }, { id: "desc" }],
        take: 21,
      },
    },
    {
      name: "portal counts shape → groupBy",
      args: {
        by: ["source"],
        where: { AND: [getActiveJobWhereClause({ source: { in: ["linkedin", "indeed", "glassdoor"] } })] },
        _count: { id: true },
      },
    },
  ];

  for (const q of validationQueries) {
    const isGroupBy = q.args.by !== undefined;
    try {
      // No DB is reachable — a passing validation attempt rejects with a
      // connection error, and that (NOT a validation error) is the only
      // acceptable failure mode.
      const exec = isGroupBy
        ? (valClient.job.groupBy as any)(q.args)
        : (valClient.job.findMany as any)(q.args);
      await exec;
      assert.fail(`${q.name}: unreachable-DB query must not succeed`);
    } catch (err: any) {
      assert.ok(
        !(err instanceof PrismaClientValidationError),
        `${q.name}: clause failed Prisma 7 client validation → ${String(err?.message || err).split("\n").filter(Boolean).slice(-1)[0]}`
      );
    }
  }

  // Structural dead-leaf guard: no literal `null` may be compared against
  // fetchedAt (a non-nullable column) anywhere in the emitted clause.
  const dump = JSON.stringify(where);
  assert.ok(!dump.includes('"fetchedAt":null'), "emitted clause must never compare fetchedAt to literal null");

  try {
    await valClient.$disconnect();
    await valPool.end();
  } catch { /* unreachable endpoint teardown is best-effort */ }

  console.log(`job-freshness-where.test.ts: all assertions passed`);
}

runTests().catch((err) => {
  console.error("job-freshness-where.test.ts FAILED");
  console.error(err);
  process.exit(1);
});
