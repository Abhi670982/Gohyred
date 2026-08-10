// ============================================================
// src/scripts/run-phase2-tests.ts
// Automated Tests Verification Script for GoHyred Phase 2
// ============================================================

import {
  getISTDateString,
  validateJobRangeAccess,
  FREE_MAX_DAILY_SEARCHES,
  FREE_MAX_JOB_ACCESS,
} from '../lib/entitlements.js';

async function runTests() {
  console.log('==================================================');
  console.log('RUNNING GOHYRED PHASE 2 AUTOMATED ENTITLEMENT TESTS');
  console.log('==================================================\n');

  let passed = 0;
  let failed = 0;

  function assert(condition: boolean, testName: string) {
    if (condition) {
      console.log(`[PASS] ${testName}`);
      passed++;
    } else {
      console.error(`[FAIL] ${testName}`);
      failed++;
    }
  }

  // 1. IST Timezone test
  const testDate = new Date('2026-08-10T17:30:00Z');
  const istDateStr = getISTDateString(testDate);
  assert(/^\d{4}-\d{2}-\d{2}$/.test(istDateStr), 'IST Product date format YYYY-MM-DD');

  // 2. Constants check
  assert(FREE_MAX_DAILY_SEARCHES === 2, 'FREE_MAX_DAILY_SEARCHES is 2');
  assert(FREE_MAX_JOB_ACCESS === 50, 'FREE_MAX_JOB_ACCESS is 50');

  // 3. Free Job Access limits
  const p1 = validateJobRangeAccess(false, 1, 10);
  assert(p1.allowed === true, 'Free user Job #1-10 ALLOWED');

  const p5 = validateJobRangeAccess(false, 41, 50);
  assert(p5.allowed === true, 'Free user Job #41-50 ALLOWED');

  const p6 = validateJobRangeAccess(false, 51, 60);
  assert(p6.allowed === false && p6.code === 'FREE_JOB_ACCESS_LIMIT_REACHED', 'Free user Job #51-60 BLOCKED');

  // 4. Pro user unlimited
  const proPage6 = validateJobRangeAccess(true, 51, 60);
  assert(proPage6.allowed === true, 'Pro user Job #51-60 ALLOWED');

  const proPage50 = validateJobRangeAccess(true, 501, 550);
  assert(proPage50.allowed === true, 'Pro user Job #501-550 ALLOWED');

  console.log('\n--------------------------------------------------');
  console.log(`SUMMARY: ${passed} PASSED, ${failed} FAILED`);
  console.log('--------------------------------------------------');

  if (failed > 0) {
    process.exit(1);
  }
}

runTests().catch((err) => {
  console.error('Test execution error:', err);
  process.exit(1);
});
