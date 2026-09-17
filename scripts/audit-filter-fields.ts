/** READ-ONLY — distribution of type/jobType/experienceLevel/experience among active COMPANY_CAREER jobs. */
import "dotenv/config";
import { Pool } from "pg";

const pool = new Pool({ connectionString: process.env.DIRECT_URL || process.env.DATABASE_URL, max: 3 });

async function main() {
  const base = `WHERE "isActive" = true AND ("expiresAt" IS NULL OR "expiresAt" > now())
    AND ("sourceCategory" = 'COMPANY_CAREER' OR ("source" = 'careers' AND "sourceCategory" IS NULL))
    AND "source" IN ('careers')`;

  const rows = await pool.query(`
    SELECT
      count(*)::int AS total,
      count(*) FILTER (WHERE "type" IS NOT NULL)::int AS has_type,
      count(*) FILTER (WHERE "jobType" IS NOT NULL)::int AS has_jobtype,
      count(*) FILTER (WHERE "experienceLevel" IS NOT NULL)::int AS has_explvl,
      count(*) FILTER (WHERE "experience" IS NOT NULL AND "experience" <> '')::int AS has_exptext
    FROM jobs ${base}`);
  const r = rows.rows[0];
  console.log(`careers active total      : ${r.total}`);
  console.log(`  has type (enum)         : ${r.has_type}`);
  console.log(`  has jobType (string)    : ${r.has_jobtype}`);
  console.log(`  has experienceLevel     : ${r.has_explvl}`);
  console.log(`  has experience text     : ${r.has_exptext}`);

  const types = await pool.query(`SELECT COALESCE("type"::text, 'NULL') AS t, count(*)::int AS n FROM jobs ${base} GROUP BY 1 ORDER BY n DESC LIMIT 15`);
  console.log("\ntype distribution:");
  types.rows.forEach((x) => console.log(`  ${String(x.t).padEnd(16)} ${x.n}`));

  const jt = await pool.query(`SELECT COALESCE("jobType", 'NULL') AS t, count(*)::int AS n FROM jobs ${base} GROUP BY 1 ORDER BY n DESC LIMIT 15`);
  console.log("\njobType distribution:");
  jt.rows.forEach((x) => console.log(`  ${String(x.t).padEnd(16)} ${x.n}`));

  const el = await pool.query(`SELECT COALESCE("experienceLevel"::text, 'NULL') AS e, count(*)::int AS n FROM jobs ${base} GROUP BY 1 ORDER BY n DESC LIMIT 10`);
  console.log("\nexperienceLevel distribution:");
  el.rows.forEach((x) => console.log(`  ${String(x.e).padEnd(16)} ${x.n}`));

  const ex = await pool.query(`SELECT LEFT(COALESCE("experience", ''), 40) AS e, count(*)::int AS n FROM jobs ${base} GROUP BY 1 ORDER BY n DESC LIMIT 15`);
  console.log("\nexperience text samples:");
  ex.rows.forEach((x) => console.log(`  "${String(x.e).padEnd(40)}" ${x.n}`));

  // Portals comparison: internship + entry in jobType/exp fields
  const P = `WHERE "isActive" = true AND ("expiresAt" IS NULL OR "expiresAt" > now())
    AND ("sourceCategory" = 'JOB_PORTAL' OR ("source" IN ('linkedin','indeed','naukri','wellfound','internshala','foundit','glassdoor') AND "sourceCategory" IS NULL))`;
  const ptypes = await pool.query(`SELECT LOWER(COALESCE("jobType", "type"::text, 'NULL')) AS t, count(*)::int AS n FROM jobs ${P} GROUP BY 1 ORDER BY n DESC LIMIT 12`);
  console.log("\nPORTALS jobType distribution:");
  ptypes.rows.forEach((x) => console.log(`  ${String(x.t).padEnd(16)} ${x.n}`));
  const pel = await pool.query(`SELECT COALESCE("experienceLevel"::text, 'NULL') AS e, count(*)::int AS n FROM jobs ${P} GROUP BY 1 ORDER BY n DESC LIMIT 10`);
  console.log("\nPORTALS experienceLevel distribution:");
  pel.rows.forEach((x) => console.log(`  ${String(x.e).padEnd(16)} ${x.n}`));

  await pool.end();
}

main().catch((e) => { console.error(e); process.exit(1); });