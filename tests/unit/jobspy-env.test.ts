import assert from "assert";
import path from "path";
import {
  jobSpyPythonCandidates,
  resolveJobSpyPython,
  tryResolveJobSpyPython,
  jobSpyScriptPath,
  jobSpyRequirementsPath,
  JOBSPY_REQUIREMENTS_REL,
  JOBSPY_PYTHON_SCRIPT_REL,
} from "@/lib/crawler-orchestrator/jobspy-env";
import { JobSpyError } from "@/lib/crawler-orchestrator/jobspy-errors";

/**
 * Pure unit tests for JobSpy Python-environment discovery.
 *
 * No filesystem, no venv and no Python process is touched: the existence probe
 * is injected, so every platform layout and failure mode is deterministic.
 *
 *   npx tsx tests/unit/jobspy-env.test.ts
 */

const REPO = path.resolve("C:/repo");
let failures = 0;
let checks = 0;

function check(label: string, fn: () => void) {
  checks++;
  try {
    fn();
  } catch (err: any) {
    failures++;
    console.error(`  FAIL: ${label}\n        ${err?.message ?? err}`);
  }
}

console.log("=== JOBSPY ENVIRONMENT DISCOVERY TESTS ===\n");

const winVenvPython = path.join(REPO, ".venv-jobspy", "Scripts", "python.exe");
const posixVenvPython = path.join(REPO, ".venv-jobspy", "bin", "python3");

// ── TEST 1: missing venv raises ENVIRONMENT_NOT_READY (Windows) ─────────────
check("missing venv on Windows -> ENVIRONMENT_NOT_READY with setup command", () => {
  assert.throws(
    () => resolveJobSpyPython({ repoRoot: REPO, platform: "win32", env: {}, exists: () => false }),
    (err: unknown) => {
      assert.ok(err instanceof JobSpyError, "should be a JobSpyError");
      assert.strictEqual(err.code, "ENVIRONMENT_NOT_READY");
      assert.match(err.message, /Scripts\\python\.exe/);
      assert.ok(err.remedy?.includes("jobspy:setup"), "remedy must name the setup command");
      return true;
    }
  );
});

// ── TEST 2: missing venv raises ENVIRONMENT_NOT_READY (Unix) ────────────────
check("missing venv on Linux -> ENVIRONMENT_NOT_READY naming bin/python3", () => {
  assert.throws(
    () => resolveJobSpyPython({ repoRoot: REPO, platform: "linux", env: {}, exists: () => false }),
    (err: unknown) => {
      assert.ok(err instanceof JobSpyError);
      assert.strictEqual(err.code, "ENVIRONMENT_NOT_READY");
      assert.match(err.message, /bin\/python3/);
      return true;
    }
  );
});

// ── TEST 3: Windows path handling ──────────────────────────────────────────
check("Windows layout resolves Scripts\\python.exe", () => {
  const found = resolveJobSpyPython({
    repoRoot: REPO,
    platform: "win32",
    env: {},
    exists: (c) => c === winVenvPython,
  });
  assert.strictEqual(found.path, winVenvPython);
  assert.strictEqual(found.source, "venv");
});

// ── TEST 4: Unix path handling ─────────────────────────────────────────────
check("POSIX layout resolves bin/python3", () => {
  const found = resolveJobSpyPython({
    repoRoot: REPO,
    platform: "linux",
    env: {},
    exists: (c) => c === posixVenvPython,
  });
  assert.strictEqual(found.path, posixVenvPython);
});

// ── TEST 5: Windows also accepts python3.exe fallback ───────────────────────
check("Windows falls back to Scripts\\python3.exe", () => {
  const alt = path.join(REPO, ".venv-jobspy", "Scripts", "python3.exe");
  const found = resolveJobSpyPython({
    repoRoot: REPO,
    platform: "win32",
    env: {},
    exists: (c) => c === alt,
  });
  assert.strictEqual(found.path, alt);
});

// ── TEST 6: POSIX also accepts bin/python ───────────────────────────────────
check("POSIX falls back to bin/python", () => {
  const alt = path.join(REPO, ".venv-jobspy", "bin", "python");
  const found = resolveJobSpyPython({
    repoRoot: REPO,
    platform: "linux",
    env: {},
    exists: (c) => c === alt,
  });
  assert.strictEqual(found.path, alt);
});

