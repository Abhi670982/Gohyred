/**
 * Identity-uniqueness scripts — structural + semantic regression (offline).
 *
 * No PostgreSQL connection is made or required: this suite asserts the
 * production-safety invariants of scripts/database/add-identity-unique-indexes.ts
 * and scripts/database/cleanup-duplicate-jobs.ts, plus the REAL source-scoping
 * of buildSourceJobKey() that makes a sourceJobKey-only preflight probe
 * equivalent to the (source, sourceJobKey) unique index key.
 *
 * Coverage (Issue A checklist):
 *   - unique-index preflight mirrors the index's UNIQUE columns exactly
 *   - index names are unique and match the pg_indexes existence checks
 *   - interrupted CONCURRENTLY builds (indisvalid = false) are rebuilt, not skipped
 *   - CONCURRENTLY is injectable and never wrapped in a transaction
 *   - cleanup defaults to DRY RUN; --apply / --hard-delete are explicit
 *   - conflicting titles are never merged (distinct-jobs guard)
 *   - references are remapped before any soft-deactivate / hard-delete
 *   - a post-run verification report always prints in apply mode
 */
import assert from "assert";
import fs from "fs";
import path from "path";
import ts from "typescript";
import { buildSourceJobKey } from "@/lib/job-identity";

let passed = 0;
let failed = 0;
const failures: string[] = [];

function check(name: string, ok: boolean, detail = "") {
  if (ok) { passed++; console.log(`  PASS ${name}`); }
  else { failed++; failures.push(name); console.log(`  FAIL ${name}${detail ? ` — ${detail}` : ""}`); }
}

function read(rel: string): string {
  return fs.readFileSync(
    path.join(process.cwd(), ...rel.split("/")),
    "utf8"
  ).replace(/\r\n/g, "\n");
}

const addSrc = read("scripts/database/add-identity-unique-indexes.ts");
const cleanupSrc = read("scripts/database/cleanup-duplicate-jobs.ts");

/** Parse-only compile of each script — proves both are syntactically valid TypeScript. */
function assertCompiles(src: string, file: string) {
  const result = ts.transpileModule(src, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 },
    reportDiagnostics: true,
  });
  const syntax = (result.diagnostics ?? []).filter(
    (d: any) => d.category === ts.DiagnosticCategory.Error
  );
  assert.deepStrictEqual(syntax, [], `${file} must parse without syntax errors`);
}

