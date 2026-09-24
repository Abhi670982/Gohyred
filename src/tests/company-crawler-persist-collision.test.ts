/**
 * FINGERPRINT COLLISION REGRESSION SUITE — offline, no DB / Redis / network.
 *
 * Guards against the persistence failure
 *
 *   prisma.job.updateMany()  →  Unique constraint failed on fields: fingerprint
 *   (src/lib/company-crawler/board/persist.ts, jobs_active_fingerprint_key —
 *    partial unique index on (isActive = true AND fingerprint IS NOT NULL))
 *
 * It drives the REAL pure `planBatchPersist` planner and verifies the fixed
 * contract:
 *   - ACTIVE fingerprint ownership takes precedence over key/hash matching;
 *   - a fingerprint may be owned by at most ONE row that is/will be ACTIVE;
 *   - identity fields are only rewritten on the canonical owner, never stamped
 *     onto a second row;
 *   - legitimate single-row fingerprint reuse is preserved.
 *
 * Every scenario ends by computing the effective post-plan ACTIVE fingerprint
 * owners and asserting no fingerprint has more than one owner.
 */
import assert from "assert";
import {
  planBatchPersist,
  type BatchPlan,
  type ExistingJobRow,
} from "../lib/company-crawler/board/persist";
import type { BoardJobWrite } from "../lib/company-crawler/board/types";

// ── fixtures ───────────────────────────────────────────────────────────────
function row(overrides: Partial<ExistingJobRow> = {}): ExistingJobRow {
  return {
    id: "row-1",
    source: "careers",
    sourceId: "greenhouse-stripe-1",
    sourceJobKey: null,
    dedupeHash: null,
    fingerprint: null,
    canonicalUrlKey: null,
    title: "Software Engineer",
    company: "Stripe",
    location: "New York",
    applyUrl: "https://boards.greenhouse.io/stripe/jobs/1",
    sourceUrl: "https://boards.greenhouse.io/stripe/jobs/1",
    postedAtDate: null,
    description: "desc",
    matchScore: null,
    matchedSkill: null,
    department: null,
    skills: [],
    isActive: true,
    ...overrides,
  };
}

let seq = 0;
function write(overrides: Partial<BoardJobWrite> = {}): BoardJobWrite {
  const id = `${++seq}`;
  return {
    title: "Software Engineer",
    company: "Stripe",
    location: "New York",
    locationType: "onsite",
    city: "New York",
    country: "United States",
    isRemote: false,
    rawSourceJobId: id,
    sourceId: `greenhouse-stripe-${id}`,
    sourceJobId: `greenhouse-stripe-${id}`,
    sourceUrl: `https://boards.greenhouse.io/stripe/jobs/${id}`,
    applyUrl: `https://boards.greenhouse.io/stripe/jobs/${id}`,
    postedAtDate: null,
    dateConfidence: "unknown" as const,
    dedupeHash: `hash-${id}`,
    sourceJobKey: `sourcejobkey-${id}`,
    canonicalUrlKey: `canonical-${id}`,
    canonicalUrl: `https://boards.greenhouse.io/stripe/jobs/${id}`,
    fingerprint: `fp-${id}`,
    description: "desc",
    descriptionHtml: "<p>desc</p>",
    skills: [],
    jobType: "full_time",
    employmentType: "full_time",
    experienceLevel: "mid",
    department: "Engineering",
    category: null,
    featured: false,
    ...overrides,
  };
}

// ── effective post-plan ACTIVE fingerprint owners ──────────────────────────
interface Target {
  id: string;
  write: BoardJobWrite;
  revive: boolean;
  rewriteIdentity: boolean;
}

function planTargets(plan: BatchPlan): Target[] {
  return [
    ...plan.toUpdate.map((u) => ({ id: u.id, write: u.write, revive: false, rewriteIdentity: u.rewriteIdentity ?? true })),
    ...plan.toRevive.map((u) => ({ id: u.id, write: u.write, revive: true, rewriteIdentity: u.rewriteIdentity ?? true })),
  ];
}

/**
 * Computes the set of ACTIVE owner row ids per fingerprint that would result
 * AFTER persistBoardPlan executes, honoring the rewriteIdentity flag
 * (content-only updates keep their stored fingerprint).
 */
