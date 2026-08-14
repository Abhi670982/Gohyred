import "dotenv/config";
import { Pool } from "pg";

const pool = new Pool({ connectionString: process.env.DIRECT_URL || process.env.DATABASE_URL, max: 2 });

async function main() {
  const rows = await pool.query(
    `SELECT id, title, company, "isActive", "createdAt"::timestamp FROM jobs
     WHERE title ILIKE '%Dup%Test%' OR company ILIKE '%Dup%Test%' OR company ILIKE '%Dup Co%'
     ORDER BY "createdAt" DESC LIMIT 10`
  );
  console.table(rows.rows);
  await pool.end();
}

main().catch((e) => { console.error(e); process.exit(1); });
