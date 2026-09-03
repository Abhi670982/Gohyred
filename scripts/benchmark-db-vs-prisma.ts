/**
 * Standalone Database vs. Prisma Performance Profiling Benchmark
 *
 * Compares:
 *   1. Direct PostgreSQL (`pg` pool) client round-trip wall-clock time
 *   2. PostgreSQL internal engine execution time via EXPLAIN (ANALYZE, BUFFERS)
 *   3. Prisma Client ORM wall-clock time (@prisma/client + @prisma/adapter-pg)
 *
 * Usage:
 *   npx tsx scripts/benchmark-db-vs-prisma.ts
 *
 * Safety:
 *   - Read-only operations only (SELECT, COUNT, GROUP BY, EXPLAIN)
 *   - No data modifications or schema changes
 *   - Credentials loaded strictly from environment (DATABASE_URL)
 */

import dotenv from "dotenv";
import path from "path";

// Load environment variables from .env and .env.local
dotenv.config({ path: path.resolve(process.cwd(), ".env.local") });
dotenv.config({ path: path.resolve(process.cwd(), ".env") });

import { Pool, PoolClient } from "pg";
import { prisma } from "../src/lib/prisma";
import { getActiveJobWhereClause } from "../src/lib/job-freshness";
import { LIGHT_JOB_LIST_SELECT, PORTAL_JOB_LIST_SELECT } from "../src/lib/pipeline";

const DEDICATED_PORTALS = ["linkedin", "indeed", "internshala", "wellfound", "naukri", "foundit", "glassdoor"];
const PORTAL_SOURCES = [...DEDICATED_PORTALS, "jooble", "adzuna", "himalayas", "ziprecruiter"];

interface QueryBenchmarkResult {
  operation: string;
  cold: {
    pgRoundTripMs: number;
    pgEngineMs?: number;
    prismaMs: number;
  };
  warm: {
    pgRoundTripAvgMs: number;
    pgRoundTripMinMs: number;
    pgRoundTripMaxMs: number;
    pgEngineAvgMs?: number;
    prismaAvgMs: number;
    prismaMinMs: number;
    prismaMaxMs: number;
    networkOverheadAvgMs: number;
    prismaOverheadAvgMs: number;
  };
}

// Helper to extract Execution Time from EXPLAIN (ANALYZE) text output
function parseExplainExecutionTime(explainRows: { "QUERY PLAN": string }[]): number | undefined {
  for (const row of explainRows) {
    const text = row["QUERY PLAN"];
    const match = text.match(/Execution Time:\s*([0-9.]+)\s*ms/i);
    if (match) {
      return parseFloat(match[1]);
    }
  }
  return undefined;
}

// Raw SQL query templates equivalent to Prisma where clauses
const ACTIVE_DATE_SQL = `
  "isActive" = true
  AND NOT ("postedAtDate" > NOW() + INTERVAL '1 hour')
  AND (
    "expiresAt" > NOW()
    OR ("expiresAt" IS NULL AND "postedAtDate" >= NOW() - INTERVAL '30 days')
    OR ("expiresAt" IS NULL AND "postedAtDate" IS NULL AND "fetchedAt" >= NOW() - INTERVAL '30 days')
  )
`;

const SQL_QUERIES = {
  careersFetch: `
    SELECT id, title, company, "companyLogo", "companyColor", location, "locationType",
           salary, experience, type, skills, "matchScore", "postedAt", "postedAtDate",
           featured, source, "sourceCategory", "applyUrl"
    FROM jobs
    WHERE ${ACTIVE_DATE_SQL}
      AND ("sourceCategory" = 'COMPANY_CAREER' OR (source = 'careers' AND "sourceCategory" IS NULL))
    ORDER BY "postedAtDate" DESC, id DESC
    LIMIT 20
  `,
  careersCount: `
    SELECT COUNT(*)::int AS count
    FROM jobs
    WHERE ${ACTIVE_DATE_SQL}
      AND ("sourceCategory" = 'COMPANY_CAREER' OR (source = 'careers' AND "sourceCategory" IS NULL))
  `,
  portalsFetch: `
    SELECT id, title, company, "companyLogo", "companyColor", location, "locationType",
           salary, experience, type, skills, "matchScore", "postedAt", "postedAtDate",
           featured, source, "sourceCategory", "applyUrl", "sourceId", "sourceUrl",
           "isRemote", "experienceLevel", "salaryMin", "salaryMax", city, country, "jobType"
    FROM jobs
    WHERE ${ACTIVE_DATE_SQL}
      AND ("sourceCategory" = 'JOB_PORTAL' OR (source = ANY($1::text[]) AND "sourceCategory" IS NULL))
    ORDER BY "postedAtDate" DESC, id DESC
    LIMIT 20
  `,
  portalsGroupBy: `
    SELECT source, COUNT(id)::int AS count
    FROM jobs
    WHERE ${ACTIVE_DATE_SQL}
      AND source = ANY($1::text[])
    GROUP BY source
  `,
  searchFetch: `
    SELECT id, title, company, "companyLogo", "companyColor", location, "locationType",
           salary, experience, type, skills, "matchScore", "postedAt", "postedAtDate",
           featured, source, "sourceCategory", "applyUrl"
    FROM jobs
    WHERE ${ACTIVE_DATE_SQL}
      AND (
        title ILIKE $1
        OR company ILIKE $1
        OR description ILIKE $1
      )
    ORDER BY "postedAtDate" DESC, id DESC
    LIMIT 20
  `,
};

