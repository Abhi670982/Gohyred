import { Client } from 'pg';

async function run() {
  const client = new Client({
    connectionString: "postgresql://postgres.qorjtestbmaqwnqevfwb:MxmtKDcwP9zwmnSp@aws-0-ap-southeast-1.pooler.supabase.com:6543/postgres?pgbouncer=true"
  });
  await client.connect();
  
  try {
    // Identify the 2 inactive purgeable job IDs
    const jobs = await client.query(`
      SELECT id, title, "postedAt", "source", "isActive" 
      FROM jobs 
      WHERE "isActive" = false
        AND NOT EXISTS (SELECT 1 FROM saved_jobs WHERE "jobId" = jobs.id)
        AND NOT EXISTS (SELECT 1 FROM applications WHERE "jobId" = jobs.id)
        AND NOT EXISTS (SELECT 1 FROM user_jobs WHERE "jobId" = jobs.id)
    `);
    console.log("Purgeable inactive jobs:");
    console.log(jobs.rows);

    // Investigate the 3 orphan rows 
    const ids = jobs.rows.map(r => r.id);
    const placeholders = ids.map((_, i) => `$${i+1}`).join(',');
    
    if (ids.length > 0) {
      const shl = await client.query(`SELECT * FROM shared_job_links WHERE "jobId" IN (${placeholders})`, ids);
      console.log("\nshared_job_links orphans:");
      console.log(shl.rows);
      
      const vjl = await client.query(`SELECT * FROM user_job_visit_logs WHERE "jobId" IN (${placeholders})`, ids);
      console.log("\nuser_job_visit_logs orphans:");
      console.log(vjl.rows);
    }
  } catch(e) {
    console.error(e);
  } finally {
    await client.end();
  }
}
run();
