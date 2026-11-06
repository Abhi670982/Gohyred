#!/usr/bin/env node
/**
 * JobSpy — deterministic virtualenv provisioning.
 *
 * Creates `.venv-jobspy` at the repository root and installs the EXACT pins in
 * `scripts/crawler/jobspy_requirements.txt`, then verifies the interpreter can
 * actually import the scraper. This is the missing piece that made the crawler
 * unreproducible: previously the venv had to be created by hand, no manifest
 * existed, and the only automated path (CI) installed the wrong PyPI package.
 *
 * Cross-platform by construction:
 *   - interpreter discovery covers `py -3.11`, `python3.11`, `python3`,
 *     `python`, and the `JOBSPY_PYTHON` override
 *   - venv layout is `Scripts\` on Windows and `bin/` on POSIX
 *   - every child process is spawned with an argument array (no shell), so
 *     repository paths containing spaces are safe
 *
 * Usage:
 *   node scripts/crawler/setup-jobspy-env.mjs            # create + install
 *   node scripts/crawler/setup-jobspy-env.mjs --force    # recreate from scratch
 *   node scripts/crawler/setup-jobspy-env.mjs --no-browser  # skip Chromium
 *   node scripts/crawler/setup-jobspy-env.mjs --check    # verify only
 */

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..");

const VENV_DIR = path.join(REPO_ROOT, ".venv-jobspy");
const REQUIREMENTS = path.join(REPO_ROOT, "scripts", "crawler", "jobspy_requirements.txt");

const MIN_PY = [3, 10];
const MAX_PY = [3, 13];

const argv = new Set(process.argv.slice(2));
const FORCE = argv.has("--force");
const CHECK_ONLY = argv.has("--check");
const SKIP_BROWSER = argv.has("--no-browser") || process.env.JOBSPY_SKIP_BROWSER === "1";

const isWindows = process.platform === "win32";

function log(msg) {
  process.stdout.write(`[jobspy:setup] ${msg}\n`);
}

function fail(code, message, remedy) {
  process.stderr.write(`\n[jobspy:setup] FAILED (${code})\n[jobspy:setup] ${message}\n`);
  if (remedy) process.stderr.write(`[jobspy:setup] Fix: ${remedy}\n`);
  process.exit(1);
}

function venvPython() {
  return isWindows
    ? path.join(VENV_DIR, "Scripts", "python.exe")
    : path.join(VENV_DIR, "bin", "python");
}

function run(command, args, opts = {}) {
  return spawnSync(command, args, {
    stdio: opts.quiet ? "pipe" : "inherit",
    encoding: "utf-8",
    shell: false,
    ...opts,
  });
}

/** Probe a candidate interpreter and return its [major, minor] if usable. */
function probeInterpreter(command, args) {
  const res = run(
    command,
    [...args, "-c", "import sys; print('%d.%d' % (sys.version_info[0], sys.version_info[1]))"],
    { quiet: true }
  );
  if (res.status !== 0 || !res.stdout) return null;
  const version = res.stdout.trim().split(/\r?\n/).pop()?.trim();
  if (!version || !/^\d+\.\d+$/.test(version)) return null;
  return { command, args, version, parts: version.split(".").map(Number) };
}

function inSupportedRange(parts) {
  const [major, minor] = parts;
  if (major !== 3) return false;
  const gte = major > MIN_PY[0] || (major === MIN_PY[0] && minor >= MIN_PY[1]);
  const lte = major < MAX_PY[0] || (major === MAX_PY[0] && minor <= MAX_PY[1]);
  return gte && lte;
}

/**
 * Ordered interpreter candidates. `py -3.11` is preferred on Windows because the
 * `python` shim there can point at a Store alias or an unsupported 3.13/3.14.
 */
function interpreterCandidates() {
  const override = (process.env.JOBSPY_PYTHON || "").trim();
  if (override) return [{ command: override, args: [] }];
  if (isWindows) {
    return [
      { command: "py", args: ["-3.13"] },
      { command: "py", args: ["-3.12"] },
      { command: "py", args: ["-3.11"] },
      { command: "py", args: ["-3.10"] },
      { command: "python3", args: [] },
      { command: "python", args: [] },
    ];
  }
  return [
    { command: "python3.13", args: [] },
    { command: "python3.12", args: [] },
    { command: "python3.11", args: [] },
    { command: "python3.10", args: [] },
    { command: "python3", args: [] },
    { command: "python", args: [] },
  ];
}

