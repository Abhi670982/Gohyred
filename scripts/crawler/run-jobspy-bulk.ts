/**
 * JobSpy Bulk Crawler Runner (CLI)
 *
 * Fetch phase: spawns the Python JobSpy worker (`.venv-jobspy`) once per search
 * configuration. Ingestion phase: delegates to the shared ingestion pipeline
 * (`src/lib/crawler-orchestrator/jobspy-ingest.ts`) — the SAME path used by the
 * Unified Crawler Orchestrator, so there is exactly ONE JobSpy
 * validation/dedup/persistence implementation.
 *
 * Safety model:
 *   - Dry-run is the DEFAULT. Database writes require an explicit `--write`.
 *   - A search configuration that fails is recorded and skipped; the remaining
 *     configurations still run and their results are still ingested.
 *   - The run is labelled SUCCESS / PARTIAL / FAILED from what actually
 *     happened. A run that retrieved nothing is never reported as a success.
 */

import fs from "fs";
import path from "path";
import { spawnSync } from "child_process";
import {
  ingestJobSpyOutputs,
  readJobSpyOutputFile,
  jobSpyTempOutputPath,
  type JobSpyIngestStats,
  type JobSpyOutput,
} from "@/lib/crawler-orchestrator/jobspy-ingest";
import {
  JOBSPY_DEFAULT_CONFIG_REL,
  jobSpyScriptPath,
  resolveJobSpyPython,
} from "@/lib/crawler-orchestrator/jobspy-env";
import { JobSpyError, toJobSpyError } from "@/lib/crawler-orchestrator/jobspy-errors";
import {
  formatCrawlSummary,
  parseSitesArg,
  partitionSites,
  JOBSPY_FRESHNESS_DAYS,
  type SiteReport,
} from "@/lib/crawler-orchestrator/jobspy-normalize";

// ── CLI argument parsing ───────────────────────────────────────────────────

const args = process.argv.slice(2);

const getArgValue = (argName: string, defaultValue: string): string => {
  const index = args.findIndex((a) => a === argName || a.startsWith(`${argName}=`));
  if (index === -1) return defaultValue;
  if (args[index].includes("=")) return args[index].split("=").slice(1).join("=");
  return args[index + 1] || defaultValue;
};

const hasQueryFlags = args.some((a) => a.startsWith("--keywords") || a.startsWith("--location"));
const useConfig = args.includes("--config") || !hasQueryFlags;
const isDryRun = !args.includes("--write");

/** Delay between search configurations, to respect board rate limits. */
const INTER_CONFIG_DELAY_MS = 1500;

interface SearchConfig {
  keywords: string;
  location: string;
  results_wanted: number;
  sites: string;
}

function parsePositiveInt(raw: string, label: string, fallback: number): number {
  const value = Number.parseInt(raw, 10);
  if (!Number.isFinite(value) || value <= 0) {
    console.error(`[Runner] Invalid --${label}="${raw}"; using ${fallback}.`);
    return fallback;
  }
  return value;
}

