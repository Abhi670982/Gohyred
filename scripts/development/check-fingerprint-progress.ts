import "dotenv/config";
import { Pool } from "pg";
const pool = new Pool({ connectionString: process.env.DIRECT_URL || process.env.DATABASE_URL, max: 2 });
async function main() {
  const res = await pool.query(`SELECT count(*) FILTER (WHERE fingerprint IS NOT NULL) AS done, count(*) AS total FROM jobs`);
  console.log(JSON.stringify(res.rows[0]));
  await pool.end();
}
main().catch((e) => { console.error(e.message); process.exit(1); });