function planEffectiveOwners(existing: ExistingJobRow[], plan: BatchPlan): Map<string, Set<string>> {
  const owners = new Map<string, Set<string>>();
  const add = (fp: string | null, id: string) => {
    if (!fp) return;
    let set = owners.get(fp);
    if (!set) {
      set = new Set();
      owners.set(fp, set);
    }
    set.add(id);
  };

  const targets = planTargets(plan);
  const existingById = new Map(existing.map((r) => [r.id, r]));
  const targetIds = new Set(targets.map((t) => t.id));

  for (const r of existing) {
    if (r.isActive && r.fingerprint && !targetIds.has(r.id)) add(r.fingerprint, r.id);
  }
  for (const t of targets) {
    if (t.revive || t.rewriteIdentity) {
      add(t.write.fingerprint, t.id);
      continue;
    }
    const r = existingById.get(t.id);
    if (r?.isActive && r.fingerprint) add(r.fingerprint, t.id);
  }
  for (const w of plan.toCreate) add(w.fingerprint, "__CREATE__");

  return owners;
}

function violations(existing: ExistingJobRow[], plan: BatchPlan): string[] {
  const bad: string[] = [];
  for (const [fp, owners] of planEffectiveOwners(existing, plan)) {
    if (owners.size > 1) bad.push(`${fp}→[${[...owners].join(", ")}]`);
  }
  return bad;
}

function assertSingleOwner(existing: ExistingJobRow[], plan: BatchPlan, context: string) {
  const bad = violations(existing, plan);
  assert.ok(bad.length === 0, `[${context}] more than one ACTIVE owner of the same fingerprint: ${bad.join("; ")}`);
}

let checks = 0;
function ok(cond: boolean, msg: string) {
  assert.ok(cond, msg);
  checks++;
}

// ── SCENARIO 1: same-fp inactive rows — only ONE may be revived ────────────
function scenario1() {
  console.log("\n[collision-1] two INACTIVE rows with the same fingerprint → only ONE become(s) active owner");
  const ra = row({ id: "ra", sourceId: "8171098", sourceJobKey: "K-a", dedupeHash: "H-a", fingerprint: "F", isActive: false });
  const rb = row({ id: "rb", sourceId: "8011682", sourceJobKey: "K-b", dedupeHash: "H-b", fingerprint: "F", isActive: false });
  const wa = write({ sourceId: "greenhouse-stripe-8171098", rawSourceJobId: "8171098", sourceJobKey: "K-a", dedupeHash: "H-a", fingerprint: "F" });
  const wb = write({ sourceId: "greenhouse-stripe-8011682", rawSourceJobId: "8011682", sourceJobKey: "K-b", dedupeHash: "H-b", fingerprint: "F" });

  const plan = planBatchPersist([ra, rb], [wa, wb]);
  ok(plan.toRevive.length === 1, `exactly ONE revive (got ${plan.toRevive.length})`);
  ok(plan.toRevive[0]!.id === "ra", `revived row is the first claimant (got ${plan.toRevive[0]!.id})`);
  ok(plan.toCreate.length === 0, "no create for revived postings");
  ok(plan.duplicatesRemoved === 1, "second same-fingerprint posting reported as duplicate");
  ok(plan.toRevive[0]!.rewriteIdentity !== false, "canonical revive rewrites identity onto its single owner");
  assertSingleOwner([ra, rb], plan, "scenario 1");
}

// ── SCENARIO 2: key-matched legacy row NEVER revived onto an owned fp ───────
function scenario2() {
  console.log("\n[collision-2] INACTIVE key-matched legacy row is NOT revived when another ACTIVE row owns the fingerprint");
  const owner = row({ id: "ro", sourceId: "greenhouse-stripe-8206733", sourceJobKey: "K-owner", dedupeHash: "H-owner", fingerprint: "F", isActive: true });
  const legacy = row({ id: "rt", sourceId: "8171098", sourceJobKey: "K-t", dedupeHash: "H-t", fingerprint: "F-OLD", isActive: false });
  const w = write({ sourceId: "greenhouse-stripe-8171098", rawSourceJobId: "8171098", sourceJobKey: "K-t", dedupeHash: "H-t", fingerprint: "F" });

  const plan = planBatchPersist([owner, legacy], [w]);
  ok(plan.toRevive.length === 0, "legacy row is NOT revived onto the claimed fingerprint");
  ok(plan.toUpdate.length === 1, "write routes to the canonical fingerprint owner");
  ok(plan.toUpdate[0]!.id === "ro", `canonical owner is the ACTIVE fingerprint owner (got ${plan.toUpdate[0]!.id})`);
  ok(plan.toUpdate[0]!.rewriteIdentity === true, "same-board owner adopts the renumbered live identity (kept out of reconciliation closure)");
  ok(plan.toCreate.length === 0, "no duplicate row created");
  assertSingleOwner([owner, legacy], plan, "scenario 2");
}

