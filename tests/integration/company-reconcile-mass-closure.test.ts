/**
 * Per-company careers reconciliation — MASS-CLOSURE GUARD REGRESSION (Issue 6).
 *
 * Offline: drives the pure `planCompanyClosures` planner and asserts that a
 * trusted-but-suspicious board (few jobs verifiably re-listed relative to the
 * active candidates) can NOT mass-deactivate that board's active jobs. The
 * planner only produces ids — persistence is a separate bulk updateMany done
 * by the caller, so related rows (userJobs/savedJobs) are never touched.
 *
 * Scenarios (mirrors the issue-6 checklist):
 *   - successful crawl, legitimate turnover          → closes, stays trusted
 *   - large trusted board, ~100% unseen (fetch glitch) → SKIPPED_MASS_CLOSURE
 *   - small board (< min-candidate threshold), empty  → closes (guard off)
 *   - failed / partial boards are excluded by selectCompanyReconcileTargets
 *     upstream — asserted here as the trust precondition
 *   - unrelated boards unaffected when one board trips the guard
 *   - all jobs re-listed → ALL_JOBS_RELISTED, nothing closed
 */
import assert from "assert";
import {
  planCompanyClosures,
  selectCompanyReconcileTargets,
  RECONCILE_MASS_CLOSE_RATIO,
  RECONCILE_MIN_CANDIDATES_FOR_GUARD,
  type CompanyReconcileCandidate,
  type CompanyReconcileTarget,
} from '@/lib/job-reconciliation';

let passed = 0;
let failed = 0;
const failures: string[] = [];

