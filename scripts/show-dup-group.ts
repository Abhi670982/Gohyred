import "dotenv/config";
import { Pool } from "pg";

const pool = new Pool({ connectionString: process.env.DIRECT_URL || process.env.DATABASE_URL, max: 4 });

async function main() {
  // Pick the biggest duplicate fingerprint group (now soft-deactivated)
  const group = await pool.query(
    `SELECT fingerprint, count(*)::int AS n
     FROM jobs GROUP BY fingerprint HAVING count(*) > 1 ORDER BY n DESC LIMIT 1`
  );
  if (group.rows.length === 0) { console.log("No duplicate groups found."); await pool.end(); return; }
  const fp = group.rows[0].fingerprint;
  console.log(`Fingerprint ${fp.slice(0, 12)}… has ${group.rows[0].n} rows. Showing 8 of them:\n`);

  const rows = await pool.query(
    `SELECT title, company, location, source, "sourceId", "applyUrl", "postedAtDate"::date AS posted,
            "fetchedAt"::date AS fetched, "isActive", "createdAt"::date AS created, "dedupeHash"
     FROM jobs WHERE fingerprint = $1 ORDER BY "postedAtDate" DESC LIMIT 8`,
    [fp]
  );
  console.table(rows.rows);

  console.log("\nAre they the same job? Compare title/company/location (identical after");
  console.log("normalization). They differ ONLY in source/sourceId/URL/dedupeHash — which is");
  console.log("exactly why the old per-source hashing stored them as separate rows.");

  // Also count: how many distinct values do the identity fields have vs the noise fields?
  const distinct = await pool.query(
    `SELECT count(DISTINCT lower(trim(title))) AS titles,
            count(DISTINCT lower(trim(company))) AS companies,
            count(DISTINCT lower(trim(coalesce(location,'')))) AS locations,
            count(DISTINCT source) AS sources,
            count(DISTINCT "dedupeHash") AS hashes
     FROM jobs WHERE fingerprint = $1`,
    [fp]
  );
  console.log("\nDistinct identity values within the group:", distinct.rows[0]);
  await pool.end();
}

main().catch((e) => { console.error(e); process.exit(1); });