// ── SCENARIO 3: legitimate single-row identical-fingerprint reuse ───────────
function scenario3() {
  console.log("\n[collision-3] legitimate identical-fingerprint reuse keeps ONE row");

  // Cross-board duplicate with identical content → owner stays UNCHANGED (no
  // identity churn; the owner is outside the other board's reconciliation).
  const owner = row({
    id: "ro",
    sourceId: "greenhouse-stripe-1",
    sourceJobKey: "K-o",
    dedupeHash: "H-o",
    fingerprint: "F",
    isActive: true,
    title: "Software Engineer",
    company: "Stripe",
    location: "New York",
    description: "desc",
    applyUrl: "https://boards.greenhouse.io/stripe/jobs/1",
    sourceUrl: "https://boards.greenhouse.io/stripe/jobs/1",
  });
  const wSame = write({
    sourceId: "greenhouse-okta-1",
    rawSourceJobId: "1",
    dedupeHash: "H-other",
    sourceJobKey: "K-other",
    fingerprint: "F",
    title: "Software Engineer",
    company: "Stripe",
    location: "New York",
    description: "desc",
    applyUrl: "https://boards.greenhouse.io/stripe/jobs/1",
    sourceUrl: "https://boards.greenhouse.io/stripe/jobs/1",
  });
  const plan = planBatchPersist([owner], [wSame]);
  ok(plan.unchanged === 1, "identical content + same fingerprint (other board) → unchanged");
  ok(plan.toCreate.length === 0, "no create for a posting already owned");
  assertSingleOwner([owner], plan, "scenario 3 unchanged");

  // Cross-board duplicate with CHANGED content → content-only update of the
  // owner; identity fields (fingerprint/sourceJobKey/canonicalUrlKey) intact.
  const wChanged = write({
    sourceId: "greenhouse-okta-1",
    rawSourceJobId: "1",
    dedupeHash: "H-other",
    sourceJobKey: "K-other",
    fingerprint: "F",
    description: "changed content",
  });
  const plan2 = planBatchPersist([owner], [wChanged]);
  ok(plan2.toUpdate.length === 1 && plan2.toUpdate[0]!.id === "ro", "changed content routes to the single owner");
  ok(plan2.toUpdate[0]!.rewriteIdentity === false, "cross-board update NEVER steals the owner's identity fields");
  assertSingleOwner([owner], plan2, "scenario 3 changed");

  // SAME board, SAME raw id, content changed → normal identity-true update
  // (fingerprint unchanged, sourceJobKey equal, canonicalUrlKey may refresh).
  const wOwn = write({
    sourceId: "greenhouse-stripe-1",
    rawSourceJobId: "1",
    dedupeHash: "H-o",
    sourceJobKey: "K-o",
    fingerprint: "F",
    description: "same-board refresh",
    applyUrl: "https://boards.greenhouse.io/stripe/jobs/1",
    sourceUrl: "https://boards.greenhouse.io/stripe/jobs/1",
  });
  const plan3 = planBatchPersist([owner], [wOwn]);
  ok(plan3.toUpdate.length === 1 && plan3.toUpdate[0]!.id === "ro", "same-board refresh updates the single owner");
  assertSingleOwner([owner], plan3, "scenario 3 same-board");
}

