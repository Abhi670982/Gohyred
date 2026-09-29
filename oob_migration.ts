import { Client } from 'pg';

async function run() {
  const client = new Client({
    connectionString: "postgresql://postgres.qorjtestbmaqwnqevfwb:MxmtKDcwP9zwmnSp@aws-0-ap-southeast-1.pooler.supabase.com:6543/postgres?pgbouncer=true"
  });
  await client.connect();
  
  try {
    console.log("Dropping redundant indexes out-of-band concurrently...");
    await client.query('DROP INDEX CONCURRENTLY IF EXISTS "jobs_normalizedCompany_idx"');
    console.log("Dropped jobs_normalizedCompany_idx");
    
    await client.query('DROP INDEX CONCURRENTLY IF EXISTS "jobs_matchedSkill_postedAtDate_idx"');
    console.log("Dropped jobs_matchedSkill_postedAtDate_idx");
    
    await client.query('DROP INDEX CONCURRENTLY IF EXISTS "jobs_title_idx"');
    console.log("Dropped jobs_title_idx");
    
    await client.query('DROP INDEX CONCURRENTLY IF EXISTS "startups_slug_idx"');
    console.log("Dropped startups_slug_idx");
    
    // Mark Prisma migration as successfully finished_at so it stops blocking further migrations
    await client.query(`
      UPDATE _prisma_migrations 
      SET finished_at = NOW(), logs = logs || '\nMANUALLY RECONCILED: applied out-of-band.' 
      WHERE migration_name = '20260926080000_drop_redundant_jobs_indexes'
    `);
    console.log("Reconciled 20260926080000_drop_redundant_jobs_indexes in _prisma_migrations");
  } catch (e) {
    console.error(e);
  } finally {
    await client.end();
  }
}

run();
