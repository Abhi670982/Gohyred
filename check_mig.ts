import { Client } from 'pg';

async function run() {
  const client = new Client({
    connectionString: "postgresql://postgres.qorjtestbmaqwnqevfwb:MxmtKDcwP9zwmnSp@aws-0-ap-southeast-1.pooler.supabase.com:6543/postgres?pgbouncer=true"
  });
  await client.connect();
  const res = await client.query(`SELECT migration_name, started_at, finished_at, logs FROM _prisma_migrations WHERE migration_name = '20260926080000_drop_redundant_jobs_indexes'`);
  console.log(res.rows);
  await client.end();
}
run();
