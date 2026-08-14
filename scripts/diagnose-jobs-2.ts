/**
 * READ-ONLY diagnostic #2: quantifies what each user-facing section sees.
 * Simulates: careers fast-path, portal-jobs API, total-count API, and the
 * frontend's defensive 10-day filter for careers.
 */
import "dotenv/config";
import { Pool } from "pg";

const pool = new Pool({ connectionString: process.env.DIRECT_URL || process.env.DATABASE_URL, max: 4 });

async function main() {
  const now = new Date();
  const maxAgeCutoff = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
  const futureCutoff = new Date(now.getTime() + 60 * 60 * 1000);
  const tenDaysCutoff = new Date(now.getTime() - 10 * 24 * 60 * 60 * 1000);
  const sevenDaysCutoff = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);

  const ACTIVE = `"isActive" = true AND "postedAtDate" <= $1 AND (("expiresAt" > now()) OR ("expiresAt" IS NULL AND "postedAtDate" >= $2))`;
  const args = [futureCutoff, maxAgeCutoff];

  console.log("=== CAREERS SECTION (frontend default: source=careers, sourceCategory=COMPANY_CAREER) ===");
  const careersWhere = `${ACTIVE} AND source = 'careers' AND ("sourceCategory" IS NULL OR "sourceCategory" = 'COMPANY_CAREER')`;
  const c1 = await pool.query(`SELECT count(*)::int AS n, count(*) FILTER (WHERE "postedAtDate" >= $3) AS in_last_10d, count(*) FILTER (WHERE "postedAtDate" >= $4) AS in_last_7d FROM jobs WHERE ${careersWhere}`, [...args, tenDaysCutoff, sevenDaysCutoff]);
  console.log("all eligible:", c1.rows[0]);

  console.log("\n=== PORTALS SECTION (/api/portal-jobs: JOB_PORTAL category OR null-category with portal source) ===");
  const portalSources = `('linkedin','wellfound','indeed','internshala','naukri','foundit','aggregator','glassdoor','ziprecruiter')`;
  const portalWhere = `${ACTIVE} AND ("sourceCategory" = 'JOB_PORTAL' OR ("sourceCategory" IS NULL AND source IN ${portalSources}))`;
  const p1 = await pool.query(`SELECT count(*)::int AS n, count(DISTINCT "dedupeHash") AS distinct_hashes FROM jobs WHERE ${portalWhere}`, args);
  console.log("eligible portal jobs:", p1.rows[0]);
  const p2 = await pool.query(`SELECT COALESCE(source,'?') AS source, count(*)::int AS n FROM jobs WHERE ${portalWhere} GROUP BY source ORDER BY n DESC`, args);
  console.log(p2.rows);

  console.log("\n=== PORTALS: dedupe-cluster sizes (title+company+location, top 10) ===");
  const p3 = await pool.query(`SELECT lower(trim(title)) AS title, lower(trim(company)) AS company, lower(trim(coalesce(location,''))) AS location, count(*)::int AS n, array_agg(DISTINCT source) AS sources FROM jobs WHERE ${portalWhere} GROUP BY 1,2,3 HAVING count(*) > 1 ORDER BY n DESC LIMIT 10`, args);
  console.log(p3.rows);

  console.log("\n=== TOTAL-COUNT API (careersCount + portalCount) ===");
  const careersCount = await pool.query(`SELECT count(*)::int AS n FROM jobs WHERE ${ACTIVE} AND (source = 'careers' OR "sourceCategory" = 'COMPANY_CAREER')`, args);
  const portalCount = await pool.query(`SELECT count(*)::int AS n FROM jobs WHERE ${ACTIVE} AND "sourceCategory" = 'JOB_PORTAL'`, args);
  console.log("careersCount:", careersCount.rows[0], "portalCount:", portalCount.rows[0], "total:", careersCount.rows[0].n + portalCount.rows[0].n);

  console.log("\n=== JOBS THAT NO SECTION CAN SHOW (eligible but not careers & not portal-category) ===");
  const orphanWhere = `${ACTIVE} AND source != 'careers' AND ("sourceCategory" IS NULL OR "sourceCategory" != 'JOB_PORTAL') AND NOT (source IN ${portalSources} AND "sourceCategory" IS NULL)`;
  const o1 = await pool.query(`SELECT COALESCE(source,'?') AS source, COALESCE("sourceCategory"::text,'(null)') AS cat, count(*)::int AS n FROM jobs WHERE ${orphanWhere} GROUP BY source, "sourceCategory" ORDER BY n DESC`, args);
  console.log(o1.rows);

  console.log("\n=== CAREERS AGE DISTRIBUTION (eligible careers) ===");
  const age = await pool.query(`SELECT CASE WHEN "postedAtDate" >= $3 THEN '0-7d' WHEN "postedAtDate" >= $4 THEN '8-10d' WHEN "postedAtDate" >= $2 THEN '11-30d' END AS bucket, count(*)::int AS n FROM jobs WHERE ${careersWhere} GROUP BY 1 ORDER BY 1`, [...args, sevenDaysCutoff, tenDaysCutoff]);
  console.log(age.rows);

  console.log("\n=== FRONTEND DEFENSIVE FILTER LOSS (careers > 10 days, would be removed client-side) ===");
  const loss = await pool.query(`SELECT count(*)::int AS n FROM jobs WHERE ${careersWhere} AND "postedAtDate" < $3`, [...args, tenDaysCutoff]);
  console.log("careers jobs older than 10 days:", loss.rows[0]);

  console.log("\n=== LINKEDIN DUPLICATE CLUSTERS (title+company+location, >5 copies) ===");
  const li = await pool.query(`SELECT count(*) AS cluster_count, sum(cnt) AS total_rows FROM (SELECT lower(trim(title)), lower(trim(company)), lower(trim(coalesce(location,''))), count(*) AS cnt FROM jobs WHERE source='linkedin' AND ${ACTIVE} GROUP BY 1,2,3 HAVING count(*) > 5) x`, args);
  console.log(li.rows);
  const li2 = await pool.query(`SELECT count(*)::int AS linkedin_eligible FROM jobs WHERE source='linkedin' AND ${ACTIVE}`, args);
  console.log(li2.rows);

  console.log("\n=== WELLFOUND / AGGREGATOR NULL-CATEGORY (not counted by total-count, shown in portals) ===");
  const wf = await pool.query(`SELECT count(*)::int AS n FROM jobs WHERE ${ACTIVE} AND source IN ('wellfound','aggregator') AND "sourceCategory" IS NULL`, args);
  console.log(wf.rows);

  console.log("\n=== NULL DEDUPEHASH (eligible) ===");
  const nullHash = await pool.query(`SELECT count(*)::int AS n FROM jobs WHERE ${ACTIVE} AND "dedupeHash" IS NULL`, args);
  console.log(nullHash.rows);

  await pool.end();
}
main().catch((e) => { console.error(e); process.exit(1); });
