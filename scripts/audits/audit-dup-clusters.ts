import "dotenv/config";
import { Pool } from "pg";

const pool = new Pool({ connectionString: process.env.DIRECT_URL || process.env.DATABASE_URL, max: 4 });

async function main() {
  // 1. The linkedin sourceId with 3 rows
  const lk = await pool.query(
    `SELECT id, title, company, location, source, "sourceId", "applyUrl", "postedAtDate"::date AS posted,
            "isActive", fingerprint IS NOT NULL AS has_fp, substr(fingerprint, 1, 10) AS fp,
            "sourceCategory"::text AS cat, "fetchedAt"::date AS fetched
     FROM jobs WHERE source = 'linkedin' AND "sourceId" = '4440250960' ORDER BY "postedAtDate" DESC`
  );
  console.log("=== LinkedIn 4440250960 (3 rows) ===");
  console.table(lk.rows);

  // 2. Accenture custom software engineer 14 rows
  const acc = await pool.query(
    `SELECT id, title, company, location, source, "sourceId", "applyUrl", "postedAtDate"::date AS posted,
            "isActive", substr(fingerprint, 1, 10) AS fp, "sourceCategory"::text AS cat
     FROM jobs
     WHERE lower(trim(company)) = 'accenture in india' AND lower(trim(title)) = 'custom software engineer'
     ORDER BY "postedAtDate" DESC LIMIT 16`
  );
  console.log("\n=== Accenture 'custom software engineer' rows ===");
  console.table(acc.rows);

  // 3. Swiggy sales manager 9 rows
  const sw = await pool.query(
    `SELECT id, title, company, location, source, "sourceId", "applyUrl", "postedAtDate"::date AS posted,
            "isActive", substr(fingerprint, 1, 10) AS fp
     FROM jobs
     WHERE lower(trim(company)) = 'swiggy' AND lower(trim(title)) = 'sales manager'
     ORDER BY "postedAtDate" DESC LIMIT 12`
  );
  console.log("\n=== Swiggy 'sales manager' rows ===");
  console.table(sw.rows);

  // 4. How many distinct fingerprints exist vs how many distinct (title, company) normalized pairs
  const dist = await pool.query(
    `SELECT count(DISTINCT fingerprint)::int AS distinct_fps,
            count(DISTINCT (lower(trim(title)), lower(trim(company))))::int AS distinct_title_company
     FROM jobs WHERE "isActive"`
  );
  console.log("\n=== DISTINCT ACTIVE identity counts ===", dist.rows[0]);

  // 5. Check whether the 14 accenture rows share the same applyUrl
  const accUrls = await pool.query(
    `SELECT "applyUrl", count(*)::int AS n FROM jobs
     WHERE lower(trim(company)) = 'accenture in india' AND lower(trim(title)) = 'custom software engineer'
     GROUP BY 1 ORDER BY n DESC LIMIT 8`
  );
  console.log("\n=== Accenture rows by applyUrl ===");
  console.table(accUrls.rows);

  // 6. Same source+sourceId duplicates: how many total rows are involved?
  const dupRows = await pool.query(
    `SELECT count(*)::int AS rows_in_dup_sourceid_groups,
            count(DISTINCT (source, "sourceId"))::int AS dup_groups
     FROM (SELECT source, "sourceId" FROM jobs
           WHERE "sourceId" IS NOT NULL AND "sourceId" <> ''
           GROUP BY source, "sourceId" HAVING count(*) > 1) d
     JOIN jobs j ON j.source = d.source AND j."sourceId" = d."sourceId"`
  );
  console.log("\n=== ROWS INVOLVED IN DUPLICATE source+sourceId GROUPS ===", dupRows.rows[0]);

  // 7. Careers rows mislabeled JOB_PORTAL
  const mislabeled = await pool.query(
    `SELECT title, company, "sourceId", "applyUrl" FROM jobs WHERE source = 'careers' AND "sourceCategory" = 'JOB_PORTAL' LIMIT 15`
  );
  console.log("\n=== careers rows mislabeled JOB_PORTAL (first 15) ===");
  console.table(mislabeled.rows);

  await pool.end();
}

main().catch((e) => { console.error(e); process.exit(1); });
