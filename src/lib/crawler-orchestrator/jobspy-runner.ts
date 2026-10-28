/**
 * JobSpy — Programmatic Spawn Runner
 *
 * Thin wrapper used by the unified crawler orchestrator
 * (src/lib/crawler-orchestrator/run.ts). Locates the Python interpreter
 * through the shared `jobspy-env` module, spawns the worker once per keyword,
 * and hands every payload to the shared ingestion pipeline
 * (`jobspy-ingest.ts`) — the same code path the CLI uses.
 *
 * Per-keyword and per-site failures are recorded and returned rather than
 * thrown, so one blocked board or one failing search term never discards the
 * results of the others.
 */

import { spawnSync } from "child_process";
import fs from "fs";
import {
  ingestJobSpyOutputs,
  readJobSpyOutputFile,
  jobSpyTempOutputPath,
  type JobSpyIngestStats,
  type JobSpyOutput,
} from "./jobspy-ingest";
import { jobSpyScriptPath, resolveJobSpyPython } from "./jobspy-env";
import { JobSpyError } from "./jobspy-errors";
import { parseSitesArg, partitionSites, type SiteReport } from "./jobspy-normalize";
import type { CrawlerRunFinalizer } from "./run-finalizer";

export interface JobSpyRunOptions {
  keywords: string[];
  location: string;
  /** JobSpy sites (indeed, linkedin, zip_recruiter, glassdoor, google, ...). */
  sites?: string[];
  /** Results wanted per keyword search. */
  resultsWanted?: number;
  /** Persist to DB (false = dry-run). */
  write?: boolean;
  /** Run-level finalizer (orchestrator only) — defers enrich/cache to end-of-run. */
  finalizer?: CrawlerRunFinalizer | null;
}

export interface JobSpyRunResult extends JobSpyIngestStats {
  durationMs: number;
}

const DEFAULT_SITES = "indeed,linkedin,zip_recruiter";

/** Milliseconds between consecutive keyword searches (rate limiting). */
const INTER_KEYWORD_DELAY_MS = 1500;

/**
 * Hard ceiling for one keyword×sites scrape.
 *
 * The orchestrator runs FOUR pipelines sequentially under a 180-minute
 * workflow timeout. Without a per-spawn ceiling, a hung Playwright navigation
 * or a wedged board connection in the Python worker (which has no internal
 * global timeout) would hold the jobspy pipeline forever and starve the
 * remaining pipelines. The ceiling is sized from the worker's own bounds
 * (Glassdoor: 3 navigations × 45s + challenge waits ≈ 3-4 min) with headroom
 * for cold CI runners and slow boards; a timeout surfaces as
 * JOBSPY_EXECUTION_FAILED and the remaining keywords still run.
 */
const JOBSPY_SPAWN_TIMEOUT_MS = 8 * 60 * 1000;
// NOTE: transient site-level retries (e.g. a board blocking one keyword scrape)
// live INSIDE the Python worker's site loop (scripts/crawler/jobspy_crawler.py,
// SITE_RETRY_MAX/SITE_RETRY_DELAY_S) — at the exact failure point, so a retry
// re-runs one board instead of re-spawning every site for the keyword.
// Glassdoor is excluded there: it already retries internally.

