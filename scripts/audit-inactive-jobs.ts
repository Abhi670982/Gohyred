/**
 * INACTIVE JOBS AUDIT — Safe Cleanup Analysis
 *
 * Audits everything before any delete:
 * - Job counts (active vs inactive)
 * - Foreign key references
 * - Crawler/dedup dependencies
 * - Delete candidate classification
 *
 * Usage: npx tsx scripts/audit-inactive-jobs.ts
 */

import { prisma } from "../src/lib/prisma";

const SEP = "═".repeat(60);

async function main() {
  console.log(SEP);
  console.log("  INACTIVE JOBS AUDIT");
  console.log(SEP + "\n");

  // ═══════════════════════════════════════════════════════════════════
  // 1. JOB COUNTS
  // ═══════════════════════════════════════════════════════════════════
  console.log("─── 1. JOB COUNTS ────────────────────────────────────\n");

  const totalJobs = await prisma.job.count();
  const activeJobs = await prisma.job.count({ where: { isActive: true } });
  const inactiveJobs = await prisma.job.count({ where: { isActive: false } });

  console.log(`  Total jobs:     ${totalJobs.toLocaleString()}`);
  console.log(`  Active jobs:    ${activeJobs.toLocaleString()}`);
  console.log(`  Inactive jobs:  ${inactiveJobs.toLocaleString()}`);
  console.log(`  Inactive %:     ${((inactiveJobs / totalJobs) * 100).toFixed(1)}%`);

  // Inactive by age
  const now = new Date();
  const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
  const sixtyDaysAgo = new Date(now.getTime() - 60 * 24 * 60 * 60 * 1000);
  const ninetyDaysAgo = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000);

  const inactiveOld30 = await prisma.job.count({
    where: { isActive: false, updatedAt: { lt: thirtyDaysAgo } },
  });
  const inactiveOld60 = await prisma.job.count({
    where: { isActive: false, updatedAt: { lt: sixtyDaysAgo } },
  });
  const inactiveOld90 = await prisma.job.count({
    where: { isActive: false, updatedAt: { lt: ninetyDaysAgo } },
  });

  console.log(`\n  Inactive older than 30 days: ${inactiveOld30.toLocaleString()}`);
  console.log(`  Inactive older than 60 days: ${inactiveOld60.toLocaleString()}`);
  console.log(`  Inactive older than 90 days: ${inactiveOld90.toLocaleString()}`);

  // ═══════════════════════════════════════════════════════════════════
  // 2. FOREIGN KEY REFERENCES
  // ═══════════════════════════════════════════════════════════════════
  console.log("\n─── 2. FOREIGN KEY REFERENCES TO jobs ────────────────\n");

  const foreignKeys = await prisma.$queryRawUnsafe<any[]>(`
    SELECT
      conname AS constraint_name,
      conrelid::text AS referencing_table,
      pg_get_constraintdef(oid) AS constraint_definition
    FROM pg_constraint
    WHERE contype = 'f'
      AND confrelid = 'public.jobs'::regclass
    ORDER BY conrelid::text, conname
  `);

  if (foreignKeys.length === 0) {
    console.log("  No foreign keys found referencing jobs table");
  } else {
    for (const fk of foreignKeys) {
      const hasCascade = fk.constraint_definition.includes("ON DELETE CASCADE");
      const hasSetNull = fk.constraint_definition.includes("ON DELETE SET NULL");
      const behavior = hasCascade ? "⚠️ CASCADE" : hasSetNull ? "SET NULL" : "RESTRICT/NO ACTION";
      console.log(`  ${fk.referencing_table}: ${behavior}`);
      console.log(`    ${fk.constraint_name}`);
    }
  }

  // ═══════════════════════════════════════════════════════════════════
  // 3. ROW COUNTS IN REFERENCING TABLES
  // ═══════════════════════════════════════════════════════════════════
  console.log("\n─── 3. REFERENCING TABLE ROW COUNTS ──────────────────\n");

  const tables = ["applications", "saved_jobs", "user_jobs", "activities", "reports"];
  for (const table of tables) {
    try {
      const count = await prisma.$queryRawUnsafe<any[]>(`SELECT COUNT(*) AS cnt FROM public."${table}"`);
      console.log(`  ${table}: ${count[0].cnt.toLocaleString()} rows`);
    } catch {
      console.log(`  ${table}: table not found or error`);
    }
  }

  // ═══════════════════════════════════════════════════════════════════
  // 4. CHECK REFERENCES TO INACTIVE JOBS
  // ═══════════════════════════════════════════════════════════════════
  console.log("\n─── 4. REFERENCES TO INACTIVE JOBS ───────────────────\n");

  for (const table of tables) {
    try {
      const result = await prisma.$queryRawUnsafe<any[]>(`
        SELECT COUNT(*) AS cnt
        FROM public."${table}" t
        INNER JOIN public.jobs j ON t."jobId" = j.id
        WHERE j."isActive" = false
      `);
      const cnt = result[0].cnt;
      console.log(`  ${table} → inactive jobs: ${cnt.toLocaleString()} ${cnt > 0 ? "⚠️" : "✅"}`);
    } catch {
      console.log(`  ${table}: skipped`);
    }
  }

  // ═══════════════════════════════════════════════════════════════════
  // 5. CRAWLER / DEDUP DEPENDENCY CHECK
  // ═══════════════════════════════════════════════════════════════════
  console.log("\n─── 5. CRAWLER / DEDUP DEPENDENCY CHECK ──────────────\n");

  // Check dedupeHash uniqueness on inactive jobs
  const inactiveWithDedupeHash = await prisma.job.count({
    where: { isActive: false, dedupeHash: { not: null } },
  });
  console.log(`  Inactive with dedupeHash: ${inactiveWithDedupeHash.toLocaleString()}`);

  // Check sourceId on inactive jobs
  const inactiveWithSourceId = await prisma.job.count({
    where: { isActive: false, sourceId: { not: null } },
  });
  console.log(`  Inactive with sourceId:   ${inactiveWithSourceId.toLocaleString()}`);

  // Check fingerprint on inactive jobs
  const inactiveWithFingerprint = await prisma.job.count({
    where: { isActive: false, fingerprint: { not: null } },
  });
  console.log(`  Inactive with fingerprint: ${inactiveWithFingerprint.toLocaleString()}`);

  // Check sourceJobKey on inactive jobs
  const inactiveWithSourceJobKey = await prisma.job.count({
    where: { isActive: false, sourceJobKey: { not: null } },
  });
  console.log(`  Inactive with sourceJobKey: ${inactiveWithSourceJobKey.toLocaleString()}`);

  // Check canonicalUrlKey on inactive jobs
  const inactiveWithCanonicalUrlKey = await prisma.job.count({
    where: { isActive: false, canonicalUrlKey: { not: null } },
  });
  console.log(`  Inactive with canonicalUrlKey: ${inactiveWithCanonicalUrlKey.toLocaleString()}`);

  // ═══════════════════════════════════════════════════════════════════
  // 6. CHECK IF DEDUP HASHES ARE SHARED WITH ACTIVE JOBS
  // ═══════════════════════════════════════════════════════════════════
  console.log("\n─── 6. DEDUP HASH OVERLAP (inactive ↔ active) ────────\n");

  const sharedHashes = await prisma.$queryRawUnsafe<any[]>(`
    SELECT COUNT(DISTINCT i."dedupeHash") AS shared_count
    FROM public.jobs i
    INNER JOIN public.jobs a ON i."dedupeHash" = a."dedupeHash"
    WHERE i."isActive" = false
      AND a."isActive" = true
      AND i."dedupeHash" IS NOT NULL
  `);
  console.log(`  DedupeHashes shared (inactive ↔ active): ${sharedHashes[0].shared_count.toLocaleString()}`);

  // ═══════════════════════════════════════════════════════════════════
  // 7. CHECK IF REACTIVATION HAPPENS
  // ═══════════════════════════════════════════════════════════════════
  console.log("\n─── 7. REACTIVATION LOGIC CHECK ──────────────────────\n");

  // Check pipeline.ts for reactivation patterns
  // (This is a code-level check, reported from inspection)
  console.log("  Pipeline re-crawl sets isActive=true on re-discovered jobs");
  console.log("  If a job was inactive and the crawler finds it again,");
  console.log("  it may be reactivated by dedupeHash/fingerprint/sourceJobKey match");

  // Check if any inactive job has been reactivated recently (within 7 days)
  const recentlyInactive = await prisma.job.count({
    where: {
      isActive: false,
      updatedAt: { gte: new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000) },
    },
  });
  console.log(`  Inactive jobs updated in last 7 days: ${recentlyInactive.toLocaleString()}`);

  // ═══════════════════════════════════════════════════════════════════
  // 8. DELETE CANDIDATE CLASSIFICATION
  // ═══════════════════════════════════════════════════════════════════
  console.log("\n─── 8. DELETE CANDIDATE CLASSIFICATION ────────────────\n");

  // A. Safe to delete: inactive + old (60+ days) + no references
  const safeToDelete = await prisma.$queryRawUnsafe<any[]>(
    `SELECT COUNT(*) AS cnt FROM public.jobs j WHERE j."isActive" = false AND j."updatedAt" < $1 AND NOT EXISTS (SELECT 1 FROM public."applications" a WHERE a."jobId" = j.id) AND NOT EXISTS (SELECT 1 FROM public."saved_jobs" s WHERE s."jobId" = j.id) AND NOT EXISTS (SELECT 1 FROM public."user_jobs" u WHERE u."jobId" = j.id)`,
    sixtyDaysAgo.toISOString()
  );

  // B. Must retain: has references in applications/saved_jobs/user_jobs
  const hasReferences = await prisma.$queryRawUnsafe<any[]>(`
    SELECT COUNT(DISTINCT j.id) AS cnt
    FROM public.jobs j
    WHERE j."isActive" = false
      AND (
        EXISTS (SELECT 1 FROM public."applications" a WHERE a."jobId" = j.id)
        OR EXISTS (SELECT 1 FROM public."saved_jobs" s WHERE s."jobId" = j.id)
        OR EXISTS (SELECT 1 FROM public."user_jobs" u WHERE u."jobId" = j.id)
      )
  `);

  // C. Recently inactive (may be reactivated by crawler)
  const recentlyInactiveCount = await prisma.job.count({
    where: {
      isActive: false,
      updatedAt: { gte: sixtyDaysAgo },
    },
  });

  // D. Shared dedupeHash with active (needed for dedup)
  const sharedHashCount = await prisma.$queryRawUnsafe<any[]>(`
    SELECT COUNT(DISTINCT i.id) AS cnt
    FROM public.jobs i
    INNER JOIN public.jobs a ON i."dedupeHash" = a."dedupeHash"
    WHERE i."isActive" = false
      AND a."isActive" = true
      AND i."dedupeHash" IS NOT NULL
  `);

  console.log(`  A. SAFE TO DELETE (inactive + >60d + no refs):  ${safeToDelete[0].cnt.toLocaleString()}`);
  console.log(`  B. MUST RETAIN (has application/saved/user refs): ${hasReferences[0].cnt.toLocaleString()}`);
  console.log(`  C. Recently inactive (<60d, may reactivate):    ${recentlyInactiveCount.toLocaleString()}`);
  console.log(`  D. Shared dedupeHash with active jobs:          ${sharedHashCount[0].cnt.toLocaleString()}`);

  // ═══════════════════════════════════════════════════════════════════
  // 9. SAMPLE RECORDS
  // ═══════════════════════════════════════════════════════════════════
  console.log("\n─── 9. SAMPLE DELETE CANDIDATES ──────────────────────\n");

  const samples = await prisma.$queryRawUnsafe<any[]>(
    `SELECT id, title, company, source, "sourceId", "dedupeHash", "isActive",
           "postedAtDate", "expiresAt", "updatedAt"
    FROM public.jobs
    WHERE "isActive" = false
      AND "updatedAt" < $1
      AND NOT EXISTS (SELECT 1 FROM public."applications" a WHERE a."jobId" = jobs.id)
      AND NOT EXISTS (SELECT 1 FROM public."saved_jobs" s WHERE s."jobId" = jobs.id)
      AND NOT EXISTS (SELECT 1 FROM public."user_jobs" u WHERE u."jobId" = jobs.id)
    ORDER BY "updatedAt" ASC
    LIMIT 10`,
    sixtyDaysAgo.toISOString()
  );

  for (const s of samples) {
    console.log(`  ${s.id.slice(0, 8)}... | ${s.title?.slice(0, 30)} | ${s.company?.slice(0, 20)} | src=${s.source} | updated=${s.updatedAt?.toISOString()?.slice(0, 10)}`);
  }

  // ═══════════════════════════════════════════════════════════════════
  // 10. TABLE SIZE
  // ═══════════════════════════════════════════════════════════════════
  console.log("\n─── 10. TABLE SIZE ────────────────────────────────────\n");

  const tableSize = await prisma.$queryRawUnsafe<any[]>(`
    SELECT pg_size_pretty(pg_total_relation_size('public.jobs')) AS total_size,
           pg_size_pretty(pg_relation_size('public.jobs')) AS table_size,
           pg_size_pretty(pg_indexes_size('public.jobs')) AS index_size
  `);
  console.log(`  Total size:  ${tableSize[0].total_size}`);
  console.log(`  Table size:  ${tableSize[0].table_size}`);
  console.log(`  Index size:  ${tableSize[0].index_size}`);

  console.log(`\n${SEP}`);
  console.log("  AUDIT COMPLETE");
  console.log(SEP);
}

main()
  .catch((err) => {
    console.error("Fatal error:", err);
    process.exit(1);
  })
  .finally(() => {
    process.exit(0);
  });
