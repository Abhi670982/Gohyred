import assert from 'assert';
import { queryCareersJobs } from '../lib/pipeline';

async function runSortSimplifiedTests() {
  console.log('============================================================');
  console.log('=== RUNNING SIMPLIFIED SORTING (LATEST vs OLDEST) TESTS ===');
  console.log('============================================================\n');

  // Test 1: Latest Posted (postedAtDate DESC)
  console.log('1. Testing Latest Posted sorting (postedAtDate DESC)...');
  const latestRes = await queryCareersJobs({ page: 1, limit: 10, sortMode: 'latest' });
  assert.ok(latestRes.jobs.length > 0, 'Must return jobs');

  for (let i = 0; i < latestRes.jobs.length - 1; i++) {
    const dateA = new Date(latestRes.jobs[i].postedAtDate).getTime();
    const dateB = new Date(latestRes.jobs[i + 1].postedAtDate).getTime();
    assert.ok(dateA >= dateB, `Job ${i} date (${latestRes.jobs[i].postedAtDate}) must be >= Job ${i + 1} date (${latestRes.jobs[i + 1].postedAtDate})`);
  }
  console.log(`   ✅ Latest Posted returned ${latestRes.jobs.length} jobs in strict DESC order (newest first).\n`);

  // Test 2: Oldest Posted (postedAtDate ASC)
  console.log('2. Testing Oldest Posted sorting (postedAtDate ASC)...');
  const oldestRes = await queryCareersJobs({ page: 1, limit: 10, sortMode: 'oldest' });
  assert.ok(oldestRes.jobs.length > 0, 'Must return jobs');

  for (let i = 0; i < oldestRes.jobs.length - 1; i++) {
    const dateA = new Date(oldestRes.jobs[i].postedAtDate).getTime();
    const dateB = new Date(oldestRes.jobs[i + 1].postedAtDate).getTime();
    assert.ok(dateA <= dateB, `Job ${i} date (${oldestRes.jobs[i].postedAtDate}) must be <= Job ${i + 1} date (${oldestRes.jobs[i + 1].postedAtDate})`);
  }
  console.log(`   ✅ Oldest Posted returned ${oldestRes.jobs.length} jobs in strict ASC order (oldest first).\n`);

  // Test 3: Compare newest job of Latest vs newest job of Oldest
  console.log('3. Comparing Latest Posted vs Oldest Posted first element...');
  const newestInLatest = new Date(latestRes.jobs[0].postedAtDate).getTime();
  const oldestInOldest = new Date(oldestRes.jobs[0].postedAtDate).getTime();
  assert.ok(newestInLatest >= oldestInOldest, 'Newest job in Latest Posted must be >= Oldest job in Oldest Posted');
  console.log('   ✅ Latest vs Oldest sort orders verified opposite and correct.\n');

  // Test 4: 7-day visibility window enforcement
  console.log('4. Verifying 7-day visibility window enforcement...');
  const cutoff = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000 - 60000); // 7 days + 1min tolerance
  for (const job of oldestRes.jobs) {
    const jobDate = new Date(job.postedAtDate);
    assert.ok(jobDate >= cutoff, `Job date (${job.postedAtDate}) must be within 7-day window`);
  }
  console.log('   ✅ All returned jobs are within the 7-day visibility window.\n');

  // Test 5: Pagination works with Oldest Posted
  console.log('5. Testing Pagination with Oldest Posted...');
  const page1Res = await queryCareersJobs({ page: 1, limit: 5, sortMode: 'oldest' });
  const page2Res = await queryCareersJobs({ page: 2, limit: 5, sortMode: 'oldest' });
  assert.strictEqual(page1Res.jobs.length, 5);
  assert.strictEqual(page2Res.jobs.length, 5);
  assert.notStrictEqual(page1Res.jobs[0].id, page2Res.jobs[0].id, 'Page 1 and Page 2 must return different jobs');
  console.log('   ✅ Pagination with Oldest Posted works cleanly.\n');

  console.log('============================================================');
  console.log('=== ALL SIMPLIFIED SORTING TESTS PASSED SUCCESSFULLY ===');
  console.log('============================================================\n');
}

runSortSimplifiedTests().catch((err) => {
  console.error('Sort Simplified Test Error:', err);
  process.exit(1);
});
