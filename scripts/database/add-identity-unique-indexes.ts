import "dotenv/config";
import { Pool } from "pg";

/**
 * Adds DATABASE-LEVEL uniqueness guards for job identity.
 *
 * Run this AFTER scripts/database/cleanup-duplicate-jobs.ts has removed active
 * duplicates. It refuses to create an index while conflicts exist, and reports
 * exactly which groups block it.
 *
 *   npx tsx scripts/database/add-identity-unique-indexes.ts
 *   npx tsx scripts/database/add-identity-unique-indexes.ts --concurrently
 *
 * Idempotent + retry-safe:
 *   - Already-existing VALID index → skipped.
 *   - Already-existing INVALID index (a previous CREATE UNIQUE INDEX CONCURRENTLY
 *     was interrupted or hit a conflict between preflight and build — PostgreSQL
 *     keeps the broken index in pg_index with indisvalid = false, where it
 *     silently enforces NOTHING) → dropped, then rebuilt.
 *   - Still-conflicting rows → reported, index NOT created; re-run after the
 *     cleanup script.
 *
 * `--concurrently` builds the index with CREATE UNIQUE INDEX CONCURRENTLY so a
 * large `jobs` table never blocks writes during the build. CONCURRENTLY is
 * invalid inside a transaction block — this script runs every statement
 * standalone on its own connection precisely so that flag is usable.
 */

const pool = new Pool({ connectionString: process.env.DIRECT_URL || process.env.DATABASE_URL, max: 4 });

const CONCURRENTLY = process.argv.includes("--concurrently");

const INDEXES = [
  {
    name: "jobs_active_sourcejobkey_key",
    /** Preflight must mirror the index's UNIQUE key exactly: (source, sourceJobKey).
     *  Today buildSourceJobKey() embeds the source into the hash so the two are
     *  equivalent, but grouping on the index columns keeps the preflight correct
     *  even if the hashing strategy changes. */
    conflictSql: `SELECT "source", "sourceJobKey" AS key, count(*)::int AS n
                  FROM jobs WHERE "isActive" AND "sourceJobKey" IS NOT NULL
                  GROUP BY "source", "sourceJobKey" HAVING count(*) > 1 LIMIT 10`,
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
    // indvalid=false rows are leftovers of an interrupted CONCURRENTLY build:
    // they reserve the name, enforce nothing, and must surprise-noop the rerun.
    const exists = await pool.query(
      `SELECT i.indexname, c.indisvalid::text AS valid
         FROM (SELECT $1::text AS indexname) i
         LEFT JOIN pg_class cls ON cls.relname = i.indexname
         LEFT JOIN pg_index c ON c.indexrelid = cls.oid`,
      [idx.name]
    );
    if (exists.rows.length > 0 && exists.rows[0].valid === true) {
      console.log(`[${idx.name}] already exists (valid) — skipping.`);
      continue;
    }
    if (exists.rows.length > 0 && exists.rows[0].valid === false) {
      console.log(`[${idx.name}] exists but INVALID (interrupted build, enforces nothing) — dropping for rebuild.`);
      await pool.query(`DROP INDEX IF EXISTS ${idx.name}`);
    }

    const conflicts = await pool.query(idx.conflictSql);
    if (conflicts.rows.length > 0) {
      console.log(`[${idx.name}] NOT CREATED — ${conflicts.rows.length} active duplicate group(s) still exist.`);
      console.table(conflicts.rows);
      console.log(`   → Run scripts/database/cleanup-duplicate-jobs.ts --apply first, then re-run this script.`);
      continue;
    }

    try {
      const createSql = CONCURRENTLY ? idx.createSql.replace(/CREATE UNIQUE INDEX /, "CREATE UNIQUE INDEX CONCURRENTLY ") : idx.createSql;
      await pool.query(createSql);
      console.log(`[${idx.name}] created successfully ✅`);
    } catch (e: any) {
      console.log(`[${idx.name}] creation failed: ${e.message}`);
      if (CONCURRENTLY) {
        console.log(`   → CONCURRENTLY builds can fail after rows appeared mid-build;`);
        console.log(`   → an INVALID index may now exist — re-run this script (it rebuilds it).`);
      }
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
