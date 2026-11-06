/**
 * JobSpy — Python Environment Discovery
 *
 * Single source of truth for every JobSpy filesystem path and for locating the
 * Python interpreter. All three JobSpy entry points (CLI runner, programmatic
 * runner, unified orchestrator) resolve through this module, which is what
 * prevents the path drift that broke the pipeline when the Python worker moved
 * from `scripts/` to `scripts/crawler/`.
 *
 * Discovery order (identical on every platform):
 *   1. `JOBSPY_PYTHON` env override  — used by the GitHub Actions runner.
 *   2. The in-repo `.venv-jobspy` virtualenv, in platform-native layout.
 *   3. Nothing → ENVIRONMENT_NOT_READY with the exact setup command.
 *
 * No machine-specific absolute path is ever embedded; every path is derived
 * from the repository root.
 */

import fs from "fs";
import path from "path";
import { JobSpyError } from "./jobspy-errors";

/** Virtualenv directory, relative to the repository root. */
export const JOBSPY_VENV_DIR = ".venv-jobspy";

/** Python worker, relative to the repository root. */
export const JOBSPY_PYTHON_SCRIPT_REL = path.join("scripts", "crawler", "jobspy_crawler.py");

/** Pinned dependency manifest, relative to the repository root. */
export const JOBSPY_REQUIREMENTS_REL = path.join("scripts", "crawler", "jobspy_requirements.txt");

/** Default search-config file, relative to the repository root. */
export const JOBSPY_DEFAULT_CONFIG_REL = path.join("scripts", "crawler", "jobspy_config.json");

/** npm script that provisions the virtualenv deterministically. */
export const JOBSPY_SETUP_COMMAND = "npm run jobspy:setup";

/**
 * JobSpy pins `numpy==1.26.3`, which has no wheels for CPython 3.13+, and
 * requires pandas <3.0. The setup helper enforces this range so a developer on
 * Python 3.14 gets an actionable message instead of a source build failure.
 */
export const JOBSPY_MIN_PYTHON = "3.10";
export const JOBSPY_MAX_PYTHON = "3.13";

export interface PythonCandidate {
  /** Absolute (or repo-relative, as given) path being probed. */
  path: string;
  /** Where this candidate came from — surfaced so operators can debug. */
  source: "env-override" | "venv";
}

export interface PythonResolutionOptions {
  /** Repository root. Defaults to `process.cwd()`. */
  repoRoot?: string;
  /** Defaults to `process.platform`. */
  platform?: NodeJS.Platform;
  /** Environment to read. Defaults to `process.env`. */
  env?: NodeJS.ProcessEnv;
  /** Existence probe. Injectable so unit tests need no filesystem. */
  exists?: (candidate: string) => boolean;
}

function defaultExists(candidate: string): boolean {
  try {
    return fs.existsSync(candidate);
  } catch {
    return false;
  }
}

/**
 * Enumerate the Python interpreter candidates in priority order.
 *
 * Windows virtualenvs expose `Scripts/python.exe`; POSIX virtualenvs expose
 * `bin/python3` and `bin/python`. Both branches are always generated so the
 * function is testable for either platform from any host.
 */
export function jobSpyPythonCandidates(options: PythonResolutionOptions = {}): PythonCandidate[] {
  const repoRoot = options.repoRoot ?? process.cwd();
  const platform = options.platform ?? process.platform;
  const env = options.env ?? process.env;
  const venvRoot = path.join(repoRoot, JOBSPY_VENV_DIR);

  const candidates: PythonCandidate[] = [];

  const override = (env.JOBSPY_PYTHON ?? "").trim();
  if (override) {
    candidates.push({ path: override, source: "env-override" });
  }

  if (platform === "win32") {
    candidates.push({ path: path.join(venvRoot, "Scripts", "python.exe"), source: "venv" });
    candidates.push({ path: path.join(venvRoot, "Scripts", "python3.exe"), source: "venv" });
  } else {
    candidates.push({ path: path.join(venvRoot, "bin", "python3"), source: "venv" });
    candidates.push({ path: path.join(venvRoot, "bin", "python"), source: "venv" });
  }

  return candidates;
}

