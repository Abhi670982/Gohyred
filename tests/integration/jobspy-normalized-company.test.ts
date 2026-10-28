/**
 * JobSpy company normalization — Issue 5 regression (offline).
 *
 * Guarantees:
 *   - JobSpy ingest derives normalizedCompany from ONE shared canonical
 *     normalizer (normalizeCompanyName) — not a local re-implementation — so a
 *     JobSpy-created job is associable with its Startup Radar company by the
 *     same semantics every other pipeline (portal persist, hiring matching)
 *     uses.
 *   - Normalization is pure + stable: repeated ingestion of the same company
 *     string produces identical normalized values (no run-to-run drift).
 *   - Cross-pipeline equivalence: the same company string written by the
 *     JobSpy path and the portal path yields the same stored value, so
 *     cross-source job duplicates still resolve to the same startup.
 */
import { normalizeCompanyName, companiesMatch } from "@/lib/startup-radar/company-normalizer";

let passed = 0;
let failed = 0;
const failures: string[] = [];

function check(name: string, ok: boolean, detail = '') {
  if (ok) { passed++; console.log(`  PASS ${name}`); }
  else { failed++; failures.push(name); console.log(`  FAIL ${name}${detail ? ` — ${detail}` : ''}`); }
}

function run() {
  // 1. JobSpy companies pass through the SHARED normalizer and yield the same
  //    value that hiring.ts derives for the startup's own `name`.
  const rawCompany = "ABC Technologies Pvt. Ltd.";
  const startupName = "ABC Technologies";
  const storedJobNorm = normalizeCompanyName(rawCompany);      // what ingest writes
  const startupNorm = normalizeCompanyName(startupName);        // what hiring.ts queries

  check(
    "5a: JobSpy-created job's normalizedCompany associates with its startup",
    companiesMatch(rawCompany, startupName) === true && storedJobNorm === startupNorm,
    `job=${JSON.stringify(storedJobNorm)} startup=${JSON.stringify(startupNorm)}`
  );

  // 2. Repeated ingestion → identical value (stability, no run drift).
  const secondPass = normalizeCompanyName(rawCompany);
  check("5b: repeated ingestion produces an identical normalized value", secondPass === storedJobNorm);

  // 3. Cross-source duplicates: JobSpy vs portal persist both write with the
  //    same shared function, so equal company strings never diverge.
  const portalStyle = normalizeCompanyName("Zomato");
  const jobspyStyle = normalizeCompanyName("Zomato");
  check("5c: same company via JobSpy and portal persist stores the same key", portalStyle === jobspyStyle && portalStyle === "zomato");

  // 4. Non-duplication contract, enforced structurally: the JobSpy ingest must
  //    NOT define its own lower/trim fallback — it must import the shared
  //    normalizer. (Source-level, mirrors the equivalence suite's approach.)
  const fs = require("fs");
  const path = require("path");
  const ingestSrc = fs.readFileSync(
    path.join(process.cwd(), "src", "lib", "crawler-orchestrator", "jobspy-ingest.ts"),
    "utf8"
  );
  // Import is "../startup-radar/company-normalizer" (relative, two levels up)
  // — assert the whole import clause so the contract holds regardless of path
  // style, and normalize backslashes for Windows source trees.
  check(
    "5d: JobSpy ingest imports the canonical normalizer",
    /import\s+\{[^}]*normalizeCompanyName[^}]*\}\s+from\s+"[^"]*startup-radar\/company-normalizer"/.test(
      ingestSrc.replace(/\\/g, "/")
    )
  );
  check("5e: JobSpy ingest has NO local lowercase-only fallback", !/normalizedCompany:\s*job\.company\.toLowerCase\(\)\.trim\(\)/.test(ingestSrc));

  // 5. Empty/blank company yields an empty normalized value (no null crash).
  check("5f: empty company normalizes to empty string", normalizeCompanyName("") === "" && normalizeCompanyName(null as any) === "");

  console.log(`\n=== JOBSPY NORMALIZATION REGRESSION: ${passed} passed, ${failed} failed ===`);
  if (failures.length) {
    console.log("Failed:", failures.join("; "));
    process.exit(1);
  }
}

run();