async function main() {
  const dbUrl = process.env.DATABASE_URL;
  if (!dbUrl) {
    console.error("❌ ERROR: DATABASE_URL is not set in environment or .env file.");
    process.exit(1);
  }

  // Obfuscate host for display
  const maskedUrl = dbUrl.replace(/\/\/[^:]+:[^@]+@/, "//***:***@");
  console.log("═══════════════════════════════════════════════════════════════════════");
  console.log("  JobFusion Database Latency Dissection Benchmark");
  console.log("  Target: Direct pg Pool vs. PrismaPg Adapter vs. PostgreSQL Engine");
  console.log("  Database: " + maskedUrl);
  console.log("═══════════════════════════════════════════════════════════════════════\n");

  const pool = new Pool({
    connectionString: dbUrl,
    max: 10,
    connectionTimeoutMillis: 5000,
  });

  // ── Step 0: Ping / Connection Checkout Latency ─────────────────────────────
  console.log("─── STEP 0: CONNECTION CHECKOUT & PING ──────────────────────────");
  const tConnect0 = performance.now();
  const client: PoolClient = await pool.connect();
  const connectDuration = performance.now() - tConnect0;

  const tPing0 = performance.now();
  await client.query("SELECT 1 AS ping");
  const pingDuration = performance.now() - tPing0;
  client.release();

  console.log(`  Initial Pool Connect Latency: ${connectDuration.toFixed(2)} ms`);
  console.log(`  Simple SELECT 1 Round-Trip:   ${pingDuration.toFixed(2)} ms\n`);

  const NUM_WARM_TRIALS = 5;

  // Operations to test
  const operations = [
    {
      name: "1. Company Careers Fetch (20 rows)",
      runPg: (c: PoolClient) => c.query(SQL_QUERIES.careersFetch),
      explainPg: (c: PoolClient) => c.query<{ "QUERY PLAN": string }>(`EXPLAIN (ANALYZE, BUFFERS, FORMAT TEXT) ${SQL_QUERIES.careersFetch}`),
      runPrisma: () => prisma.job.findMany({
        where: getActiveJobWhereClause({
          OR: [
            { sourceCategory: "COMPANY_CAREER" },
            { AND: [{ source: "careers" }, { sourceCategory: null }] },
          ],
        }),
        select: LIGHT_JOB_LIST_SELECT,
        orderBy: [{ postedAtDate: "desc" }, { id: "desc" }],
        take: 20,
      }),
    },
    {
      name: "2. Company Careers COUNT(*)",
      runPg: (c: PoolClient) => c.query(SQL_QUERIES.careersCount),
      explainPg: (c: PoolClient) => c.query<{ "QUERY PLAN": string }>(`EXPLAIN (ANALYZE, BUFFERS, FORMAT TEXT) ${SQL_QUERIES.careersCount}`),
      runPrisma: () => prisma.job.count({
        where: getActiveJobWhereClause({
          OR: [
            { sourceCategory: "COMPANY_CAREER" },
            { AND: [{ source: "careers" }, { sourceCategory: null }] },
          ],
        }),
      }),
    },
    {
      name: "3. Job Portals Fetch (20 rows)",
      runPg: (c: PoolClient) => c.query(SQL_QUERIES.portalsFetch, [PORTAL_SOURCES]),
      explainPg: (c: PoolClient) => c.query<{ "QUERY PLAN": string }>(
        `EXPLAIN (ANALYZE, BUFFERS, FORMAT TEXT)
         SELECT id, title, company, "companyLogo", "companyColor", location, "locationType",
                salary, experience, type, skills, "matchScore", "postedAt", "postedAtDate",
                featured, source, "sourceCategory", "applyUrl", "sourceId", "sourceUrl",
                "isRemote", "experienceLevel", "salaryMin", "salaryMax", city, country, "jobType"
         FROM jobs
         WHERE ${ACTIVE_DATE_SQL}
           AND ("sourceCategory" = 'JOB_PORTAL' OR (source IN (${PORTAL_SOURCES.map(s => `'${s}'`).join(",")}) AND "sourceCategory" IS NULL))
         ORDER BY "postedAtDate" DESC, id DESC
         LIMIT 20`
      ),
      runPrisma: () => prisma.job.findMany({
        where: getActiveJobWhereClause({
          OR: [
            { sourceCategory: "JOB_PORTAL" },
            { AND: [{ source: { in: PORTAL_SOURCES } }, { sourceCategory: null }] },
          ],
        }),
        select: PORTAL_JOB_LIST_SELECT,
        orderBy: [{ postedAtDate: "desc" }, { id: "desc" }],
        take: 20,
      }),
    },
    {
      name: "4. Job Portals GroupBy (source aggregates)",
      runPg: (c: PoolClient) => c.query(SQL_QUERIES.portalsGroupBy, [PORTAL_SOURCES]),
      explainPg: (c: PoolClient) => c.query<{ "QUERY PLAN": string }>(
        `EXPLAIN (ANALYZE, BUFFERS, FORMAT TEXT)
         SELECT source, COUNT(id)::int AS count
         FROM jobs
         WHERE ${ACTIVE_DATE_SQL}
           AND source IN (${PORTAL_SOURCES.map(s => `'${s}'`).join(",")})
         GROUP BY source`
      ),
      runPrisma: () => prisma.job.groupBy({
        by: ["source"],
        where: {
          AND: [
            getActiveJobWhereClause({ source: { in: PORTAL_SOURCES } }),
            { source: { in: PORTAL_SOURCES } },
          ],
        },
        _count: { id: true },
      }),
    },
    {
      name: "5. Keyword Search: 'fullstack'",
      runPg: (c: PoolClient) => c.query(SQL_QUERIES.searchFetch, ["%fullstack%"]),
      explainPg: (c: PoolClient) => c.query<{ "QUERY PLAN": string }>(
        `EXPLAIN (ANALYZE, BUFFERS, FORMAT TEXT)
         SELECT id, title, company, "companyLogo", "companyColor", location, "locationType",
                salary, experience, type, skills, "matchScore", "postedAt", "postedAtDate",
                featured, source, "sourceCategory", "applyUrl"
         FROM jobs
         WHERE ${ACTIVE_DATE_SQL}
           AND (title ILIKE '%fullstack%' OR company ILIKE '%fullstack%' OR description ILIKE '%fullstack%')
         ORDER BY "postedAtDate" DESC, id DESC
         LIMIT 20`
      ),
      runPrisma: () => prisma.job.findMany({
        where: getActiveJobWhereClause({
          AND: [
            {
              OR: [
                { title: { contains: "fullstack", mode: "insensitive" } },
                { company: { contains: "fullstack", mode: "insensitive" } },
                { description: { contains: "fullstack", mode: "insensitive" } },
              ],
            },
          ],
        }),
        select: LIGHT_JOB_LIST_SELECT,
        orderBy: [{ postedAtDate: "desc" }, { id: "desc" }],
        take: 20,
      }),
    },
  ];

  const results: QueryBenchmarkResult[] = [];

  for (const op of operations) {
    console.log(`─── BENCHMARKING: ${op.name} ───`);

    // 1. Direct PG Cold Iteration
    const pgClient = await pool.connect();
    const tPgCold0 = performance.now();
    await op.runPg(pgClient);
    const pgColdRoundTrip = performance.now() - tPgCold0;

    let pgColdEngineTime: number | undefined;
    try {
      const explainRes = await op.explainPg(pgClient);
      pgColdEngineTime = parseExplainExecutionTime(explainRes.rows);
    } catch { /* ignore explain error if any */ }
    pgClient.release();

    // 2. Prisma Cold Iteration
    const tPrismaCold0 = performance.now();
    await op.runPrisma();
    const prismaColdDuration = performance.now() - tPrismaCold0;

    // 3. Direct PG Warm Iterations
    const pgWarmTimes: number[] = [];
    const pgEngineTimes: number[] = [];
    for (let i = 0; i < NUM_WARM_TRIALS; i++) {
      const c = await pool.connect();
      const t0 = performance.now();
      await op.runPg(c);
      pgWarmTimes.push(performance.now() - t0);

      try {
        const exp = await op.explainPg(c);
        const engineTime = parseExplainExecutionTime(exp.rows);
        if (engineTime !== undefined) pgEngineTimes.push(engineTime);
      } catch {}
      c.release();
    }

    // 4. Prisma Warm Iterations
    const prismaWarmTimes: number[] = [];
    for (let i = 0; i < NUM_WARM_TRIALS; i++) {
      const t0 = performance.now();
      await op.runPrisma();
      prismaWarmTimes.push(performance.now() - t0);
    }

    const pgRoundTripAvg = pgWarmTimes.reduce((a, b) => a + b, 0) / pgWarmTimes.length;
    const pgRoundTripMin = Math.min(...pgWarmTimes);
    const pgRoundTripMax = Math.max(...pgWarmTimes);

    const pgEngineAvg = pgEngineTimes.length > 0
      ? pgEngineTimes.reduce((a, b) => a + b, 0) / pgEngineTimes.length
      : undefined;

    const prismaAvg = prismaWarmTimes.reduce((a, b) => a + b, 0) / prismaWarmTimes.length;
    const prismaMin = Math.min(...prismaWarmTimes);
    const prismaMax = Math.max(...prismaWarmTimes);

    const networkOverheadAvg = pgEngineAvg !== undefined ? Math.max(0, pgRoundTripAvg - pgEngineAvg) : 0;
    const prismaOverheadAvg = Math.max(0, prismaAvg - pgRoundTripAvg);

    console.log(`  [Cold]   Direct PG: ${pgColdRoundTrip.toFixed(2)} ms (Engine: ${pgColdEngineTime?.toFixed(2) ?? "n/a"} ms) | Prisma: ${prismaColdDuration.toFixed(2)} ms`);
    console.log(`  [Warm Avg] Direct PG RTT:  ${pgRoundTripAvg.toFixed(2)} ms (min: ${pgRoundTripMin.toFixed(2)}, max: ${pgRoundTripMax.toFixed(2)})`);
    if (pgEngineAvg !== undefined) {
      console.log(`             Postgres Engine:  ${pgEngineAvg.toFixed(2)} ms`);
      console.log(`             Network Latency:  ${networkOverheadAvg.toFixed(2)} ms (RTT - Engine)`);
    }
    console.log(`             Prisma Client:   ${prismaAvg.toFixed(2)} ms (min: ${prismaMin.toFixed(2)}, max: ${prismaMax.toFixed(2)})`);
    console.log(`             Prisma Overhead: ${prismaOverheadAvg.toFixed(2)} ms (Prisma - PG RTT)\n`);

    results.push({
      operation: op.name,
      cold: {
        pgRoundTripMs: +pgColdRoundTrip.toFixed(2),
        pgEngineMs: pgColdEngineTime !== undefined ? +pgColdEngineTime.toFixed(2) : undefined,
        prismaMs: +prismaColdDuration.toFixed(2),
      },
      warm: {
        pgRoundTripAvgMs: +pgRoundTripAvg.toFixed(2),
        pgRoundTripMinMs: +pgRoundTripMin.toFixed(2),
        pgRoundTripMaxMs: +pgRoundTripMax.toFixed(2),
        pgEngineAvgMs: pgEngineAvg !== undefined ? +pgEngineAvg.toFixed(2) : undefined,
        prismaAvgMs: +prismaAvg.toFixed(2),
        prismaMinMs: +prismaMin.toFixed(2),
        prismaMaxMs: +prismaMax.toFixed(2),
        networkOverheadAvgMs: +networkOverheadAvg.toFixed(2),
        prismaOverheadAvgMs: +prismaOverheadAvg.toFixed(2),
      },
    });
  }

  // ── Final Comparative Table ───────────────────────────────────────────────
  console.log("═══════════════════════════════════════════════════════════════════════");
  console.log("  SUMMARY TABLE (Warm Averages in Milliseconds)");
  console.log("═══════════════════════════════════════════════════════════════════════");
  console.log(
    "Operation".padEnd(36) +
    "Engine".padEnd(10) +
    "PG RTT".padEnd(12) +
    "Net RTT".padEnd(12) +
    "Prisma".padEnd(12) +
    "Prisma Diff"
  );
  console.log("─".repeat(92));

  for (const r of results) {
    const eng = r.warm.pgEngineAvgMs !== undefined ? `${r.warm.pgEngineAvgMs} ms` : "n/a";
    const pgRtt = `${r.warm.pgRoundTripAvgMs} ms`;
    const netRtt = `${r.warm.networkOverheadAvgMs} ms`;
    const prismaTime = `${r.warm.prismaAvgMs} ms`;
    const diff = `+${r.warm.prismaOverheadAvgMs} ms`;

    console.log(
      r.operation.padEnd(36) +
      eng.padEnd(10) +
      pgRtt.padEnd(12) +
      netRtt.padEnd(12) +
      prismaTime.padEnd(12) +
      diff
    );
  }
  console.log("═══════════════════════════════════════════════════════════════════════\n");

  await pool.end();
  await prisma.$disconnect();
}

main().catch((err) => {
  console.error("Benchmark error:", err);
  process.exit(1);
});