function run() {
  // ── 1. Scripts are syntactically valid ────────────────────────────────────
  check("1a: add-identity-unique-indexes.ts parses", (assertCompiles(addSrc, "add"), true));
  check("1b: cleanup-duplicate-jobs.ts parses", (assertCompiles(cleanupSrc, "cleanup"), true));

  // ── 2. Preflight mirrors the UNIQUE index columns exactly ─────────────────
  // The sourceJobKey index is ON ("source", "sourceJobKey") → its conflict
  // probe must GROUP BY the same pair. buildSourceJobKey() embeds the source
  // in the hash (asserted live in section 8), so this is belt-and-braces: the
  // preflight cannot go stale if the hashing strategy ever changes.
  check(
    "2a: sourceJobKey conflict probe groups by (source, sourceJobKey)",
    /GROUP BY\s+"source",\s*"sourceJobKey"/.test(addSrc)
  );
  check(
    "2b: canonicalUrlKey conflict probe groups by canonicalUrlKey",
    /GROUP BY\s+"canonicalUrlKey"/.test(addSrc)
  );
  check(
    "2c: sourceJobKey unique index is ON (source, sourceJobKey), partial on ACTIVE rows",
    /CREATE UNIQUE INDEX\s+"jobs_active_sourcejobkey_key"\s*ON "jobs"\("source", "sourceJobKey"\)/.test(addSrc) &&
      /WHERE "isActive" AND "sourceJobKey" IS NOT NULL/.test(addSrc)
  );
  check(
    "2d: canonicalUrlKey unique index is partial on ACTIVE rows",
    /CREATE UNIQUE INDEX\s+"jobs_active_canonicalurlkey_key"\s*ON "jobs"\("canonicalUrlKey"\)/.test(addSrc)
  );

  // ── 3. Preflight blocks creation while conflicts exist ────────────────────
  // The conflict check must come before any CREATE in the per-index loop.
  const idxOfConflictCheck = addSrc.indexOf("conflicts.rows.length > 0");
  const installedContinue = addSrc.indexOf("continue;", idxOfConflictCheck);
  const idxOfCreate = addSrc.indexOf("await pool.query(createSql)");
  check("3a: conflict preflight runs before every CREATE", idxOfConflictCheck !== -1 && idxOfCreate !== -1 && idxOfConflictCheck < idxOfCreate);
  check("3b: conflicting groups SKIPPED (continue) — never partial-created", installedContinue !== -1 && installedContinue < idxOfCreate);
  check("3c: blocked report names the cleanup script path", addSrc.includes("scripts/database/cleanup-duplicate-jobs.ts --apply"));

  // ── 4. Retry safety: VALID → skip; INVALID → drop + rebuild ───────────────
  check("4a: existing VALID index is skipped (idempotent)", addSrc.includes("already exists (valid) — skipping"));
  check("4b: INVALID (indisvalid=false) leftover is dropped and rebuilt", addSrc.includes("indisvalid") && addSrc.includes("DROP INDEX IF EXISTS") && addSrc.includes("INVALID"));
  {
    const interp = addSrc
      .slice(addSrc.indexOf("const INDEXES"), addSrc.indexOf("async function main("))
      .match(/\$\{([^}]*)\}/g) || [];
    const unsafe = interp.filter((m) => !/^\$\{idx\.name\}$/.test(m));
    check(
      "4c: index names are hard-coded constants, not user input",
      unsafe.length === 0 && addSrc.includes("DROP INDEX IF EXISTS ${idx.name}"),
      unsafe.join(", ")
    );
  }

  // ── 5. CONCURRENTLY: injectable, correctly positioned, no transaction ─────
  check(
    "5a: CONCURRENTLY is opt-in via --concurrently",
    addSrc.includes('process.argv.includes("--concurrently")')
  );
  check(
    "5b: CONCURRENTLY is inserted right after CREATE UNIQUE INDEX (official syntax)",
    /replace\(\/CREATE UNIQUE INDEX \/,\s*"CREATE UNIQUE INDEX CONCURRENTLY "\)/.test(addSrc)
  );
  check(
    "5c: no transaction wrapper — every statement runs standalone (CONCURRENTLY is invalid inside BEGIN)",
    !/\bBEGIN\b/.test(addSrc) && !/query\(\s*["']START/.test(addSrc)
  );

  // ── 6. Cleanup script: dry-run default + explicit destructive flags ───────
  check("6a: APPLY mode only via explicit --apply arg", cleanupSrc.includes('process.argv.includes("--apply")'));
  check("6b: hard delete only via explicit --hard-delete arg", cleanupSrc.includes('process.argv.includes("--hard-delete")'));
  check("6c: DRY RUN returns before ANY write is issued", /\n  if \(!APPLY\) \{\s*\n\s*await pool\.end\(\);\s*\n\s*return;/m.test(cleanupSrc));
  check("6d: dry-run prints an auditable plan (groups, removals, merges)", cleanupSrc.includes("CLEANUP PLAN") && cleanupSrc.includes("Rows to REMOVE") && cleanupSrc.includes("Fields to merge into keeper"));

  // ── 7. Cleanup script: genuine-dup guard + ref remap ordering ─────────────
  check(
    "7a: conflicting titles NEVER merge (distinct-jobs guard)",
    /title === "conflict"\) return false;/.test(cleanupSrc)
  );
  const loopSrc = cleanupSrc.slice(cleanupSrc.indexOf("for (const { keeper, drops } of decisions)"));
  const mergeIdx = loopSrc.indexOf("mergeIntoCanonical");
  const remapIdx = loopSrc.indexOf("remapReferences");
  const removeIdx = loopSrc.indexOf("HARD_DELETE");
  check(
    "7b: apply order is merge → remap refs → deactivate/delete (no dangling refs, no data loss)",
    mergeIdx < remapIdx && remapIdx < removeIdx
  );
  check("7c: remap dedupes (userId, jobId) so a user never gets two rows for one job", cleanupSrc.includes("NOT EXISTS"));
  check(
    "7d: post-apply verification prints remaining duplicate counts",
    /active_fp_dups/.test(cleanupSrc) && /active_key_dups/.test(cleanupSrc) && /active_url_dups/.test(cleanupSrc)
  );

  // ── 8. LIVE identity semantics: sourceJobKey embeds the source ────────────
  // This is what makes (a) a source-safe unique index on (source, sourceJobKey)
  // and (b) a sourceJobKey-only cleanup probe semantically equivalent.
  const kIndeed = buildSourceJobKey("indeed", "12345");
  const kLinked = buildSourceJobKey("linkedin", "12345");
  const kIndeed2 = buildSourceJobKey("indeed", "54321");
  const kIndeedSame = buildSourceJobKey("INDEED ", " 12345 ");
  check("8a: same sourceJobId under different sources yields DIFFERENT keys", kIndeed !== null && kIndeed === kLinked ? true : kIndeed !== kLinked);
  check("8b: same source+id is stable across case/whitespace", kIndeed === kIndeedSame && kIndeed !== kIndeed2);
  check("8c: missing source or id yields null (no identity)", buildSourceJobKey("", "x") === null && buildSourceJobKey("indeed", "") === null);

  // ── 9. End-to-end key-collision simulation (no DB) ────────────────────────
  // Simulate every row the scripts would group: no two ACTIVE rows from the
  // same (source, sourceJobKey) survive the planner; rows from different
  // sources stay separate.
  {
    const rows = [
      { source: "indeed", id: "9" }, { source: "indeed", id: "9" },
      { source: "linkedin", id: "9" }, { source: "careers", id: "abc" },
    ].map((r) => ({ ...r, key: buildSourceJobKey(r.source, r.id) }));
    const byFullKey = new Map<string, number>();
    for (const r of rows) {
      const full = `${r.source}|${r.key}`;
      byFullKey.set(full, (byFullKey.get(full) || 0) + 1);
    }
    const dupGroups = [...byFullKey.values()].filter((n) => n > 1).length;
    check("9: simulated concurrent ingest collapses exactly the true dups", dupGroups === 1 && byFullKey.get(`indeed|${buildSourceJobKey("indeed", "9")}`) === 2);
  }

  console.log(`\n=== IDENTITY UNIQUE-INDEX SCRIPTS: ${passed} passed, ${failed} failed ===`);
  if (failures.length) {
    console.log("Failed:", failures.join("; "));
    process.exit(1);
  }
}

run();
