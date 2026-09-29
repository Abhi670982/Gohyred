import { Client } from 'pg';

async function run() {
  const client = new Client({
    connectionString: "postgresql://postgres.qorjtestbmaqwnqevfwb:MxmtKDcwP9zwmnSp@aws-0-ap-southeast-1.pooler.supabase.com:6543/postgres?pgbouncer=true"
  });

  await client.connect();

  try {
    const totalJobs = await client.query('SELECT count(*) FROM "jobs"');
    const activeJobs = await client.query('SELECT count(*) FROM "jobs" WHERE "isActive" = true');
    const inactiveJobs = await client.query('SELECT count(*) FROM "jobs" WHERE "isActive" = false');
    
    const dbSize = await client.query(`SELECT pg_size_pretty(pg_database_size(current_database())) as size`);
    const jobsTableSize = await client.query(`SELECT pg_size_pretty(pg_total_relation_size('public."jobs"')) as size`);
    const jobsHeap = await client.query(`SELECT pg_size_pretty(pg_relation_size('public."jobs"')) as size`);
    const jobsIndexSize = await client.query(`SELECT pg_size_pretty(pg_indexes_size('public."jobs"')) as size`);
    
    const toastSize = await client.query(`
      SELECT pg_size_pretty(COALESCE(pg_total_relation_size(reltoastrelid), 0)) as size 
      FROM pg_class 
      WHERE relname = 'jobs'
    `);
    
    const tuples = await client.query(`
      SELECT n_live_tup, n_dead_tup 
      FROM pg_stat_user_tables 
      WHERE relname = 'jobs'
    `);
    
    const columns = await client.query(`
      SELECT column_name 
      FROM information_schema.columns 
      WHERE table_name = 'jobs' AND column_name IN ('description', 'descriptionHtml')
    `);

    console.log("=== PHASE 1: DATABASE BASELINE ===");
    console.log(`Total DB Size: ${dbSize.rows[0].size}`);
    console.log(`Jobs Total Rel Size: ${jobsTableSize.rows[0].size}`);
    console.log(`Jobs Heap Size: ${jobsHeap.rows[0].size}`);
    console.log(`Jobs Index Size: ${jobsIndexSize.rows[0].size}`);
    console.log(`Jobs TOAST Size: ${toastSize.rows[0].size}`);
    console.log(`Total Jobs: ${totalJobs.rows[0].count}`);
    console.log(`Active Jobs: ${activeJobs.rows[0].count}`);
    console.log(`Inactive Jobs: ${inactiveJobs.rows[0].count}`);
    console.log(`Live Tuples: ${tuples.rows[0]?.n_live_tup}`);
    console.log(`Dead Tuples: ${tuples.rows[0]?.n_dead_tup}`);
    console.log(`Columns present: ${JSON.stringify(columns.rows)}`);

    const migrations = await client.query(`
      SELECT migration_name, started_at, finished_at 
      FROM _prisma_migrations 
      ORDER BY finished_at DESC LIMIT 5
    `);
    console.log(`\nRecent Migrations:`);
    console.table(migrations.rows);
    
    const activeConns = await client.query(`
      SELECT count(*) as conns FROM pg_stat_activity WHERE datname = current_database()
    `);
    console.log(`Active connections: ${activeConns.rows[0].conns}`);

  } catch (err) {
    console.error(err);
  } finally {
    await client.end();
  }
}

run();