async function main() {
  const mode = isDryRun ? "DRY-RUN" : "PRODUCTION (DB Write)";
  console.log("============================================================");
  console.log("=== GOHYRED JOBSPY BULK CRAWLER RUNNER ===");
  console.log(`=== Execution Mode: ${mode} ===`);
  console.log("============================================================");

  const now = new Date();
  const cutoff = new Date(Date.now() - JOBSPY_FRESHNESS_DAYS * 24 * 60 * 60 * 1000);
  console.log(`[Cutoff Logic] Local current time: ${now.toISOString()}`);
  console.log(
    `[Cutoff Logic] Expiry threshold (${JOBSPY_FRESHNESS_DAYS} days ago): ${cutoff.toISOString()}`
  );
  console.log(
    `[Cutoff Logic] Rule: Opportunity age > ${JOBSPY_FRESHNESS_DAYS} days or unparseable date = REJECTED\n`
  );

  // ── Environment ─────────────────────────────────────────────────────────
  // resolveJobSpyPython throws ENVIRONMENT_NOT_READY with the exact setup
  // command; a missing venv is a first-run state, not an unexplained crash.
  const python = resolveJobSpyPython();
  const pythonScript = jobSpyScriptPath();
  console.log(`[Runner] Python interpreter : ${python.path} (${python.source})`);
  console.log(`[Runner] Python worker      : ${path.relative(process.cwd(), pythonScript)}`);

  if (!fs.existsSync(pythonScript)) {
    throw new JobSpyError("ENVIRONMENT_NOT_READY", `JobSpy Python worker not found at ${pythonScript}.`, {
      remedy: "Restore scripts/crawler/jobspy_crawler.py from version control.",
    });
  }

  // ── Configurations ──────────────────────────────────────────────────────
  const configurations: SearchConfig[] = [];
  const failedConfigs: string[] = [];
  const siteReports: SiteReport[] = [];
  const sitesRequested: string[] = [];

  if (args.includes("--all-countries")) {
    const allCountries = [
      "Argentina", "Australia", "Austria", "Bahrain", "Belgium", "Brazil", "Canada", "Chile", "China",
      "Colombia", "Costa Rica", "Czech Republic", "Denmark", "Ecuador", "Egypt", "Finland", "France",
      "Germany", "Greece", "Hong Kong", "Hungary", "India", "Indonesia", "Ireland", "Israel", "Italy",
      "Japan", "Kuwait", "Luxembourg", "Malaysia", "Mexico", "Morocco", "Netherlands", "New Zealand",
      "Nigeria", "Norway", "Oman", "Pakistan", "Panama", "Peru", "Philippines", "Poland", "Portugal",
      "Qatar", "Romania", "Saudi Arabia", "Singapore", "South Africa", "South Korea", "Spain", "Sweden",
      "Switzerland", "Taiwan", "Thailand", "Turkey", "Ukraine", "United Arab Emirates", "United Kingdom", "United States",
      "Venezuela", "Vietnam"
    ];
    const perCountry = parsePositiveInt(getArgValue("--results-per-country", "10"), "results-per-country", 10);
    for (const country of allCountries) {
      configurations.push({
        keywords: "",
        location: country,
        results_wanted: perCountry,
        sites: getArgValue("--sites", "indeed"),
      });
    }
    console.log(
      `[Runner] --all-countries detected. Generated ${configurations.length} country search configurations.`
    );
  } else if (useConfig) {
    const configFilePath = path.resolve(
      process.cwd(),
      getArgValue("--config-file", JOBSPY_DEFAULT_CONFIG_REL)
    );
    if (!fs.existsSync(configFilePath)) {
      throw new JobSpyError(
        "ENVIRONMENT_NOT_READY",
        `Search config file not found at ${configFilePath}.`,
        { remedy: `Pass --keywords/--location for an ad-hoc search, or --config-file pointing at ${JOBSPY_DEFAULT_CONFIG_REL}.` }
      );
    }
    let parsed: any;
    try {
      parsed = JSON.parse(fs.readFileSync(configFilePath, "utf-8"));
    } catch (err: any) {
      throw new JobSpyError("PARSE_FAILED", `Config file ${configFilePath} is not valid JSON: ${err?.message}`, {
        remedy: "Fix the JSON syntax in the config file.",
      });
    }
    configurations.push(...(parsed.search_configurations ?? []));
    console.log(
      `[Runner] Loaded ${configurations.length} search configurations from ${path.basename(configFilePath)}.`
    );
  } else {
    configurations.push({
      keywords: getArgValue("--keywords", "software engineer"),
      location: getArgValue("--location", "India"),
      results_wanted: parsePositiveInt(getArgValue("--results-wanted", "100"), "results-wanted", 100),
      sites: getArgValue("--sites", "indeed,linkedin,zip_recruiter,glassdoor"),
    });
    console.log("[Runner] Running single query configuration from CLI flags.");
  }

  for (const config of configurations) {
    sitesRequested.push(...parseSitesArg(config.sites));
  }

  // ── Fetch phase ─────────────────────────────────────────────────────────
  const outputs: JobSpyOutput[] = [];

  for (let i = 0; i < configurations.length; i++) {
    const config = configurations[i];

    if (i > 0) {
      console.log(`\n[Runner] Rate limiting: sleeping ${INTER_CONFIG_DELAY_MS}ms...`);
      await new Promise((resolve) => setTimeout(resolve, INTER_CONFIG_DELAY_MS));
    }

    console.log(`\n--- Configuration [${i + 1}/${configurations.length}] ---`);
    console.log(`Keywords: "${config.keywords}" | Location: "${config.location}" | Target: ${config.sites}`);

    const requested = parseSitesArg(config.sites);
    const { supported, unsupported } = partitionSites(requested);
    for (const site of unsupported) {
      siteReports.push({
        site,
        status: "unsupported",
        rawCount: 0,
        acceptedCount: 0,
        error: "not implemented by the pinned python-jobspy release",
        errorCode: "SITE_FAILED",
      });
    }
    if (unsupported.length > 0) {
      console.error(
        `[Runner] Skipping site(s) not implemented by the pinned JobSpy release: ${unsupported.join(", ")}`
      );
    }
    if (supported.length === 0) {
      const reason = `No supported site in "${config.sites}"`;
      failedConfigs.push(reason);
      console.error(`[Runner] ${reason}. Skipping configuration.`);
      continue;
    }

    const tempOutputFile = jobSpyTempOutputPath();

    const spawnRes = spawnSync(
      python.path,
      [
        pythonScript,
        "--keywords", config.keywords,
        "--location", config.location,
        "--results-wanted", String(config.results_wanted),
        "--sites", supported.join(","),
        "--output", tempOutputFile,
      ],
      { stdio: "inherit" }
    );

    try {
      if (spawnRes.error) {
        failedConfigs.push(
          `keywords="${config.keywords}" location="${config.location}": could not spawn worker (${spawnRes.error.message})`
        );
        continue;
      }
      if (spawnRes.status !== 0) {
        failedConfigs.push(
          `keywords="${config.keywords}" location="${config.location}": worker exited with status ${spawnRes.status}`
        );
        continue;
      }
      if (!fs.existsSync(tempOutputFile)) {
        failedConfigs.push(
          `keywords="${config.keywords}" location="${config.location}": worker produced no output file`
        );
        continue;
      }
      outputs.push(readJobSpyOutputFile(tempOutputFile));
    } catch (err) {
      const jobSpyErr = toJobSpyError(err, "PARSE_FAILED");
      failedConfigs.push(
        `keywords="${config.keywords}" location="${config.location}": ${jobSpyErr.message}`
      );
    } finally {
      try { fs.unlinkSync(tempOutputFile); } catch { /* ignore */ }
    }
  }

  console.log("\n[Runner] Fetch phase complete. Ingesting via shared JobSpy pipeline...");

  // ── Ingestion phase ─────────────────────────────────────────────────────
  const stats: JobSpyIngestStats = await ingestJobSpyOutputs(outputs, { write: !isDryRun });

  // ── Report ──────────────────────────────────────────────────────────────
  console.log("\n" + formatCrawlSummary({
    mode,
    sitesRequested: Array.from(new Set(sitesRequested)),
    siteReports: [...siteReports, ...stats.siteReports],
    rawJobs: stats.totalFetched,
    validJobs: stats.validJobs,
    rejections: stats.rejections,
    workerRejections: stats.workerRejections,
    duplicatesInDb: stats.duplicateDBCount,
    duplicatesInBatch: stats.duplicateBatchCount,
    jobsWritten: isDryRun ? 0 : stats.persistedCount,
    failedConfigs,
  }));

  console.log("  Source breakdown (new records, after dedup):");
  if (Object.keys(stats.sourceTotals).length === 0) {
    console.log("    (none)");
  }
  for (const [src, count] of Object.entries(stats.sourceTotals)) {
    console.log(`    - ${src.toUpperCase()}: ${count}`);
  }

  if (stats.jobTypeTotals && Object.keys(stats.jobTypeTotals).length > 0) {
    console.log("  Job-type breakdown (new records, after dedup):");
    for (const [jt, count] of Object.entries(stats.jobTypeTotals)) {
      console.log(`    - ${jt.toUpperCase()}: ${count}`);
    }
  }

  if (stats.portalErrors.length > 0) {
    console.log("  Portal log messages captured:");
    for (const message of Array.from(new Set(stats.portalErrors))) {
      console.log(`    * ${message}`);
    }
  }
  console.log("");
}

main().catch((err) => {
  const jobSpyErr = toJobSpyError(err, "JOBSPY_EXECUTION_FAILED");
  console.error(`\n[Runner] ${jobSpyErr.toOperatorString()}`);
  if (!(err instanceof JobSpyError) && jobSpyErr.stack) {
    console.error(jobSpyErr.stack);
  }
  process.exit(1);
});
