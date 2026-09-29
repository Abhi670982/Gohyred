import "dotenv/config";
import { Pool } from "pg";

const pool = new Pool({ connectionString: process.env.DIRECT_URL || process.env.DATABASE_URL, max: 4 });

async function main() {
  // 1. Totals
  const totals = await pool.query(
    `SELECT count(*)::int AS total,
            count(*) FILTER (WHERE "isActive")::int AS active,
            count(*) FILTER (WHERE NOT "isActive")::int AS inactive
     FROM jobs`
  );
  console.log("=== JOBS TABLE ===", totals.rows[0]);

  // 2. Per-source breakdown
  const perSource = await pool.query(
    `SELECT COALESCE(source, '(null)') AS source,
            COALESCE("sourceCategory"::text, '(null)') AS category,
            count(*)::int AS total,
            count(*) FILTER (WHERE "isActive")::int AS active,
            min("postedAtDate")::date AS oldest_posted,
            max("postedAtDate")::date AS newest_posted
     FROM jobs
     GROUP BY 1, 2 ORDER BY count(*) DESC`
  );
  console.log("\n=== PER SOURCE ===");
  console.table(perSource.rows);

  // 3. Identity column coverage
  const coverage = await pool.query(
    `SELECT count(*)::int AS total,
            count(*) FILTER (WHERE "sourceId" IS NOT NULL AND "sourceId" <> '')::int AS has_source_id,
            count(*) FILTER (WHERE "sourceUrl" IS NOT NULL AND "sourceUrl" <> '')::int AS has_source_url,
            count(*) FILTER (WHERE "applyUrl" IS NOT NULL AND "applyUrl" <> '')::int AS has_apply_url,
            count(*) FILTER (WHERE fingerprint IS NOT NULL)::int AS has_fingerprint,
            count(*) FILTER (WHERE description IS NOT NULL AND length(description) > 0)::int AS has_description,
            count(*) FILTER (WHERE "postedAtDate" IS NULL)::int AS null_posted_at_date
     FROM jobs`
  );
  console.log("\n=== IDENTITY COVERAGE ===", coverage.rows[0]);

  // 4. Duplicate sourceId groups (same source + sourceId appears more than once)
  const dupSourceIds = await pool.query(
    `SELECT source, "sourceId", count(*)::int AS n
     FROM jobs
     WHERE "sourceId" IS NOT NULL AND "sourceId" <> ''
     GROUP BY source, "sourceId" HAVING count(*) > 1
     ORDER BY n DESC LIMIT 10`
  );
  console.log("\n=== DUPLICATE source+sourceId GROUPS (top 10) ===");
  console.table(dupSourceIds.rows);

  // 5. Same title+company appearing multiple times (potential dups that fingerprint misses)
  const sameTitleCompany = await pool.query(
    `SELECT lower(trim(title)) AS title, lower(trim(company)) AS company, count(*)::int AS n,
            count(*) FILTER (WHERE "isActive")::int AS active_n
     FROM jobs
     WHERE "isActive"
     GROUP BY 1, 2 HAVING count(*) > 1
     ORDER BY n DESC LIMIT 10`
  );
  console.log("\n=== SAME TITLE+COMPANY ACTIVE GROUPS (top 10) ===");
  console.table(sameTitleCompany.rows);

  // 6. Posting date sanity: jobs where postedAtDate is within last hour but fetched long ago (crawl-time-as-posted signal)
  const postedVsFetched = await pool.query(
    `SELECT count(*)::int AS suspicious_posted_at_crawl_time
     FROM jobs
     WHERE "isActive"
       AND "postedAtDate" >= now() - interval '2 hours'
       AND "fetchedAt" < now() - interval '1 day'`
  );
  console.log("\n=== SUSPICIOUS (postedAtDate recent but fetched >1d ago) ===", postedVsFetched.rows[0]);

  // 7. PortalJob table state
  try {
    const portalJobs = await pool.query(
      `SELECT count(*)::int AS total,
              count(*) FILTER (WHERE "isActive")::int AS active,
              count(*) FILTER (WHERE "sourceId" IS NOT NULL AND "sourceId" <> '')::int AS has_source_id,
              min("postedAt")::date AS oldest,
              max("postedAt")::date AS newest
       FROM portal_jobs`
    );
    console.log("\n=== PORTAL_JOBS TABLE ===", portalJobs.rows[0]);

    const perPortal = await pool.query(
      `SELECT "sourcePortal", count(*)::int AS total, count(*) FILTER (WHERE "isActive")::int AS active
       FROM portal_jobs GROUP BY 1 ORDER BY count(*) DESC`
    );
    console.table(perPortal.rows);
  } catch (e: any) {
    console.log("\n=== PORTAL_JOBS TABLE ERROR ===", e.message);
  }

  // 8. Crawler run metrics
  try {
    const runs = await pool.query(
      `SELECT status, count(*)::int AS n, max("startedAt")::date AS last
       FROM crawler_runs GROUP BY 1 ORDER BY n DESC`
    );
    console.log("\n=== CRAWLER RUNS ===");
    console.table(runs.rows);
  } catch (e: any) {
    console.log("\n=== CRAWLER RUNS ERROR ===", e.message);
  }

  // 9. Companies table state
  try {
    const companies = await pool.query(
      `SELECT count(*)::int AS total, count(*) FILTER (WHERE "isEnabled")::int AS enabled,
              count(*) FILTER (WHERE "crawlStatus" = 'success')::int AS success
       FROM companies`
    );
    console.log("\n=== COMPANIES ===", companies.rows[0]);
  } catch (e: any) {
    console.log("\n=== COMPANIES ERROR ===", e.message);
  }

  await pool.end();
}

main().catch((e) => { console.error(e); process.exit(1); });
