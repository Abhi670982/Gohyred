import "dotenv/config";
import { Pool } from "pg";

/**
 * Adds DATABASE-LEVEL uniqueness guards for job identity.
 *
 * Run this AFTER scripts/cleanup-duplicate-jobs.ts has removed active
 * duplicates. It refuses to create an index while conflicts exist, and reports
 * exactly which groups block it.
 *
 *   npx tsx scripts/add-identity-unique-indexes.ts
 */

const pool = new Pool({ connectionString: process.env.DIRECT_URL || process.env.DATABASE_URL, max: 4 });

const INDEXES = [
  {
    name: "jobs_active_sourcejobkey_key",
    conflictSql: `SELECT "sourceJobKey" AS key, count(*)::int AS n
                  FROM jobs WHERE "isActive" AND "sourceJobKey" IS NOT NULL
                  GROUP BY "sourceJobKey" HAVING count(*) > 1 LIMIT 10`,
    createSql: `CREATE UNIQUE INDEX "jobs_active_sourcejobkey_key"
                ON "jobs"("source", "sourceJobKey")
                WHERE "isActive" AND "sourceJobKey" IS NOT NULL`,
  },
  {
    name: "jobs_active_canonicalurlkey_key",
    conflictSql: `SELECT "canonicalUrlKey" AS key, count(*)::int AS n
                  FROM jobs WHERE "isActive" AND "canonicalUrlKey" IS NOT NULL
                  GROUP BY "canonicalUrlKey" HAVING count(*) > 1 LIMIT 10`,
    createSql: `CREATE UNIQUE INDEX "jobs_active_canonicalurlkey_key"
                ON "jobs"("canonicalUrlKey")
                WHERE "isActive" AND "canonicalUrlKey" IS NOT NULL`,
  },
];

async function main() {
  for (const idx of INDEXES) {
    const exists = await pool.query(
      `SELECT indexname FROM pg_indexes WHERE indexname = $1`,
      [idx.name]
    );
    if (exists.rows.length > 0) {
      console.log(`[${idx.name}] already exists — skipping.`);
      continue;
    }

    const conflicts = await pool.query(idx.conflictSql);
    if (conflicts.rows.length > 0) {
      console.log(`[${idx.name}] NOT CREATED — ${conflicts.rows.length} active duplicate group(s) still exist.`);
      console.table(conflicts.rows);
      console.log(`   → Run scripts/cleanup-duplicate-jobs.ts --apply first, then re-run this script.`);
      continue;
    }

    try {
      await pool.query(idx.createSql);
      console.log(`[${idx.name}] created successfully ✅`);
    } catch (e: any) {
      console.log(`[${idx.name}] creation failed: ${e.message}`);
    }
  }

  // Verify the existing fingerprint guard is present too
  const fp = await pool.query(
    `SELECT indexname FROM pg_indexes WHERE indexname = 'jobs_active_fingerprint_key'`
  );
  console.log(`\nActive-fingerprint unique index present: ${fp.rows.length === 1}`);

  await pool.end();
}

main().catch((e) => { console.error(e); process.exit(1); });
