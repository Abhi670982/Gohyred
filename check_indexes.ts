import { Client } from 'pg';

async function run() {
  const client = new Client({
    connectionString: "postgresql://postgres.qorjtestbmaqwnqevfwb:MxmtKDcwP9zwmnSp@aws-0-ap-southeast-1.pooler.supabase.com:6543/postgres?pgbouncer=true"
  });

  await client.connect();
  try {
    const indexes = await client.query(`
      SELECT indexname 
      FROM pg_indexes 
      WHERE tablename = 'jobs' OR tablename = 'startups'
    `);
    const names = indexes.rows.map(r => r.indexname);
    console.log("jobs_normalizedCompany_idx exists:", names.includes("jobs_normalizedCompany_idx"));
    console.log("jobs_matchedSkill_postedAtDate_idx exists:", names.includes("jobs_matchedSkill_postedAtDate_idx"));
    console.log("jobs_title_idx exists:", names.includes("jobs_title_idx"));
    console.log("startups_slug_idx exists:", names.includes("startups_slug_idx"));
  } catch(e) {
    console.error(e);
  } finally {
    await client.end();
  }
}

run();