/** Absolute path of the Python worker, given a repository root. */
export function jobSpyScriptPath(repoRoot: string = process.cwd()): string {
  return path.join(repoRoot, JOBSPY_PYTHON_SCRIPT_REL);
}

/** Absolute path of the pinned requirements file, given a repository root. */
export function jobSpyRequirementsPath(repoRoot: string = process.cwd()): string {
  return path.join(repoRoot, JOBSPY_REQUIREMENTS_REL);
}

/**
 * Locate the JobSpy interpreter, or throw ENVIRONMENT_NOT_READY.
 *
 * The thrown error always names the platform it looked on, the candidates it
 * tried, and the one command that fixes it — a missing virtualenv is an
 * expected first-run state, not a mystery.
 */
export function resolveJobSpyPython(options: PythonResolutionOptions = {}): PythonCandidate {
  const repoRoot = options.repoRoot ?? process.cwd();
  const platform = options.platform ?? process.platform;
  const env = options.env ?? process.env;
  const exists = options.exists ?? defaultExists;

  const candidates = jobSpyPythonCandidates({ repoRoot, platform, env });
  for (const candidate of candidates) {
    if (exists(candidate.path)) return candidate;
  }

  const tried = candidates.map((c) => c.path).join("\n      - ");
  const layout = platform === "win32" ? "Scripts\\python.exe" : "bin/python3";

  if (!candidates.some((c) => c.source === "venv")) {
    throw new JobSpyError(
      "PYTHON_NOT_FOUND",
      `No Python interpreter candidate could be derived for platform "${platform}".`,
      { remedy: `Set JOBSPY_PYTHON to a Python ${JOBSPY_MIN_PYTHON}-${JOBSPY_MAX_PYTHON} interpreter, or run \`${JOBSPY_SETUP_COMMAND}\`.` }
    );
  }

  throw new JobSpyError(
    "ENVIRONMENT_NOT_READY",
    `JobSpy Python virtualenv is missing (${platform} layout: ${JOBSPY_VENV_DIR}/${layout}).\n` +
      `      Tried:\n      - ${tried}`,
    {
      remedy: `Run \`${JOBSPY_SETUP_COMMAND}\` to create ${JOBSPY_VENV_DIR} and install the pinned dependencies from ${JOBSPY_REQUIREMENTS_REL}.`,
    }
  );
}

/** Non-throwing variant. Returns null instead of raising. */
export function tryResolveJobSpyPython(
  options: PythonResolutionOptions = {}
): PythonCandidate | null {
  try {
    return resolveJobSpyPython(options);
  } catch {
    return null;
  }
}

/**
 * Verify the located interpreter can actually import JobSpy.
 *
 * Distinguishes ENVIRONMENT_NOT_READY (wrong interpreter, or a venv whose
 * dependencies were never installed) from a genuine crawl failure, and turns
 * the "cannot import name 'scrape_jobs'" traceback into one actionable line.
 */
export function assertJobSpyInstalled(
  pythonPath: string,
  run: (python: string, args: string[]) => { status: number | null; stdout: string; stderr: string }
): void {
  const result = run(pythonPath, ["-c", "import jobspy, sys; print(getattr(jobspy, '__version__', 'unknown'))"]);
  if (result.status !== 0) {
    throw new JobSpyError(
      "JOBSPY_NOT_INSTALLED",
      `The interpreter at ${pythonPath} cannot import the "jobspy" package.`,
      {
        remedy: `Run \`${JOBSPY_SETUP_COMMAND}\` (or \`${pythonPath} -m pip install -r ${JOBSPY_REQUIREMENTS_REL}\`).`,
        cause: result.stderr,
      }
    );
  }
}
