/** READ-ONLY — compute exact UI count equation components. No writes. */
import "dotenv/config";
import { Pool } from "pg";

const pool = new Pool({ connectionString: process.env.DIRECT_URL || process.env.DATABASE_URL, max: 3 });

async function one(sql: string, params: unknown[] = []) {
  const r = await pool.query(sql, params);
  return r.rows[0];
}

async function main() {
  // ── Careers tab: /api/jobs?source=careers&sourceCategory=COMPANY_CAREER ──
  // buildStructuredSearchSql base where: isActive=true AND (expiresAt IS NULL OR expiresAt>NOW())
  // + category clause + source clause; NO 30-day recency filter, NO 168h filter in SQL.
  const careersTab = await one(
    `SELECT count(*)::int AS n FROM jobs
     WHERE "isActive" = true AND ("expiresAt" IS NULL OR "expiresAt" > now())
       AND ("sourceCategory" = 'COMPANY_CAREER' OR ("source" = 'careers' AND "sourceCategory" IS NULL))
       AND "source" IN ('careers')`
  );
  console.log(`[UI-careers] /api/jobs?source=careers&sourceCategory=COMPANY_CAREER count = ${careersTab.n}`);

  // ── Portals tab: /api/portal-jobs?portal=all&limit=1 ──
  // portalCondition = { source: { in: PORTAL_SOURCES } }, getActiveJobWhereClause wraps:
  // isActive=true AND (expiresAt IS NULL OR expiresAt>now) — the Prisma clause does NOT
  // include the 30d recency filter (that lives only in isJobActive/markExpiredJobsInactive).
  const PORTAL_SOURCES = ["linkedin", "indeed", "internshala", "wellfound", "naukri", "foundit", "glassdoor", "jooble", "adzuna", "himalayas", "ziprecruiter"];
  const portalsTab = await one(
    `SELECT count(*)::int AS n FROM jobs
     WHERE "isActive" = true AND ("expiresAt" IS NULL OR "expiresAt" > now())
       AND "source" = ANY($1)`,
    [PORTAL_SOURCES]
  );
  console.log(`[UI-portals] /api/portal-jobs?portal=all count = ${portalsTab.n}`);

  console.log(`\n[UI-total] careers + portals = ${careersTab.n + portalsTab.n}`);

  // What the UI heroes actually display: isRestricted caps at 40 for logged-out;
  // logged-in free users get full counts. Dashboard hero uses dashboard route:
  // totalCount = careersCount + portalCount — check dashboard route logic quickly.
  const dashCareers = await one(
    `SELECT count(*)::int AS n FROM jobs
     WHERE "isActive" = true AND ("expiresAt" IS NULL OR "expiresAt" > now())
       AND (source = 'careers' OR "sourceCategory" = 'COMPANY_CAREER')`
  );
  console.log(`[dashboard careersCount clause] = ${dashCareers.n}`);

  await pool.end();
}

main().catch((e) => { console.error(e); process.exit(1); });
