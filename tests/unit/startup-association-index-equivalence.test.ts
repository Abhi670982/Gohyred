/**
 * Equivalence + safety tests for the indexed startup↔job association join.
 *
 * Background: fetchCurrentlyHiringDelhiNcr() used to associate jobs with
 * startups with a nested scan:
 *
 *     for (const s of startups) {
 *       ncrJobs.filter((j) => doesJobBelongToStartup(j, s));
 *     }
 *
 * i.e. O(startups × jobs) rule evaluations. The rule is a pure equality join, so
 * it was replaced by buildStartupJobAssociationIndex() +
 * matchJobsToStartupViaIndex().
 *
 * These tests pin the replacement to the ORIGINAL rule
 * (doesJobBelongToStartup) so the optimisation can never change which jobs a
 * startup is credited with, nor their order.
 */
import assert from "assert";
import {
  doesJobBelongToStartup,
  buildStartupJobAssociationIndex,
  matchJobsToStartupViaIndex,
} from "@/lib/startup-radar/hiring";

console.log("------------------------------------------------------------");
console.log("Unit Tests: Startup↔job association index equivalence");
console.log("------------------------------------------------------------");

type Job = { id: string; company?: string | null; normalizedCompany?: string | null };
type Startup = { id: string; name: string };

// ─────────────────────────────────────────────────────────────────────
// Fixture built to exercise every branch of doesJobBelongToStartup():
// exact normalized match, exact raw-lowercase match, normalized-field
// match, near-misses that must NOT match, and blank/null company data.
const jobs: Job[] = [
  { id: "j01", company: "Zomato" },
  { id: "j02", company: "Zomato Private Limited" }, // normalized suffix match
  { id: "j03", company: "Zomato Ltd." }, // normalized suffix match
  { id: "j04", normalizedCompany: "zomato", company: "something else" }, // field match
  { id: "j05", company: "Zomato Media Services" }, // different company → no match
  { id: "j06", company: "Swiggy" },
  { id: "j07", company: "  ZOMATO  " }, // whitespace + case → raw match
  { id: "j08", company: null },
  { id: "j09", company: "   " }, // blank
  { id: "j10", company: "Zomato", normalizedCompany: "Zomato" }, // matches on BOTH keys
  { id: "j11", company: "SalaryBox Technologies Pvt Ltd" },
  { id: "j12", normalizedCompany: "" , company: "Ola" },
  { id: "j13", company: "Delhivery" },
  { id: "j14", company: "Zomato", source: undefined } as unknown as Job,
];

const startups: Startup[] = [
  { id: "s01", name: "Zomato" },
  { id: "s02", name: "zomato" }, // case-insensitive raw
  { id: "s03", name: "  Zomato  " }, // whitespace trimmed
  { id: "s04", name: "Swiggy" },
  { id: "s05", name: "SalaryBox" },
  { id: "s06", name: "Ola" },
  { id: "s07", name: "Delhivery" },
  { id: "s08", name: "Totally Unknown Co" },
  { id: "s09", name: "" }, // empty name → never matches
  { id: "s10", name: "Zomato Media Services" }, // matches j05 only
];

function naiveScan(startup: Startup): string[] {
  return jobs.filter((j) => doesJobBelongToStartup(j, startup)).map((j) => j.id);
}

const index = buildStartupJobAssociationIndex(jobs);

// ── 1. Indexed join must equal the original nested scan, per startup ────
let checked = 0;
for (const s of startups) {
  const viaIndex = matchJobsToStartupViaIndex(index, jobs, s).map((j) => j.id);
  const viaScan = naiveScan(s);
  assert.deepStrictEqual(
    viaIndex,
    viaScan,
    `indexed join differs from nested scan for startup "${s.name}"`
  );
  checked++;
}
console.log(`PASS indexed join === nested scan for ${checked} startups`);

// ── 2. Ordering and de-duplication are preserved ───────────────────────
// j01/j07/j10 all belong to "Zomato" and must appear once each, in input order.
const zomato = matchJobsToStartupViaIndex(index, jobs, { id: "s", name: "Zomato" }).map((j) => j.id);
assert.deepStrictEqual(
  zomato,
  ["j01", "j02", "j03", "j04", "j07", "j10", "j14"],
  "expected input-ordered, de-duplicated match set for Zomato"
);
assert.strictEqual(new Set(zomato).size, zomato.length, "no duplicate job ids");
console.log(`PASS order + dedup preserved (Zomato → ${zomato.join(",")})`);

// ── 3. No duplicates even when a job matches under several keys ───────
assert.ok(!zomato.includes("j10") || zomato.filter((id) => id === "j10").length === 1);
console.log("PASS multi-key matches de-duplicated");

// ── 4. Blank / null company data never associates ─────────────────────
const blankHits = matchJobsToStartupViaIndex(index, jobs, { id: "s", name: "Zomato" })
  .map((j) => j.id)
  .filter((id) => id === "j08" || id === "j09");
assert.deepStrictEqual(blankHits, [], "blank/null company jobs must not match");
console.log("PASS blank/null company jobs excluded");

// ── 5. Empty startup name never matches ───────────────────────────────
assert.deepStrictEqual(
  matchJobsToStartupViaIndex(index, jobs, { id: "s", name: "" }).map((j) => j.id),
  naiveScan({ id: "s", name: "" }),
  "empty startup name behaviour unchanged"
);
console.log("PASS empty startup name unchanged");

// ── 6. Empty job list is a no-op ──────────────────────────────────────
const emptyIndex = buildStartupJobAssociationIndex([]);
assert.deepStrictEqual(
  matchJobsToStartupViaIndex(emptyIndex, [], { id: "s", name: "Zomato" }),
  []
);
console.log("PASS empty job list handled");

// ── 7. Determinism: repeated lookups are stable ───────────────────────
const first = matchJobsToStartupViaIndex(index, jobs, { id: "s", name: "Zomato" }).map((j) => j.id);
const second = matchJobsToStartupViaIndex(index, jobs, { id: "s", name: "Zomato" }).map((j) => j.id);
assert.deepStrictEqual(first, second, "lookup must be deterministic across calls");
console.log("PASS deterministic across repeated lookups");

console.log("\nAll association-index equivalence tests passed.");