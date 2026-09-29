import { Client } from 'pg';

async function run() {
  const client = new Client({
    connectionString: "postgresql://postgres.qorjtestbmaqwnqevfwb:MxmtKDcwP9zwmnSp@aws-0-ap-southeast-1.pooler.supabase.com:6543/postgres?pgbouncer=true"
  });
  await client.connect();
  
  try {
    console.log("Applying jobs_skills_gin_idx out-of-band...");
    await client.query('DROP INDEX CONCURRENTLY IF EXISTS "jobs_skills_idx"');
    console.log("Dropped jobs_skills_idx");
    
    await client.query('CREATE INDEX CONCURRENTLY IF NOT EXISTS "jobs_skills_gin_idx" ON "jobs" USING GIN ("skills")');
    console.log("Created jobs_skills_gin_idx");
    
    // Create the Prisma migration record as applied
    await client.query(`
      INSERT INTO _prisma_migrations (
        id, checksum, finished_at, migration_name, logs, rolled_back_at, started_at, applied_steps_count
      ) VALUES (
        gen_random_uuid()::varchar,
        'manual-oob-checksum-ignore',
        NOW(),
        '20260926080100_jobs_skills_gin_idx',
        'MANUALLY RECONCILED: applied out-of-band because of CONCURRENTLY.',
        NULL,
        NOW(),
        1
      )
    `);
    console.log("Inserted 20260926080100_jobs_skills_gin_idx into _prisma_migrations");
  } catch (e) {
    console.error(e);
  } finally {
    await client.end();
  }
}

run();
