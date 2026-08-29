/**
 * Phase 1 Runtime Verification Script
 *
 * Measures actual data distribution, query performance, and confirms
 * the department pre-filter is working correctly.
 *
 * Usage: npx tsx scripts/verify-phase1.ts
 */

import { prisma } from "../src/lib/prisma";
import { getActiveJobWhereClause } from "../src/lib/job-freshness";
import { MATCH_CANDIDATE_SELECT, JOB_LIST_SELECT } from "../src/lib/pipeline";
import { dedupeDbJobs } from "../src/lib/job-identity";
import { classifyUserDepartment, DEPARTMENTS } from "../src/lib/departments";

async function main() {
  console.log("═══════════════════════════════════════════════════════");
  console.log("  Phase 1 Runtime Verification — Match My Skills");
  console.log("═══════════════════════════════════════════════════════\n");

  // ── 1. Total Active Jobs ──────────────────────────────────────────────
  console.log("─── 1. JOB DATA DISTRIBUTION ───────────────────────\n");
  const totalJobs = await prisma.job.count({ where: { isActive: true } });
  console.log(`  Total active jobs:              ${totalJobs}`);

  const activeJobs = await prisma.job.count({
    where: getActiveJobWhereClause(),
  });
  console.log(`  Active + fresh (30-day window): ${activeJobs}`);

  // ── 2. Department Distribution ────────────────────────────────────────
  console.log("\n─── 2. DEPARTMENT DISTRIBUTION ──────────────────────\n");

  // Count jobs per department (among active+fresh jobs)
  const deptCounts = await prisma.job.groupBy({
    by: ["department"],
    where: getActiveJobWhereClause(),
    _count: { id: true },
    orderBy: { _count: { id: "desc" } },
  });

  let totalWithDept = 0;
  let totalNullDept = 0;
  for (const d of deptCounts) {
    const dept = d.department ?? "NULL";
    const count = d._count.id;
    if (d.department === null) {
      totalNullDept = count;
    } else {
      totalWithDept += count;
    }
    console.log(`  ${dept.padEnd(20)} ${count.toLocaleString()}`);
  }
  console.log(`  ${"─".repeat(35)}`);
  console.log(`  WITH department:    ${totalWithDept.toLocaleString()}`);
  console.log(`  NULL department:    ${totalNullDept.toLocaleString()}`);
  console.log(
    `  Coverage:           ${((totalWithDept / (totalWithDept + totalNullDept)) * 100).toFixed(1)}%`
  );

  // ── 3. Profile Department Distribution ────────────────────────────────
  console.log("\n─── 3. PROFILE DEPARTMENT DISTRIBUTION ──────────────\n");

  const profileDeptCounts = await prisma.profile.groupBy({
    by: ["department"],
    _count: { id: true },
    orderBy: { _count: { id: "desc" } },
  });

  let profilesTotalWithDept = 0;
  let profilesTotalNull = 0;
  for (const d of profileDeptCounts) {
    const dept = d.department ?? "NULL";
    const count = d._count.id;
    if (d.department === null) {
      profilesTotalNull = count;
    } else {
      profilesTotalWithDept += count;
    }
  }
  console.log(`  Profiles with department:  ${profilesTotalWithDept.toLocaleString()}`);
  console.log(`  Profiles without (NULL):   ${profilesTotalNull.toLocaleString()}`);

  // ── 4. Query Performance: WITH vs WITHOUT Department Filter ───────────
  console.log("\n─── 4. QUERY PERFORMANCE COMPARISON ─────────────────\n");

  // A) WITHOUT department filter (OLD behavior)
  const oldStart = performance.now();
  const oldJobs = await prisma.job.findMany({
    where: getActiveJobWhereClause(),
    select: MATCH_CANDIDATE_SELECT,
    orderBy: { postedAtDate: "desc" },
  });
  const oldTime = performance.now() - oldStart;
  const { unique: oldDeduped } = dedupeDbJobs(oldJobs);
  console.log(`  WITHOUT department filter:`);
  console.log(`    Rows returned:   ${oldJobs.length.toLocaleString()}`);
  console.log(`    After dedup:     ${oldDeduped.length.toLocaleString()}`);
  console.log(`    Query time:      ${oldTime.toFixed(0)}ms`);

  // B) WITH department filter — simulate for each common department
  console.log(`\n  WITH department filter (per department):`);
  console.log(`  ${"Department".padEnd(20)} ${"Candidates".padEnd(12)} ${"Time (ms)".padEnd(12)} ${"Reduction"}`);
  console.log(`  ${"─".repeat(55)}`);

  for (const dept of [...DEPARTMENTS, null]) {
    const additionalWhere: Record<string, any> = {};
    if (dept) {
      additionalWhere.OR = [{ department: dept }, { department: null }];
    }

    const start = performance.now();
    const jobs = await prisma.job.findMany({
      where: getActiveJobWhereClause(additionalWhere),
      select: MATCH_CANDIDATE_SELECT,
      orderBy: { postedAtDate: "desc" },
    });
    const time = performance.now() - start;
    const { unique: deduped } = dedupeDbJobs(jobs);
    const reduction = (
      ((oldDeduped.length - deduped.length) / oldDeduped.length) *
      100
    ).toFixed(1);

    console.log(
      `  ${(dept ?? "NULL").padEnd(20)} ${deduped.length.toLocaleString().padEnd(12)} ${time.toFixed(0).padEnd(12)} ${reduction}%`
    );
  }

  // ── 5. Verify SELECT projection fields ───────────────────────────────
  console.log("\n─── 5. SELECT PROJECTION VERIFICATION ───────────────\n");

  const oldFields = Object.keys(JOB_LIST_SELECT).filter(
    (k) => (JOB_LIST_SELECT as any)[k] === true
  );
  const newFields = Object.keys(MATCH_CANDIDATE_SELECT).filter(
    (k) => (MATCH_CANDIDATE_SELECT as any)[k] === true
  );
  const excludedFields = oldFields.filter((f) => !newFields.includes(f));

  console.log(`  JOB_LIST_SELECT fields:       ${oldFields.length}`);
  console.log(`  MATCH_CANDIDATE_SELECT fields: ${newFields.length}`);
  console.log(`  Excluded fields:              ${excludedFields.join(", ")}`);

  // ── 6. Index verification ────────────────────────────────────────────
  console.log("\n─── 6. INDEX VERIFICATION ───────────────────────────\n");

  const indexes = await prisma.$queryRawUnsafe<{ indexname: string; indexdef: string }[]>(
    `SELECT indexname, indexdef FROM pg_indexes WHERE tablename = 'jobs' AND indexname LIKE '%department%'`
  );

  if (indexes.length === 0) {
    console.log("  ⚠️  No department indexes found!");
  } else {
    for (const idx of indexes) {
      console.log(`  ✅ ${idx.indexname}`);
      console.log(`     ${idx.indexdef}`);
    }
  }

  // ── 7. EXPLAIN ANALYZE for the match query ───────────────────────────
  console.log("\n─── 7. QUERY PLAN (EXPLAIN for TECH dept) ───────────\n");

  const sampleUserDept = "TECH";
  const explainResult = await prisma.$queryRawUnsafe<{ "QUERY PLAN": string }[]>(
    `EXPLAIN (ANALYZE, BUFFERS, FORMAT TEXT)
     SELECT id FROM jobs
     WHERE "isActive" = true
       AND (department = $1 OR department IS NULL)
       AND NOT ("postedAtDate" > NOW() + INTERVAL '1 hour')
       AND (
         "expiresAt" > NOW()
         OR ("expiresAt" IS NULL AND "postedAtDate" >= NOW() - INTERVAL '30 days')
         OR ("expiresAt" IS NULL AND "postedAtDate" IS NULL AND "fetchedAt" >= NOW() - INTERVAL '30 days')
       )
     ORDER BY "postedAtDate" DESC
     LIMIT 100`,
    sampleUserDept
  );

  for (const row of explainResult) {
    console.log(`  ${row["QUERY PLAN"]}`);
  }

  // ── 8. Check for any 100K+ query risk ────────────────────────────────
  console.log("\n─── 8. 100K+ ROW RISK ASSESSMENT ───────────────────\n");

  const largestPossiblePool = Math.max(totalWithDept, totalNullDept);
  console.log(`  Largest possible candidate pool: ${largestPossiblePool.toLocaleString()}`);
  if (largestPossiblePool > 100000) {
    console.log(`  ⚠️  WARNING: Pool exceeds 100K rows!`);
  } else {
    console.log(`  ✅ No 100K+ row risk detected`);
  }

  console.log("\n═══════════════════════════════════════════════════════");
  console.log("  Verification Complete");
  console.log("═══════════════════════════════════════════════════════");
}

main()
  .catch((err) => {
    console.error("Fatal error:", err);
    process.exit(1);
  })
  .finally(() => {
    // Prisma uses a connection pool, no explicit disconnect needed
  });
