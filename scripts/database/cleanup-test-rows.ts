import "dotenv/config";
import { Pool } from "pg";

const pool = new Pool({ connectionString: process.env.DIRECT_URL || process.env.DATABASE_URL, max: 2 });

async function main() {
  const del = await pool.query(
    `DELETE FROM jobs WHERE id = '52392ad2-b227-4261-816e-b094527d5d71'`
  );
  console.log("Removed test row:", del.rowCount);
  const cnt = await pool.query(`SELECT count(*)::int AS n, count(*) FILTER (WHERE "isActive")::int AS active FROM jobs`);
  console.log("Jobs table:", cnt.rows[0]);
  await pool.end();
}

main().catch((e) => { console.error(e); process.exit(1); });