// ── SCENARIO 4: no plan may ever produce >1 ACTIVE owner per fingerprint ────
function scenario4() {
  console.log("\n[collision-4] invariant: planned updates never produce >1 ACTIVE owner per fingerprint");

  // 4a. new posting + inactive legacy posting converge on the same fingerprint F:
  //     both MUST funnel onto the SAME inactive row (single revived owner).
  const legacy = row({ id: "rt", sourceId: "8171098", sourceJobKey: "K-t", dedupeHash: "H-t", fingerprint: "F", isActive: false });
  const wCreate = write({ sourceId: "greenhouse-stripe-new1", rawSourceJobId: "new1", sourceJobKey: "K-n1", dedupeHash: "H-n1", fingerprint: "F" });
  const wLegacy = write({ sourceId: "greenhouse-stripe-8171098", rawSourceJobId: "8171098", sourceJobKey: "K-t", dedupeHash: "H-t", fingerprint: "F" });
  const plan4a = planBatchPersist([legacy], [wLegacy, wCreate]);
  ok(plan4a.toCreate.length === 0, "no duplicate row created for the converging fingerprint");
  ok(plan4a.toRevive.length > 0, "postings converge onto a revive");
  ok(plan4a.toRevive.every((r) => r.id === "rt"), "every converge target is the SAME inactive row");
  ok(plan4a.duplicatesRemoved === 0, "no false duplicate for a single-row convergence");
  assertSingleOwner([legacy], plan4a, "scenario 4a");
  console.log("       (note: two writes → one revived row is the intended dedup; fingerprint 'F' has one ACTIVE owner)");

  // 4b. existing ACTIVE row's content converges onto a fingerprint that a NEW
  //     posting will create: the update must NOT stamp the claimed fingerprint.
  const activeRow = row({ id: "rt", sourceId: "greenhouse-stripe-1", sourceJobKey: "K-1", dedupeHash: "H-1", fingerprint: "F-OLD", isActive: true, title: "Software Engineer" });
  const wNew = write({ sourceId: "greenhouse-stripe-new2", rawSourceJobId: "new2", sourceJobKey: "K-n2", dedupeHash: "H-n2", fingerprint: "F" });
  const wConverge = write({ sourceId: "greenhouse-stripe-1", rawSourceJobId: "1", sourceJobKey: "K-1", dedupeHash: "H-1", fingerprint: "F", title: "Software Engineer", description: "updated" });
  const plan4b = planBatchPersist([activeRow], [wNew, wConverge]);
  const update = plan4b.toUpdate.find((u) => u.id === "rt");
  ok(plan4b.toCreate.length === 1, "new posting created");
  ok(update !== undefined, "existing row updated for content");
  ok(update!.rewriteIdentity === false, "claimed fingerprint is NOT stamped onto the existing row (identity untouched)");
  assertSingleOwner([activeRow], plan4b, "scenario 4b");

  // 4c. two brand-new postings with the same fingerprint → only ONE create queued.
  const a = write({ fingerprint: "F2", rawSourceJobId: "x1", sourceId: "greenhouse-stripe-x1", dedupeHash: "hx1", sourceJobKey: "kx1" });
  const b = write({ fingerprint: "F2", rawSourceJobId: "x2", sourceId: "greenhouse-stripe-x2", dedupeHash: "hx2", sourceJobKey: "kx2" });
  const plan4c = planBatchPersist([], [a, b]);
  ok(plan4c.toCreate.length === 1, "one create for a shared brand-new fingerprint");
  ok(plan4c.duplicatesRemoved === 1, "second brand-new posting is a duplicate");
  assertSingleOwner([], plan4c, "scenario 4c");

  // 4d. legit single-row fingerprint refresh (fingerprint unclaimed) still works.
  const solo = row({ id: "rs", sourceId: "greenhouse-stripe-s", sourceJobKey: "K-s", dedupeHash: "H-s", fingerprint: "F-OLD", isActive: true, title: "Software Engineer" });
  const wRefresh = write({ sourceId: "greenhouse-stripe-s", rawSourceJobId: "s", sourceJobKey: "K-s", dedupeHash: "H-s", fingerprint: "F-NEW", title: "Senior Software Engineer" });
  const plan4d = planBatchPersist([solo], [wRefresh]);
  ok(plan4d.toUpdate.length === 1 && plan4d.toUpdate[0]!.id === "rs", "unclaimed fingerprint refresh updates its own row");
  ok(plan4d.toUpdate[0]!.rewriteIdentity === true, "refresh rewrites identity when the value is unclaimed");
  assertSingleOwner([solo], plan4d, "scenario 4d");
}

// ── SCENARIO 5: normal content update, fingerprint unchanged — no collision ─
function scenario5() {
  console.log("\n[collision-5] normal content update with UNCHANGED fingerprint never collides");
  const owner = row({
    id: "ro",
    sourceId: "greenhouse-stripe-1",
    sourceJobKey: "K-1",
    dedupeHash: "H-1",
    fingerprint: "F",
    isActive: true,
    title: "Software Engineer",
    description: "old description",
  });
  const w = write({
    sourceId: "greenhouse-stripe-1",
    rawSourceJobId: "1",
    sourceJobKey: "K-1",
    dedupeHash: "H-1",
    fingerprint: "F",
    description: "brand new description",
  });
  const plan = planBatchPersist([owner], [w]);
  ok(plan.toUpdate.length === 1, "content update planned");
  ok(plan.toUpdate[0]!.id === "ro", "update targets the single owner");
  ok(plan.toUpdate[0]!.write.fingerprint === owner.fingerprint, "fingerprint is unchanged by the write");
  ok(plan.toCreate.length === 0, "no second row at all");
  assertSingleOwner([owner], plan, "scenario 5");
}

async function main() {
  scenario1();
  scenario2();
  scenario3();
  scenario4();
  scenario5();

  const poke = planBatchPersist([], []);
  ok(poke.toCreate.length === 0, "empty crawl stays a no-op");

  console.log("\n============================================================");
  console.log(`✅ FINGERPRINT COLLISION REGRESSION SUITE PASSED (${checks} assertions, offline).`);
  console.log("============================================================");
  return "ok";
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("❌ Fingerprint collision regression suite failed:", err);
    process.exit(1);
  });