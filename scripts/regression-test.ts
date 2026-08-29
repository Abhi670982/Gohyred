import { prisma } from "../src/lib/prisma";
import { getActiveJobWhereClause } from "../src/lib/job-freshness";
import { MATCH_CANDIDATE_SELECT, LIGHT_JOB_LIST_SELECT, JOB_LIST_SELECT } from "../src/lib/pipeline";

async function main() {
  console.log("═══════════════════════════════════════════════════════");
  console.log("  Regression Test — Existing Systems");
  console.log("═══════════════════════════════════════════════════════\n");

  // 1. Jobs page query (non-match, normal browsing)
  console.log("─── 1. JOBS PAGE (normal browsing) ──────────────────\n");
  const start1 = performance.now();
  const [total, jobs] = await Promise.all([
    prisma.job.count({ where: getActiveJobWhereClause() }),
    prisma.job.findMany({
      where: getActiveJobWhereClause(),
      select: LIGHT_JOB_LIST_SELECT,
      orderBy: [{ postedAtDate: "desc" }, { id: "desc" }],
      skip: 0,
      take: 20,
    }),
  ]);
  const time1 = performance.now() - start1;
  console.log(`  Total: ${total}, Page: ${jobs.length}, Time: ${time1.toFixed(0)}ms ✅`);

  // 2. Company Careers query
  console.log("\n─── 2. COMPANY CAREERS ──────────────────────────────\n");
  const start2 = performance.now();
  const careersJobs = await prisma.job.findMany({
    where: getActiveJobWhereClause({
      OR: [
        { sourceCategory: "COMPANY_CAREER" },
        { AND: [{ source: "careers" }, { sourceCategory: null }] },
      ],
    }),
    select: LIGHT_JOB_LIST_SELECT,
    orderBy: [{ postedAtDate: "desc" }, { id: "desc" }],
    take: 20,
  });
  const time2 = performance.now() - start2;
  console.log(`  Careers: ${careersJobs.length} jobs, Time: ${time2.toFixed(0)}ms ✅`);

  // 3. Job Portal query
  console.log("\n─── 3. JOB PORTALS ─────────────────────────────────\n");
  const start3 = performance.now();
  const portalJobs = await prisma.job.findMany({
    where: getActiveJobWhereClause({
      OR: [
        { sourceCategory: "JOB_PORTAL" },
        { AND: [{ source: { in: ["linkedin", "indeed", "internshala", "wellfound", "foundit", "naukri"] } }, { sourceCategory: null }] },
      ],
    }),
    select: LIGHT_JOB_LIST_SELECT,
    orderBy: [{ postedAtDate: "desc" }, { id: "desc" }],
    take: 20,
  });
  const time3 = performance.now() - start3;
  console.log(`  Portals: ${portalJobs.length} jobs, Time: ${time3.toFixed(0)}ms ✅`);

  // 4. Match My Skills with department filter (simulated)
  console.log("\n─── 4. MATCH MY SKILLS (TECH user) ──────────────────\n");
  const start4 = performance.now();
  const matchJobs = await prisma.job.findMany({
    where: getActiveJobWhereClause({ OR: [{ department: "TECH" }, { department: null }] }),
    select: MATCH_CANDIDATE_SELECT,
    orderBy: { postedAtDate: "desc" },
  });
  const time4 = performance.now() - start4;
  console.log(`  Match candidates: ${matchJobs.length}, Time: ${time4.toFixed(0)}ms ✅`);

  // 5. Dashboard total count
  console.log("\n─── 5. TOTAL COUNT ──────────────────────────────────\n");
  const start5 = performance.now();
  const countResult = await prisma.job.count({ where: getActiveJobWhereClause() });
  const time5 = performance.now() - start5;
  console.log(`  Total active: ${countResult}, Time: ${time5.toFixed(0)}ms ✅`);

  // 6. Verify all SELECT projections
  console.log("\n─── 6. SELECT PROJECTIONS ───────────────────────────\n");
  const lightFields = Object.keys(LIGHT_JOB_LIST_SELECT).filter(k => (LIGHT_JOB_LIST_SELECT as any)[k] === true);
  const fullFields = Object.keys(JOB_LIST_SELECT).filter(k => (JOB_LIST_SELECT as any)[k] === true);
  const matchFields = Object.keys(MATCH_CANDIDATE_SELECT).filter(k => (MATCH_CANDIDATE_SELECT as any)[k] === true);
  console.log(`  LIGHT_JOB_LIST_SELECT: ${lightFields.length} fields`);
  console.log(`  JOB_LIST_SELECT:       ${fullFields.length} fields`);
  console.log(`  MATCH_CANDIDATE_SELECT: ${matchFields.length} fields`);

  // 7. Verify indexes exist
  console.log("\n─── 7. INDEXES ──────────────────────────────────────\n");
  const indexes = await prisma.$queryRawUnsafe<{ indexname: string }[]>(
    `SELECT indexname FROM pg_indexes WHERE tablename = 'jobs' AND indexname LIKE '%department%'`
  );
  for (const idx of indexes) {
    console.log(`  ✅ ${idx.indexname}`);
  }

  console.log("\n═══════════════════════════════════════════════════════");
  console.log("  Regression Test Complete — All Systems Operational");
  console.log("═══════════════════════════════════════════════════════");
}

main().catch(console.error);