function check(name: string, ok: boolean, detail = '') {
  if (ok) {
    passed++;
    console.log(`  PASS ${name}`);
  } else {
    failed++;
    failures.push(name);
    console.log(`  FAIL ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

function candidatesFor(company: string, n: number, unseenCount: number): CompanyReconcileCandidate[] {
  const rows: CompanyReconcileCandidate[] = [];
  for (let i = 0; i < n; i++) {
    rows.push({
      id: `${company}-${String(i).padStart(4, '0')}`,
      company,
      sourceJobKey: `key-${company}-${i}`,
    });
  }
  // The LAST unseenCount rows were NOT seen by this run.
  for (let i = n - unseenCount; i < n; i++) {
    if (i >= 0) rows[i].sourceJobKey = `unseen-${company}-${i}`;
  }
  return rows;
}

function targetsFor(companies: { company: string; seenKeys: string[] }[]): CompanyReconcileTarget[] {
  return companies.map((c) => ({ company: c.company, seenKeys: new Set(c.seenKeys) }));
}

function run() {
  console.log(`Guard constants: ratio=${RECONCILE_MASS_CLOSE_RATIO}, minCandidates=${RECONCILE_MIN_CANDIDATES_FOR_GUARD}`);
  assert.ok(RECONCILE_MASS_CLOSE_RATIO > 0 && RECONCILE_MASS_CLOSE_RATIO < 1);
  assert.ok(RECONCILE_MIN_CANDIDATES_FOR_GUARD >= 2);

  // ── 1. Legitimate turnover on a large trusted board: 15 unseen of 100 (15%)
  {
    const cand = candidatesFor('alpha', 100, 15);
    const targets = targetsFor([{ company: 'alpha', seenKeys: cand.slice(0, 85).map((r) => r.sourceJobKey!) }]);
    const { toClose, perCompany } = planCompanyClosures(cand, targets);
    check('1: legitimate turnover closes exactly the unseen jobs', toClose.length === 15);
    check('1: board stays trusted', perCompany['alpha'].reconciled === true);
    check('1: reason CLOSED_UNLISTED_JOBS', perCompany['alpha'].reason === 'CLOSED_UNLISTED_JOBS');
    check('1: ids map to the unseen rows', toClose.every((t) => t.company === 'alpha'));

    // Seen rows never closed.
    const closedIds = new Set(toClose.map((t) => t.id));
    check('1: seen (re-listed) rows are never closed', cand.slice(0, 85).every((r) => !closedIds.has(r.id)));
  }

  // ── 2. Fetch glitch: 90 unseen of 90 active (board reported, nothing seen)
  {
    const cand = candidatesFor('beta', 90, 90);
    const { toClose, perCompany } = planCompanyClosures(cand, targetsFor([{ company: 'beta', seenKeys: [] }]));
    check('2: ~100% unseen on a large board is SKIPPED, not closed', toClose.length === 0);
    check('2: board marked not-reconciled this run', perCompany['beta'].reconciled === false);
    check('2: reason SKIPPED_MASS_CLOSURE', perCompany['beta'].reason === 'SKIPPED_MASS_CLOSURE');
  }

  // ── 3. Small board below the min-candidate threshold: empty fetch still closes
  const threshold = RECONCILE_MIN_CANDIDATES_FOR_GUARD;
  {
    const cand = candidatesFor('gamma', threshold - 1, threshold - 1);
    const { toClose, perCompany } = planCompanyClosures(cand, targetsFor([{ company: 'gamma', seenKeys: [] }]));
    check(
      `3: small board (${threshold - 1} < ${threshold}) closes without the guard`,
      toClose.length === threshold - 1 && perCompany['gamma'].reconciled === true
    );
  }

  // ── 4. Failed / partial board is excluded upstream — trust precondition
  {
    const outcomes: Record<string, { outcome: any; error?: string | null }> = {
      'delta-failed': { outcome: 'failed', error: 'timeout' },
      'delta-partial': { outcome: 'partial' },
      'delta-ok': { outcome: 'success' },
    };
    const seenByCompany = new Map<string, Set<string>>([['delta-ok', new Set(['k1'])]]);
    const { targets, skipped } = selectCompanyReconcileTargets(outcomes, seenByCompany);
    check('4: failed board excluded', targets.length === 1 && targets[0].company === 'delta-ok');
    check('4: partial board excluded (cannot prove absence)', skipped['delta-partial'] === 'COMPANY_CRAWL_PARTIAL');
    check('4: failed board excluded with failure reason', skipped['delta-failed'] === 'COMPANY_FETCH_FAILED');
  }

  // ── 5. One board tripping the guard never affects an unrelated healthy board
  {
    const betaCand = candidatesFor('beta', 90, 90);
    const alphaCand = candidatesFor('alpha', 60, 5);
    const cand = [...betaCand, ...alphaCand];
    const targets = targetsFor([
      { company: 'beta', seenKeys: [] },
      { company: 'alpha', seenKeys: alphaCand.slice(0, 55).map((r) => r.sourceJobKey!) },
    ]);
    const { toClose, perCompany } = planCompanyClosures(cand, targets);
    check('5: guard-tripping board closed nothing', toClose.filter((t) => t.company === 'beta').length === 0);
    check('5: healthy board closes exactly its unseen jobs', toClose.filter((t) => t.company === 'alpha').length === 5);
    check('5: healthy board stays reconciled', perCompany['alpha'].reconciled === true && perCompany['alpha'].reason === 'CLOSED_UNLISTED_JOBS');
    check('5: guarded board not reconciled', perCompany['beta'].reconciled === false);
  }

  // ── 6. Everything re-listed → reason ALL_JOBS_RELISTED, nothing closed
  {
    const cand = candidatesFor('zeta', 50, 0);
    const { toClose, perCompany } = planCompanyClosures(
      cand,
      targetsFor([{ company: 'zeta', seenKeys: cand.map((r) => r.sourceJobKey!) }])
    );
    check('6: nothing closed when all jobs re-listed', toClose.length === 0);
    check('6: reason ALL_JOBS_RELISTED', perCompany['zeta'].reason === 'ALL_JOBS_RELISTED');
  }

  // ── 7. Rows of untrusted companies are never part of the plan
  {
    const cand = candidatesFor('omega', 30, 30); // 'omega' has NO target
    const { toClose } = planCompanyClosures(cand, targetsFor([{ company: 'alpha', seenKeys: [] }]));
    check('7: untrusted company rows never closed', toClose.length === 0);
  }

  // 8: board with fewer than minCandidates must still be guarded at EXACT threshold
  {
    const cand = candidatesFor('theta', threshold, threshold);
    const { toClose, perCompany } = planCompanyClosures(cand, targetsFor([{ company: 'theta', seenKeys: [] }]));
    check(
      `8: full-unseen at exactly ${threshold} candidates IS guarded`,
      toClose.length === 0 && perCompany['theta'].reason === 'SKIPPED_MASS_CLOSURE'
    );
  }

  console.log(`\n=== COMPANY RECONCILE MASS-CLOSURE: ${passed} passed, ${failed} failed ===`);
  if (failures.length) {
    console.log('Failed:', failures.join('; '));
    process.exit(1);
  }
}

run();
