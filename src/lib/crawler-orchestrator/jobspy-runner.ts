/**
 * JobSpy — Spawn Runner
 *
 * Thin programmatic wrapper around the EXISTING Python JobSpy worker
 * (scripts/jobspy_crawler.py) and the EXISTING .venv-jobspy virtualenv.
 * Locates the venv cross-platform (Windows/CI-Linux), spawns one search per
 * configured keyword, then hands the JSON outputs to the shared ingestion
 * pipeline (jobspy-ingest.ts) — the SAME code path the CLI uses.
 */

import { spawnSync } from "child_process";
import fs from "fs";
import path from "path";
import {
  ingestJobSpyOutputs,
  readJobSpyOutputFile,
  jobSpyTempOutputPath,
  type JobSpyIngestStats,
} from "./jobspy-ingest";

export interface JobSpyRunOptions {
  keywords: string[];
  location: string;
  /** JobSpy sites (indeed, linkedin, zip_recruiter, glassdoor, ...). */
  sites?: string[];
  /** Results wanted per keyword search (default 100, matching CLI default). */
  resultsWanted?: number;
  /** Persist to DB (false = dry-run). */
  write?: boolean;
}

export interface JobSpyRunResult extends JobSpyIngestStats {
  durationMs: number;
}

/** Locate the JobSpy python venv across platforms. */
function resolvePythonPath(): string | null {
  const cwd = process.cwd();
  const isWindows = process.platform === "win32";
  const candidates = isWindows
    ? [
        path.join(cwd, ".venv-jobspy", "Scripts", "python.exe"),
        path.join(cwd, ".venv-jobspy", "Scripts", "python3.exe"),
      ]
    : [
        process.env.JOBSPY_PYTHON || "",
        path.join(cwd, ".venv-jobspy", "bin", "python3"),
        path.join(cwd, ".venv-jobspy", "bin", "python"),
      ].filter(Boolean);
  for (const candidate of candidates) {
    try {
      if (candidate && fs.existsSync(candidate)) return candidate;
    } catch { /* ignore */ }
  }
  return null;
}

/**
 * Run JobSpy for the given keywords/location. One Python process per keyword
 * (sequential, 1.5s spacing preserved from the CLI runner). Persists through
 * the shared ingest path and reports aggregate stats.
 */
export async function runJobSpyBulk(options: JobSpyRunOptions): Promise<JobSpyRunResult> {
  const started = Date.now();
  const write = options.write !== false;
  const keywords = options.keywords.length > 0 ? options.keywords : ["software engineer"];
  const location = options.location || "India";
  const sites = options.sites && options.sites.length > 0 ? options.sites.join(",") : "indeed,linkedin,zip_recruiter,glassdoor";
  const resultsWanted = options.resultsWanted || 100;

  const pythonPath = resolvePythonPath();
  if (!pythonPath) {
    throw new Error(
      "JobSpy python venv not found (.venv-jobspy). CI: create it via `python3 -m venv .venv-jobspy && .venv-jobspy/bin/pip install -r scripts/jobspy_requirements.txt`."
    );
  }

  const pythonScript = path.join(process.cwd(), "scripts", "jobspy_crawler.py");
  if (!fs.existsSync(pythonScript)) {
    throw new Error(`JobSpy python script not found at ${pythonScript}`);
  }

  const tempOutputFile = jobSpyTempOutputPath();
  const outputs: Array<{ metadata?: any; jobs: any[] }> = [];
  const errors: string[] = [];

  for (let i = 0; i < keywords.length; i++) {
    if (i > 0) {
      await new Promise((resolve) => setTimeout(resolve, 1500));
    }
    const keyword = keywords[i];
    console.log(`[JobSpy Runner] (${i + 1}/${keywords.length}) keywords="${keyword}" location="${location}" sites="${sites}"`);

    const spawnRes = spawnSync(
      pythonPath,
      [
        pythonScript,
        "--keywords", keyword,
        "--location", location,
        "--results-wanted", String(resultsWanted),
        "--sites", sites,
        "--output", tempOutputFile,
      ],
      { stdio: "inherit" }
    );

    if (spawnRes.status !== 0) {
      const errMsg = `Python script exited with error status ${spawnRes.status} for keywords "${keyword}"`;
      console.error(`[JobSpy Runner Error] ${errMsg}`);
      errors.push(errMsg);
      continue;
    }

    try {
      if (fs.existsSync(tempOutputFile)) {
        outputs.push(readJobSpyOutputFile(tempOutputFile));
      } else {
        errors.push(`Output file not found for keywords "${keyword}"`);
      }
    } catch (parseErr: any) {
      const errMsg = `Failed parsing JSON output: ${parseErr.message}`;
      console.error(`[JobSpy Runner Error] ${errMsg}`);
      errors.push(errMsg);
    } finally {
      try { fs.unlinkSync(tempOutputFile); } catch { /* ignore */ }
    }
  }

  const stats = await ingestJobSpyOutputs(outputs, { write });
  return { ...stats, errors: [...stats.errors, ...errors], durationMs: Date.now() - started };
}
