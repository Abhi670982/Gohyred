import { Pool } from "pg";

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 2,
});

async function main() {
  const client = await pool.connect();
  try {
    const r1 = await client.query(
      'SELECT COUNT(*) as c FROM startups WHERE latitude IS NOT NULL'
    );
    console.log("With coordinates:", r1.rows[0].c);

    const r2 = await client.query(
      "SELECT COUNT(*) as c FROM startups WHERE verified = true"
    );
    console.log("Verified:", r2.rows[0].c);

    const r3 = await client.query(
      "SELECT COUNT(*) as c FROM startups WHERE verified = false"
    );
    console.log("Unverified:", r3.rows[0].c);

    const r4 = await client.query(
      'SELECT name, "activeJobCount", latitude, longitude FROM startups ORDER BY "activeJobCount" DESC LIMIT 5'
    );
    console.log("Top 5:", JSON.stringify(r4.rows));
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((err) => {
  console.error("Error:", err.message);
  process.exit(1);
});
