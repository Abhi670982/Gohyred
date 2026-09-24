/**
 * One-shot, idempotent, non-destructive passivation of career_boards rows
 * whose Greenhouse identity is permanently invalid (HTTP 404 on both the
 * boards API and web frontend; confirmed against each company's official
 * career page on 2026-09-24). Run with:
 *
 *   npx tsx --env-file=.env src/scripts/retire-stale-career-boards.ts
 *
 * Effects (per board): isEnabled=false, lastCrawlStatus=RETIRED,
 * lastError="RETIRED: HTTP 404". The row is KEPT (so V2 REGISTRY_SEED cannot
 * recreate it) and no job rows are touched. Safe to re-run (no-ops on rows
 * already retired).
 */
import { prisma } from "../lib/prisma";
import { retireCareerBoard } from "../lib/company-crawler/board/board-repo";

const TARGETS = [
  "clickhouse",
  "phonepe",
  "postman",
];

async function main() {
  console.log("[RetireStaleBoards] Auditing greenhouse boards: " + TARGETS.join(", "));

  const rows = await prisma.careerBoard.findMany({
    where: { provider: "greenhouse", boardId: { in: TARGETS } },
  });

  if (rows.length === 0) {
    console.log("[RetireStaleBoards] No matching boards found — nothing to do.");
    return;
  }

  let changed = 0;
  for (const row of rows) {
    const jobCount = await prisma.job.count({
      where: {
        sourceId: { startsWith: `${row.provider}_${row.boardId}` },
        isActive: true,
      },
    });
    console.log(`\n[Audit] ${row.provider}/${row.boardId}`);
    console.log(`  id=${row.id} isEnabled=${row.isEnabled} lastCrawlStatus=${row.lastCrawlStatus}`);
    console.log(`  lastError=${row.lastError ?? "-"} consecutiveFailures=${row.consecutiveFailures}`);
    console.log(`  lastJobCount=${row.lastJobCount ?? 0} activeJobsWithPrefix=${jobCount} (untouched)`);

    if (!row.isEnabled && row.lastCrawlStatus === "RETIRED") {
      console.log("  already retired — skipped");
      continue;
    }

    await retireCareerBoard(row.id, "HTTP 404");
    changed++;
    console.log("  → retired (isEnabled=false, lastCrawlStatus=RETIRED)");
  }

  const after = await prisma.careerBoard.findMany({
    where: { provider: "greenhouse", boardId: { in: TARGETS } },
    select: { boardId: true, isEnabled: true, lastCrawlStatus: true, lastError: true },
  });
  console.log("\n[RetireStaleBoards] After state:");
  for (const a of after) console.log(`  greenhouse:${a.boardId} isEnabled=${a.isEnabled} lastCrawlStatus=${a.lastCrawlStatus} lastError=${a.lastError}`);
  console.log(`[RetireStaleBoards] Rows changed: ${changed}`);
}

main()
  .catch((err) => {
    console.error("[RetireStaleBoards] FAILED:", err);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());