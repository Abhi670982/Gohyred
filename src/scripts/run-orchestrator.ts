/**
 * Unified Crawler Orchestrator — Scheduled Worker
 *
 * Invoked by the GitHub Actions "crawler-worker" workflow (workflow_dispatch)
 * OR directly for local testing. Performs the ONE daily crawl for the
 * selected profile:
 *
 *   acquire orchestrator run guard (overlap/duplicate protection)
 *     → select deterministic daily profile (IST day key)
 *     → execute pipelines sequentially (careers → portals → jobspy → playwright)
 *     → finalize run metadata (status honest: SUCCESS / PARTIAL_SUCCESS / FAILED)
 *
 * Profile selection is a pure function of the IST calendar day, so workflow
 * retries/re-runs on the same day always select the SAME profile and are
 * overlap-guarded against concurrent duplicates.
 */

const args = process.argv.slice(2);
const getArg = (name: string, fallback: string): string => {
  const idx = args.findIndex((a) => a === `--${name}` || a.startsWith(`--${name}=`));
  if (idx === -1) return fallback;
  const raw = args[idx];
  if (raw.includes("=")) return raw.split("=")[1];
  return args[idx + 1] || fallback;
};

async function main() {
  // ── CRAWLER_ENABLED feature flag ──
  const crawlerEnabled = (process.env.CRAWLER_ENABLED ?? "true").toLowerCase();
  if (crawlerEnabled === "false" || crawlerEnabled === "0") {
    console.log("[Orchestrator] CRAWLER_ENABLED=false — no crawl will run.");
    process.exit(0);
  }

  const { prisma } = await import("../lib/prisma");
  const {
    acquireOrchestratorRun,
    executeOrchestratedRun,
    ALL_PIPELINES,
    ORCHESTRATOR_TRIGGER,
  } = await import("../lib/crawler-orchestrator/run");
  const { selectTodaysProfile } = await import("../lib/crawler-orchestrator/profiles");

  try {
    await prisma.$connect();
  } catch (dbErr: any) {
    console.error("[Orchestrator] DB connection failed:", dbErr.message);
    process.exit(1);
  }

  // 1. Overlap guard: a second concurrent orchestrator run exits cleanly.
  const guard = await acquireOrchestratorRun(ORCHESTRATOR_TRIGGER, "acquire");
  if (!guard) {
    console.log("[Orchestrator] Another orchestrator run is already in progress — exiting without duplicating work.");
    await prisma.$disconnect();
    process.exit(0);
  }

  // 2. Deterministic daily profile selection (retry-safe).
  const { dayKey, profile } = await selectTodaysProfile();
  console.log("============================================================");
  console.log("=== GOHYRED UNIFIED CRAWLER ORCHESTRATOR ===");
  console.log(`=== Day (IST): ${dayKey} ===`);
  console.log(`=== Profile: ${profile.name} (${profile.id}) ===`);
  console.log(`=== Keywords: ${profile.keywords.join(" | ")} ===`);
  console.log(`=== Location: ${profile.location} ===`);
  console.log("============================================================");

  // 3. Pipeline selection (default: all four).
  const pipelineArg = getArg("pipelines", "");
  const pipelines: string[] = pipelineArg
    ? pipelineArg.split(",").map((p) => p.trim()).filter(Boolean)
    : [...ALL_PIPELINES];

  try {
    const result = await executeOrchestratedRun({
      pipelines: pipelines as any,
      profile,
      dayKey,
      triggeredBy: ORCHESTRATOR_TRIGGER,
      crawlerRunId: guard.id,
    });

    console.log("============================================================");
    console.log(`=== ORCHESTRATED RUN COMPLETE — ${result.overallStatus} ===`);
    console.log("============================================================");
    for (const p of result.pipelines) {
      console.log(
        `  ${p.pipeline.padEnd(16)} ${p.status.padEnd(14)} found=${p.jobsFound} new=${p.jobsInserted} updated=${p.jobsUpdated} failed=${p.failures} ${p.error ? `err=${p.error}` : ""}`
      );
    }
    console.log(`  Total: found=${result.totalJobsFound} new=${result.totalInserted} updated=${result.totalUpdated} (${(result.durationMs / 1000).toFixed(1)}s)`);
    console.log("============================================================");

    if (result.overallStatus === "FAILED") {
      process.exitCode = 1;
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch(async (err) => {
  console.error("[Orchestrator Fatal]:", err);
  process.exit(1);
});

export {};
