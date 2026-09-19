/**
 * Manual Orchestrated Crawl (Admin / CLI)
 *
 * Runs ONE pipeline with explicit keyword/location inputs through the SAME
 * orchestrator paths used by the scheduled run (same guard, same profile
 * type, same telemetry). Used by the Admin "Run" buttons via the API and
 * available for local debugging.
 *
 * Usage:
 *   npx tsx src/scripts/run-orchestrator-manual.ts --pipeline jobspy --keyword "Software Engineer" --location India
 *   npx tsx src/scripts/run-orchestrator-manual.ts --pipeline playwright --keyword "Frontend Developer" --location Bangalore
 *   npx tsx src/scripts/run-orchestrator-manual.ts --pipeline job-portals --keyword "SDE" --location India
 *   npx tsx src/scripts/run-orchestrator-manual.ts --pipeline company-careers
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
  const crawlerEnabled = (process.env.CRAWLER_ENABLED ?? "true").toLowerCase();
  if (crawlerEnabled === "false" || crawlerEnabled === "0") {
    console.log("[Manual Run] CRAWLER_ENABLED=false — no crawl will run.");
    process.exit(0);
  }

  const pipeline = getArg("pipeline", "");
  if (!pipeline) {
    console.error("Usage: --pipeline <company-careers|job-portals|jobspy|playwright> [--keyword ...] [--location ...] [--sources ...]");
    process.exit(1);
  }

  const { prisma } = await import("../lib/prisma");
  const {
    acquireOrchestratorRun,
    executeOrchestratedRun,
    ORCHESTRATOR_MANUAL_TRIGGER,
  } = await import("../lib/crawler-orchestrator/run");
  const { istDayKey } = await import("../lib/crawler-orchestrator/profiles");

  const keyword = getArg("keyword", "");
  const location = getArg("location", "");
  const sources = getArg("sources", "");

  const profile = {
    id: "manual-run",
    name: `Manual: ${pipeline}`,
    keywords: keyword ? [keyword] : ["software engineer"],
    location: location || "India",
    ...(sources
      ? {
          playwrightSources: sources.split(",").map((s) => s.trim()),
          jobspySites: sources.split(",").map((s) => s.trim()),
        }
      : {}),
  };

  const guard = await acquireOrchestratorRun(ORCHESTRATOR_MANUAL_TRIGGER, istDayKey());
  if (!guard) {
    console.log("[Manual Run] A crawl is already in progress — try again after it finishes.");
    process.exit(0);
  }

  try {
    const result = await executeOrchestratedRun({
      pipelines: [pipeline as any],
      profile,
      dayKey: istDayKey(),
      triggeredBy: ORCHESTRATOR_MANUAL_TRIGGER,
      crawlerRunId: guard.id,
    });

    const p = result.pipelines[0];
    console.log(`[Manual Run] ${p.pipeline}: ${p.status} found=${p.jobsFound} new=${p.jobsInserted} updated=${p.jobsUpdated} (${(p.durationMs / 1000).toFixed(1)}s)${p.error ? ` error=${p.error}` : ""}`);
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error("[Manual Run Fatal]:", err);
  process.exit(1);
});

export {};
