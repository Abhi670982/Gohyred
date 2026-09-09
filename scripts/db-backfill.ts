import { Pool } from "pg";

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 2,
});

async function main() {
  const client = await pool.connect();
  try {
    console.log("Connected to database");

    // 1. Normalize jobs
    const r1 = await client.query(
      'UPDATE jobs SET "normalizedCompany" = LOWER(TRIM(company)) WHERE "normalizedCompany" IS NULL'
    );
    console.log(`Jobs normalized: ${r1.rowCount}`);

    // 2. Backfill activeJobCount
    const r2 = await client.query(`
      UPDATE startups 
      SET "activeJobCount" = (
        SELECT COUNT(*)::int 
        FROM jobs 
        WHERE jobs."normalizedCompany" = LOWER(TRIM(startups.name)) 
          AND jobs."isActive" = true
      )
    `);
    console.log(`Startups backfilled: ${r2.rowCount}`);

    // 3. Verify
    const v1 = await client.query("SELECT COUNT(*) as c FROM startups");
    console.log(`Total startups: ${v1.rows[0].c}`);

    const v2 = await client.query(
      'SELECT COUNT(*) as c FROM startups WHERE "activeJobCount" > 0'
    );
    console.log(`Startups with jobs: ${v2.rows[0].c}`);

    const v3 = await client.query(
      'SELECT COUNT(*) as c FROM jobs WHERE "isActive" = true'
    );
    console.log(`Active jobs: ${v3.rows[0].c}`);

    const v4 = await client.query(
      'SELECT COUNT(*) as c FROM jobs WHERE "normalizedCompany" IS NOT NULL'
    );
    console.log(`Jobs with normalizedCompany: ${v4.rows[0].c}`);
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((err) => {
  console.error("Error:", err.message);
  process.exit(1);
});