// ── TEST 7: JOBSPY_PYTHON override wins on BOTH platforms ──────────────────
// Regression guard: the CLI previously ignored JOBSPY_PYTHON on Windows, so the
// CI override silently had no effect for local Windows runs.
check("JOBSPY_PYTHON override is honoured on win32", () => {
  const override = path.join(REPO, "custom", "python.exe");
  const found = resolveJobSpyPython({
    repoRoot: REPO,
    platform: "win32",
    env: { JOBSPY_PYTHON: override },
    exists: (c) => c === override || c === winVenvPython,
  });
  assert.strictEqual(found.path, override, "override must take precedence over the venv");
  assert.strictEqual(found.source, "env-override");
});

check("JOBSPY_PYTHON override is honoured on linux", () => {
  const override = "/opt/venv/bin/python";
  const found = resolveJobSpyPython({
    repoRoot: REPO,
    platform: "linux",
    env: { JOBSPY_PYTHON: override },
    exists: () => true,
  });
  assert.strictEqual(found.path, override);
});

// ── TEST 8: a non-existent override falls through to the venv ──────────────
check("missing override falls through to the venv interpreter", () => {
  const found = resolveJobSpyPython({
    repoRoot: REPO,
    platform: "linux",
    env: { JOBSPY_PYTHON: "/nope/python" },
    exists: (c) => c === posixVenvPython,
  });
  assert.strictEqual(found.path, posixVenvPython);
});

// ── TEST 9: paths containing spaces resolve correctly ──────────────────────
check("repository path with spaces resolves the venv interpreter", () => {
  const spaced = "C:/Users/HP/My Projects/jobfusion";
  const spacedPython = path.join(spaced, ".venv-jobspy", "Scripts", "python.exe");
  const found = resolveJobSpyPython({
    repoRoot: spaced,
    platform: "win32",
    env: {},
    exists: (c) => c === spacedPython,
  });
  assert.strictEqual(found.path, spacedPython);
  assert.ok(found.path.includes("My Projects"), "space must be preserved verbatim");
});

// ── TEST 10: tryResolve returns null instead of throwing ────────────────────
check("tryResolveJobSpyPython returns null when nothing is found", () => {
  assert.strictEqual(
    tryResolveJobSpyPython({ repoRoot: REPO, platform: "win32", env: {}, exists: () => false }),
    null
  );
});

// ── TEST 11: candidate order is override-first on every platform ───────────
check("candidate list always starts with the env override when set", () => {
  for (const platform of ["win32", "linux", "darwin"] as NodeJS.Platform[]) {
    const candidates = jobSpyPythonCandidates({
      repoRoot: REPO,
      platform,
      env: { JOBSPY_PYTHON: "/custom/python" },
    });
    assert.strictEqual(candidates[0].path, "/custom/python", `override first on ${platform}`);
    assert.strictEqual(candidates[0].source, "env-override");
  }
});

// ── TEST 12: no machine-specific absolute paths are hardcoded ──────────────
check("worker + requirements paths are repo-relative, never machine absolute", () => {
  assert.ok(!path.isAbsolute(JOBSPY_PYTHON_SCRIPT_REL), "script path must be relative");
  assert.ok(!path.isAbsolute(JOBSPY_REQUIREMENTS_REL), "requirements path must be relative");
  assert.strictEqual(
    JOBSPY_PYTHON_SCRIPT_REL.split(path.sep).join("/"),
    "scripts/crawler/jobspy_crawler.py"
  );
  assert.strictEqual(
    JOBSPY_REQUIREMENTS_REL.split(path.sep).join("/"),
    "scripts/crawler/jobspy_requirements.txt"
  );
  assert.ok(jobSpyScriptPath(REPO).startsWith(REPO));
  assert.ok(jobSpyRequirementsPath(REPO).startsWith(REPO));
});

// ── TEST 13: the pinned requirements manifest is where CI expects it ────────
check("pinned manifest lives under scripts/crawler (CI installs this path)", () => {
  assert.strictEqual(
    JOBSPY_REQUIREMENTS_REL.split(path.sep).join("/"),
    "scripts/crawler/jobspy_requirements.txt"
  );
});

console.log(`\n=== ${checks - failures}/${checks} checks passed ===`);
if (failures > 0) {
  console.error(`${failures} check(s) FAILED`);
  process.exit(1);
}
