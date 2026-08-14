/**
 * READ-ONLY diagnostic #3:
 * - Inspect the identity fields of one massive duplicate cluster
 * - Count unique jobs by (company|title|location) fingerprint
 */
import "dotenv/config";
import { Pool } from "pg";

const pool = new Pool({ connectionString: process.env.DIRECT_URL || process.env.DATABASE_URL, max: 4 });

async function main() {
  const now = new Date();
  const maxAgeCutoff = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
  const futureCutoff = new Date(now.getTime() + 60 * 60 * 1000);
  const ACTIVE = `"isActive" = true AND "postedAtDate" <= $1 AND (("expiresAt" > now()) OR ("expiresAt" IS NULL AND "postedAtDate" >= $2))`;
  const args = [futureCutoff, maxAgeCutoff];

  console.log("=== SAMPLE CLUSTER: accenture custom software engineer chennai (identity fields) ===");
  const sample = await pool.query(
    `SELECT id, source, "sourceId", "sourceUrl", "applyUrl", title, company, location, "dedupeHash", "postedAtDate"::date, "fetchedAt"::date
     FROM jobs
     WHERE lower(trim(title)) = 'custom software engineer' AND lower(trim(company)) = 'accenture in india' AND lower(trim(coalesce(location,''))) = 'chennai, tamil nadu, india'
     ORDER BY "postedAtDate" DESC LIMIT 15`);
  console.table(sample.rows);

  console.log("\n=== DISTINCT sourceId / sourceUrl counts in that cluster ===");
  const ids = await pool.query(
    `SELECT count(DISTINCT "sourceId") AS distinct_source_ids, count(DISTINCT "sourceUrl") AS distinct_urls, count(*) AS rows
     FROM jobs WHERE lower(trim(title)) = 'custom software engineer' AND lower(trim(company)) = 'accenture in india' AND lower(trim(coalesce(location,''))) = 'chennai, tamil nadu, india'`);
  console.log(ids.rows[0]);

  console.log("\n=== UNIQUE COUNT BY SIMPLE FINGERPRINT (company|title|location) — ELIGIBLE ===");
  const unique = await pool.query(
    `SELECT count(*) AS unique_rows, count(DISTINCT lower(trim(company)) || '|' || lower(trim(title)) || '|' || lower(trim(coalesce(location,'')))) AS unique_fingerprints
     FROM jobs WHERE ${ACTIVE}`, args);
  console.log(unique.rows[0]);

  console.log("\n=== UNIQUE PER SECTION (company|title|location) ===");
  const careersWhere = `${ACTIVE} AND source = 'careers' AND ("sourceCategory" IS NULL OR "sourceCategory" = 'COMPANY_CAREER')`;
  const careersU = await pool.query(`SELECT count(*) AS rows, count(DISTINCT lower(trim(company)) || '|' || lower(trim(title)) || '|' || lower(trim(coalesce(location,'')))) AS unique_fp FROM jobs WHERE ${careersWhere}`, args);
  console.log("careers:", careersU.rows[0]);

  const portalSources = `('linkedin','wellfound','indeed','internshala','naukri','foundit','aggregator','glassdoor','ziprecruiter')`;
  const portalWhere = `${ACTIVE} AND ("sourceCategory" = 'JOB_PORTAL' OR ("sourceCategory" IS NULL AND source IN ${portalSources}))`;
  const portalU = await pool.query(`SELECT count(*) AS rows, count(DISTINCT lower(trim(company)) || '|' || lower(trim(title)) || '|' || lower(trim(coalesce(location,'')))) AS unique_fp FROM jobs WHERE ${portalWhere}`, args);
  console.log("portals:", portalU.rows[0]);

  console.log("\n=== LINKEDIN CLUSTERS: distinct sourceIds within same title+company+location (top 5) ===");
  const liClusters = await pool.query(
    `SELECT lower(trim(title)) AS title, lower(trim(company)) AS company, lower(trim(coalesce(location,''))) AS location,
       count(*) AS rows, count(DISTINCT "sourceId") AS distinct_source_ids, count(DISTINCT "sourceUrl") AS distinct_urls
     FROM jobs WHERE source = 'linkedin' AND ${ACTIVE}
     GROUP BY 1,2,3 HAVING count(*) > 20 ORDER BY rows DESC LIMIT 5`, args);
  console.table(liClusters.rows);

  console.log("\n=== WELLFOUND NULL-CAT sample (how duplicated?) ===");
  const wf = await pool.query(
    `SELECT lower(trim(title)) AS title, lower(trim(company)) AS company, count(*) AS rows, count(DISTINCT "sourceId") AS distinct_ids, count(DISTINCT "sourceUrl") AS distinct_urls
     FROM jobs WHERE source = 'wellfound' AND "sourceCategory" IS NULL AND ${ACTIVE}
     GROUP BY 1,2 HAVING count(*) > 3 ORDER BY rows DESC LIMIT 8`, args);
  console.table(wf.rows);

  await pool.end();
}
main().catch((e) => { console.error(e); process.exit(1); });
