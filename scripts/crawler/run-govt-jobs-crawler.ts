/**
 * Standalone Government Jobs Scheduled Crawler Script
 * 
 * Scheduled execution via GitHub Actions (Twice daily: 10:00 AM IST & 5:00 PM IST)
 * OR manual local execution via `npm run crawl:govt`.
 * 
 * Strict Invariants:
 * 1. ONLY communicates with the Secondary DB (NEXT_PUBLIC_GOV_SUPABASE_URL, GOV_SUPABASE_SERVICE_ROLE_KEY).
 * 2. NEVER connects to the Primary Database (zero Prisma queries, zero DATABASE_URL access).
 * 3. Employs Diff Pre-Filtering to drop crawl network egress by >95%.
 */

import dotenv from 'dotenv';
dotenv.config();

async function main() {
  console.log('====================================================');
  console.log('   GOVERNMENT JOBS SCHEDULED CRAWLER (STANDALONE)   ');
  console.log('====================================================');
  console.log('Timestamp (UTC):', new Date().toISOString());
  console.log('Timestamp (IST):', new Date(Date.now() + 5.5 * 3600 * 1000).toISOString().replace('Z', '+05:30'));

  const supabaseUrl = process.env.NEXT_PUBLIC_GOV_SUPABASE_URL;
  const serviceKey = process.env.GOV_SUPABASE_SERVICE_ROLE_KEY;

  if (!supabaseUrl || !serviceKey || supabaseUrl.includes('dummy.supabase.co') || serviceKey === 'dummy') {
    console.error('FATAL: Secondary DB credentials missing in environment.');
    console.error('Requires: NEXT_PUBLIC_GOV_SUPABASE_URL and GOV_SUPABASE_SERVICE_ROLE_KEY');
    process.exit(1);
  }

  console.log('Target Secondary DB:', supabaseUrl);
  console.log('Primary DB Protection: Primary DB connection is disabled & excluded.\n');

  try {
    const { runGovtJobsCrawler } = await import('../../src/lib/govt-jobs-crawler');
    const stats = await runGovtJobsCrawler();

    console.log('\n================== CRAWL SUMMARY ==================');
    console.log(`• Total Candidates Scraped:   ${stats.totalScraped}`);
    console.log(`• Already Existing (Skipped):  ${stats.alreadyExisting}`);
    console.log(`• New Jobs Added:             ${stats.newJobs}`);
    console.log(`• Expired Postings Purged:    ${stats.deletedExpired}`);
    console.log(`• Missing Apply Links:        ${stats.missingApplyLinks}`);
    console.log(`• Est. Network Egress Saved:  ~${stats.egressSavedMbEstimate} MB`);
    console.log(`• Duration:                   ${(stats.durationMs / 1000).toFixed(1)}s`);
    console.log('====================================================\n');

    process.exit(0);
  } catch (error: any) {
    console.error('\nFATAL: Crawler failed with unhandled exception:', error?.message || error);
    if (error?.stack) {
      console.error(error.stack);
    }
    process.exit(1);
  }
}

main();