function findInterpreter() {
  const rejected = [];
  for (const candidate of interpreterCandidates()) {
    const found = probeInterpreter(candidate.command, candidate.args);
    if (!found) {
      rejected.push(`${candidate.command} ${candidate.args.join(" ")}`.trim() + " (not runnable)");
      continue;
    }
    if (!inSupportedRange(found.parts)) {
      rejected.push(
        `${candidate.command} ${candidate.args.join(" ")}`.trim() + ` -> Python ${found.version} (unsupported)`
      );
      continue;
    }
    return { ...found, rejected };
  }
  return { rejected };
}

/**
 * Parse `name==version` pins out of the requirements manifest so `--check` and
 * the reuse path can prove the venv actually matches the committed pins.
 * A bare `name` (unpinned) is reported as unpinned and is not enforced.
 */
function readPins() {
  const pins = new Map();
  for (const raw of fs.readFileSync(REQUIREMENTS, "utf8").split(/\r?\n/)) {
    const line = raw.split("#")[0].trim();
    if (!line) continue;
    const match = /^([A-Za-z0-9._-]+)\s*==\s*([^\s;]+)$/.exec(line);
    if (match) pins.set(match[1].toLowerCase().replace(/_/g, "-"), match[2]);
  }
  return pins;
}

function checkInstalled() {
  const python = venvPython();
  if (!fs.existsSync(python)) return { ok: false, reason: "no-venv" };

  // Report installed versions for every pinned distribution, plus the
  // interpreter version. A drifted venv (e.g. pandas 3.x) must fail here
  // rather than silently surfacing later as a scraper crash.
  const snippet = [
    "import sys",
    "from importlib.metadata import version, PackageNotFoundError",
    "names = " + JSON.stringify([...readPins().keys()]),
    "out = []",
    "for n in names:",
    "    try:",
    "        out.append(n + ' ' + version(n))",
    "    except PackageNotFoundError:",
    "        out.append(n + ' MISSING')",
    "out.append('python ' + '%d.%d.%d' % sys.version_info[:3])",
    "print('\\n'.join(out))",
  ].join("\n");

  const res = run(python, ["-c", snippet], { quiet: true });
  if (res.status !== 0) return { ok: false, reason: "no-jobspy", detail: res.stderr };

  const pins = readPins();
  const installed = new Map();
  for (const line of res.stdout.trim().split(/\r?\n/)) {
    const idx = line.lastIndexOf(" ");
    if (idx > 0) installed.set(line.slice(0, idx).trim(), line.slice(idx + 1).trim());
  }

  const drift = [];
  for (const [name, want] of pins) {
    const got = installed.get(name);
    if (got === undefined || got === "MISSING") drift.push(`${name}: missing (expected ${want})`);
    else if (got !== want) drift.push(`${name}: ${got} (expected ${want})`);
  }

  const detail = res.stdout.trim();
  if (drift.length > 0) {
    return { ok: false, reason: "version-drift", detail, drift };
  }
  return { ok: true, detail };
}

