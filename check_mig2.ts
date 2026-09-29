import { Client } from 'pg';

async function run() {
  const client = new Client({
    connectionString: "postgresql://postgres.qorjtestbmaqwnqevfwb:MxmtKDcwP9zwmnSp@aws-0-ap-southeast-1.pooler.supabase.com:6543/postgres?pgbouncer=true"
  });
  await client.connect();
  const res = await client.query(`SELECT migration_name, started_at, finished_at FROM _prisma_migrations WHERE migration_name IN ('20260926080100_jobs_skills_gin_idx', '20260903000000_add_company_logos')`);
  console.log(res.rows);
  await client.end();
}
run();
