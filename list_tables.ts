import { Client } from 'pg';

async function run() {
  const client = new Client({
    connectionString: "postgresql://postgres.qorjtestbmaqwnqevfwb:MxmtKDcwP9zwmnSp@aws-0-ap-southeast-1.pooler.supabase.com:6543/postgres?pgbouncer=true"
  });

  await client.connect();
  const tables = await client.query("SELECT table_name FROM information_schema.tables WHERE table_schema='public'");
  console.log(tables.rows);
  await client.end();
}
run();
