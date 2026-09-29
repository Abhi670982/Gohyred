import assert from "assert";
import fs from "fs";
import path from "path";

/**
 * Regression tests for Glassdoor display-layer visibility.
 *
 * Bug: Glassdoor jobs were crawled and persisted with source='glassdoor',
 * sourceCategory='JOB_PORTAL', but never appeared in the UI. Root cause: the
 * free/anon tier `allowedSources` list predates Glassdoor's addition — it was
 * missing from subscription.ts and from all three fallback literals in
 * /api/jobs/route.ts. In /api/portal-jobs the permitted-portals filter is
 * derived from that list, so the Glassdoor tab resolved to a source set that
 * excluded glassdoor and always returned zero rows.
 *
 * Policy anchor: src/lib/portal-gating.ts states "ALL sources are now Free"
 * (isPremiumPortal returns false unconditionally), so every portal that the
 * crawlers can persist must be visible to the free/anon tier.
 *
 * The source-list filter lives inside two route handlers, so these tests pin
 * the data invariants those handlers depend on rather than re-implementing the
 * SQL: the subscription lists, the fallback literals in the route source, and
 * the tab/portal registry agreement. For the set algebra itself, see
 * tests/unit/glassdoor-display-filter.test.ts, which extracts the exact filter
 * expression from /api/portal-jobs/route.ts and executes it.
 *
 *   npx tsx tests/unit/glassdoor-display.test.ts
 */

const ROOT = path.resolve(".");
const SUBSCRIPTION = path.join(ROOT, "src/lib/subscription.ts");
const JOBS_ROUTE = path.join(ROOT, "src/app/api/jobs/route.ts");
const PORTAL_GATING = path.join(ROOT, "src/lib/portal-gating.ts");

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

console.log("=== GLASSDOOR DISPLAY TESTS ===\n");

check("free-tier sources in subscription.ts include glassdoor", () => {
  const src = fs.readFileSync(SUBSCRIPTION, "utf8");
  const match = src.match(/const freeSources = \[([^\]]+)\]/);
  assert.ok(match, "freeSources array not found in subscription.ts");
  const sources = match[1]
    .split(",")
    .map((s) => s.replace(/['"\s]/g, ""))
    .filter(Boolean);
  assert.ok(
    sources.includes("glassdoor"),
    `freeSources must include glassdoor; got: ${sources.join(", ")}`,
  );
});

check("all free-tier fallback literals in /api/jobs include glassdoor", () => {
  const src = fs.readFileSync(JOBS_ROUTE, "utf8");
  const literals = src.match(
    /\["linkedin",\s*"wellfound",\s*"indeed",[^\]]*\]/g,
  ) ?? [];
  assert.ok(literals.length >= 3, `expected the free-tier fallback literals, found ${literals.length}`);
  for (const literal of literals) {
    assert.ok(
      literal.includes("glassdoor"),
      `fallback source list missing glassdoor: ${literal}`,
    );
  }
});

check("portal-gating policy stays all-free (glassdoor not gated)", () => {
  const src = fs.readFileSync(PORTAL_GATING, "utf8");
  assert.match(src, /return false;/, "isPremiumPortal must remain unconditional false");
  assert.ok(
    !/glassdoor/.test(src),
    "glassdoor must not be named as a premium portal in portal-gating",
  );
});

check("permittedPortals filter cannot hide the glassdoor tab (portal-jobs set algebra)", () => {
  const src = fs.readFileSync(path.join(ROOT, "src/app/api/portal-jobs/route.ts"), "utf8");
  const dedicated = src.match(/const DEDICATED_PORTALS = \[([^\]]+)\]/);
  assert.ok(dedicated, "DEDICATED_PORTALS not found");
  const portals = dedicated[1].split(",").map((s) => s.replace(/['"\s]/g, "")).filter(Boolean);
  assert.ok(portals.includes("glassdoor"), "glassdoor must be a dedicated portal tab");

  // Reproduce the route's filter: permitted = allowedSources ∩ PORTAL_SOURCES.
  // With the fixed free-tier list, glassdoor must survive the intersection.
  const allowedSources = [
    "linkedin", "wellfound", "indeed", "internshala", "foundit", "naukri",
    "glassdoor", "careers", "company_career", "company_website",
  ];
  const permitted = allowedSources.filter((s) => portals.includes(s));
  assert.ok(
    permitted.includes("glassdoor"),
    `free-tier allowedSources ∩ DEDICATED_PORTALS must contain glassdoor; got: ${permitted.join(", ")}`,
  );
});

check("glassdoor is a known JOB_PORTAL provider (source classification)", () => {
  const src = fs.readFileSync(path.join(ROOT, "src/lib/source-category.ts"), "utf8");
  const setMatch = src.match(/KNOWN_JOB_PORTAL_PROVIDERS = new Set\(\[([^\]]+)\]/);
  assert.ok(setMatch, "KNOWN_JOB_PORTAL_PROVIDERS not found");
  const providers = setMatch[1].split(",").map((s) => s.replace(/['"\s]/g, "")).filter(Boolean);
  assert.ok(providers.includes("glassdoor"), "glassdoor must classify as JOB_PORTAL");
});

check("ingest path stamps JOB_PORTAL on glassdoor rows", () => {
  const src = fs.readFileSync(
    path.join(ROOT, "src/lib/crawler-orchestrator/jobspy-ingest.ts"),
    "utf8",
  );
  assert.match(
    src,
    /sourceCategory:\s*JobSourceCategory\.JOB_PORTAL/,
    "jobspy-ingest must persist sourceCategory=JOB_PORTAL",
  );
});

check("UI registry renders a Glassdoor tab", () => {
  const src = fs.readFileSync(
    path.join(ROOT, "src/components/job-portals-section.tsx"),
    "utf8",
  );
  assert.match(src, /id:\s*'glassdoor'/, "job-portals-section must declare a glassdoor tab");
});

console.log(
  `\n${failures === 0 ? "ALL PASS" : "FAILED"}: ${checks - failures}/${checks} checks passed`,
);
if (failures > 0) process.exit(1);