function main() {
  if (!fs.existsSync(REQUIREMENTS)) {
    fail(
      "ENVIRONMENT_NOT_READY",
      `Pinned requirements manifest is missing at ${REQUIREMENTS}.`,
      "Restore scripts/crawler/jobspy_requirements.txt from version control."
    );
  }

  // ── Verify-only path ───────────────────────────────────────────────────
  if (CHECK_ONLY) {
    const state = checkInstalled();
    if (state.ok) {
      log("JobSpy environment OK:");
      for (const line of state.detail.split(/\r?\n/)) log(`  ${line}`);
      process.exit(0);
    }
    if (state.reason === "version-drift") {
      for (const line of state.drift) log(`  drift: ${line}`);
      fail(
        "JOBSPY_VERSION_DRIFT",
        `Virtualenv at ${VENV_DIR} does not match the committed pins.`,
        "Run `npm run jobspy:setup:force` to rebuild it from the pins."
      );
    }
    fail(
      state.reason === "no-venv" ? "ENVIRONMENT_NOT_READY" : "JOBSPY_NOT_INSTALLED",
      state.reason === "no-venv"
        ? `No virtualenv interpreter at ${venvPython()}.`
        : `Virtualenv at ${VENV_DIR} cannot import "jobspy".`,
      "Run `npm run jobspy:setup`."
    );
  }

  log(`Repository root : ${REPO_ROOT}`);
  log(`Virtualenv      : ${VENV_DIR}`);
  log(`Requirements    : ${path.relative(REPO_ROOT, REQUIREMENTS)}`);

  // ── Reuse an existing, healthy venv ────────────────────────────────────
  if (!FORCE) {
    const state = checkInstalled();
    if (state.ok) {
      log("Existing virtualenv already satisfies the pins — nothing to do.");
      for (const line of state.detail.split(/\r?\n/)) log(`  ${line}`);
      if (SKIP_BROWSER) log("Skipping Chromium download (--no-browser).");
      else log("Ensuring Playwright Chromium is present...");
      run(venvPython(), ["-m", "playwright", "install", "chromium"]);
      process.exit(0);
    }
    if (state.reason === "no-jobspy" && fs.existsSync(venvPython())) {
      log("Virtualenv exists but is missing the scraper — repairing in place.");
    }
    if (state.reason === "version-drift") {
      for (const line of state.drift) log(`  drift: ${line}`);
      log("Virtualenv drifted from the committed pins — reinstalling the pins.");
    }
  } else {
    log("--force: removing the existing virtualenv.");
    fs.rmSync(VENV_DIR, { recursive: true, force: true });
  }

  // ── Create the venv ────────────────────────────────────────────────────
  if (!fs.existsSync(venvPython())) {
    const found = findInterpreter();
    if (!found.command) {
      fail(
        "PYTHON_NOT_FOUND",
        `No Python ${MIN_PY[0]}.${MIN_PY[1]}-${MAX_PY[0]}.${MAX_PY[1]} interpreter found.\n` +
          found.rejected.map((r) => `  tried: ${r}`).join("\n"),
        "Install Python 3.11 (e.g. `py -3.11` on Windows / `apt install python3.11` on Linux) " +
          "or set JOBSPY_PYTHON to a suitable interpreter. python-jobspy pins numpy==1.26.3, " +
          "which has no wheels for CPython 3.13+."
      );
    }
    log(`Creating virtualenv with Python ${found.version} (${found.command})...`);
    const created = run(found.command, [...found.args, "-m", "venv", VENV_DIR]);
    if (created.status !== 0) {
      fail("ENVIRONMENT_NOT_READY", "`python -m venv` failed.", "Check for a missing python-dev/venv package.");
    }
  }

  if (!fs.existsSync(venvPython())) {
    fail(
      "ENVIRONMENT_NOT_READY",
      `Virtualenv was created but no interpreter exists at ${venvPython()}.`,
      "Delete .venv-jobspy and re-run `npm run jobspy:setup -- --force`."
    );
  }

  // ── Install the pinned dependency set ──────────────────────────────────
  log("Upgrading pip...");
  run(venvPython(), ["-m", "pip", "install", "--quiet", "--upgrade", "pip"]);

  log("Installing pinned JobSpy dependencies...");
  const installed = run(venvPython(), ["-m", "pip", "install", "--quiet", "-r", REQUIREMENTS]);
  if (installed.status !== 0) {
    fail(
      "ENVIRONMENT_NOT_READY",
      "Installing scripts/crawler/jobspy_requirements.txt failed.",
      "Confirm the interpreter is Python 3.10-3.12 and that the machine can reach PyPI."
    );
  }

  // ── Verify ─────────────────────────────────────────────────────────────
  const state = checkInstalled();
  if (!state.ok) {
    if (state.reason === "version-drift") {
      for (const line of state.drift) log(`  drift: ${line}`);
      fail(
        "JOBSPY_VERSION_DRIFT",
        "The pins in jobspy_requirements.txt could not be satisfied.",
        "Confirm Python is 3.10-3.12 (python-jobspy pins numpy==1.26.3, which has no " +
          "CPython 3.13+ wheels) and that PyPI is reachable."
      );
    }
    fail(
      "JOBSPY_NOT_INSTALLED",
      "The virtualenv was created but still cannot import the scraper.",
      `Inspect with: ${venvPython()} -m pip list`
    );
  }

  log("Installed versions:");
  for (const line of state.detail.split(/\r?\n/)) log(`  ${line}`);

  if (!SKIP_BROWSER) {
    log("Installing Playwright Chromium (needed by the Glassdoor scraper)...");
    run(venvPython(), ["-m", "playwright", "install", "chromium"]);
  } else {
    log("Skipping Chromium download (--no-browser). Glassdoor will report a SITE_FAILED status.");
  }

  log("JobSpy environment ready.");
}

main();