export async function runJobSpyBulk(options: JobSpyRunOptions): Promise<JobSpyRunResult> {
  const started = Date.now();
  const write = options.write !== false;
  const keywords = options.keywords.length > 0 ? options.keywords : ["software engineer"];
  const location = options.location || "India";
  const sites = parseSitesArg(
    options.sites && options.sites.length > 0 ? options.sites.join(",") : DEFAULT_SITES
  );
  const resultsWanted = options.resultsWanted || 100;

  // ENVIRONMENT_NOT_READY / PYTHON_NOT_FOUND are thrown: without an interpreter
  // the pipeline cannot run at all, and the orchestrator must mark the pipeline
  // failed rather than report a zero-result success.
  const python = resolveJobSpyPython();

  const pythonScript = jobSpyScriptPath();
  if (!fs.existsSync(pythonScript)) {
    throw new JobSpyError("ENVIRONMENT_NOT_READY", `JobSpy Python worker not found at ${pythonScript}.`, {
      remedy: "Restore scripts/crawler/jobspy_crawler.py from version control.",
    });
  }

  const { supported, unsupported } = partitionSites(sites);
  if (unsupported.length > 0) {
    console.warn(
      `[JobSpy Runner] Skipping site(s) not implemented by the pinned JobSpy release: ${unsupported.join(", ")}`
    );
  }
  if (supported.length === 0) {
    throw new JobSpyError(
      "JOBSPY_EXECUTION_FAILED",
      `None of the requested sites are supported: ${sites.join(", ") || "(none)"}`,
      { remedy: `Use one of: ${supported.length === 0 ? "indeed, linkedin, zip_recruiter, glassdoor, google" : ""}` }
    );
  }

  const tempOutputFile = jobSpyTempOutputPath();
  const outputs: JobSpyOutput[] = [];
  const errors: string[] = [];
  const siteReports: SiteReport[] = [];
  const sitesRequested: string[] = [...sites];

  for (const unsupportedSite of unsupported) {
    siteReports.push({
      site: unsupportedSite,
      status: "unsupported",
      rawCount: 0,
      acceptedCount: 0,
      error: "not implemented by the pinned python-jobspy release",
      errorCode: "SITE_FAILED",
    });
  }

  for (let i = 0; i < keywords.length; i++) {
    if (i > 0) {
      await new Promise((resolve) => setTimeout(resolve, INTER_KEYWORD_DELAY_MS));
    }
    const keyword = keywords[i];
    console.log(
      `[JobSpy Runner] (${i + 1}/${keywords.length}) keywords="${keyword}" location="${location}" sites="${supported.join(",")}"`
    );

    const spawnRes = spawnSync(
      python.path,
      [
        pythonScript,
        "--keywords", keyword,
        "--location", location,
        "--results-wanted", String(resultsWanted),
        "--sites", supported.join(","),
        "--output", tempOutputFile,
      ],
      { stdio: "inherit", timeout: JOBSPY_SPAWN_TIMEOUT_MS }
    );

    if (spawnRes.error) {
      if ((spawnRes.error as NodeJS.ErrnoException).code === "ETIMEDOUT" || spawnRes.signal === "SIGTERM") {
        // spawnSync kills the child with SIGTERM when `timeout` elapses and
        // reports it as error.code === "ETIMEDOUT".
        errors.push(
          `JOBSPY_EXECUTION_FAILED: worker for keywords "${keyword}" did not finish within ${Math.round(JOBSPY_SPAWN_TIMEOUT_MS / 60000)} min (timeout)`
        );
      } else {
        errors.push(
          `JOBSPY_EXECUTION_FAILED: could not spawn ${python.path} for keywords "${keyword}": ${spawnRes.error.message}`
        );
      }
      continue;
    }

    if (spawnRes.status !== 0) {
      errors.push(
        `JOBSPY_EXECUTION_FAILED: worker exited with status ${spawnRes.status} for keywords "${keyword}"`
      );
      continue;
    }

    try {
      if (!fs.existsSync(tempOutputFile)) {
        errors.push(`PARSE_FAILED: worker produced no output file for keywords "${keyword}"`);
        continue;
      }
      outputs.push(readJobSpyOutputFile(tempOutputFile));
    } catch (err) {
      const message = err instanceof JobSpyError ? err.toOperatorString() : `PARSE_FAILED: ${String(err)}`;
      errors.push(message);
    } finally {
      try { fs.unlinkSync(tempOutputFile); } catch { /* ignore */ }
    }
  }

  const stats = await ingestJobSpyOutputs(outputs, {
    write,
    finalizer: options.finalizer,
  });
  return {
    ...stats,
    siteReports: [...siteReports, ...stats.siteReports],
    sitesRequested,
    errors: [...stats.errors, ...errors],
    durationMs: Date.now() - started,
  };
}
