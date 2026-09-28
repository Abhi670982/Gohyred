import { Client } from 'pg';

async function run() {
  const client = new Client({
    connectionString: "postgresql://postgres.qorjtestbmaqwnqevfwb:MxmtKDcwP9zwmnSp@aws-0-ap-southeast-1.pooler.supabase.com:6543/postgres?pgbouncer=true"
  });

  await client.connect();
  
  try {
    const ext = await client.query(`SELECT extname FROM pg_extension WHERE extname = 'pgstattuple'`);
    if (ext.rows.length === 0) {
      console.log("pgstattuple is not enabled. Attempting to create extension...");
      try {
        await client.query(`CREATE EXTENSION IF NOT EXISTS pgstattuple`);
        console.log("pgstattuple created successfully.");
      } catch (e: any) {
        console.error("Failed to create pgstattuple extension:", e.message);
      }
    } else {
      console.log("pgstattuple is already enabled.");
    }

    try {
      const stats = await client.query(`SELECT * FROM pgstattuple('public.jobs')`);
      console.log("pgstattuple(jobs):", stats.rows[0]);
    } catch (e: any) {
      console.error("Failed to run pgstattuple on jobs:", e.message);
    }
    
    try {
      // Get TOAST table name for jobs
      const toastRes = await client.query(`
        SELECT reltoastrelid::regclass as toastname 
        FROM pg_class 
        WHERE relname = 'jobs'
      `);
      if (toastRes.rows.length > 0) {
        const toastname = toastRes.rows[0].toastname;
        console.log("TOAST table name:", toastname);
        const toastStats = await client.query(`SELECT * FROM pgstattuple('${toastname}')`);
        console.log("pgstattuple(toast):", toastStats.rows[0]);
      }
    } catch (e: any) {
      console.error("Failed to run pgstattuple on toast:", e.message);
    }

  } catch (err) {
    console.error(err);
  } finally {
    await client.end();
  }
}

run();
