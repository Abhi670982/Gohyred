/**
 * Pre-flight check for migration
 *   prisma/migrations/20260930120000_harden_identity_and_security_events
 *
 * The migration adds a UNIQUE index on `users.emailNormalized`
 * (lower(btrim(email))). If the table already contains identities that collapse
 * onto the same canonical email — which the previous case-SENSITIVE unique
 * index on `users.email` allowed — the index creation fails and the migration
 * halts. That is intentional: the script must never rewrite or delete a user
 * row on its own.
 *
 * Usage:
 *   npx tsx --env-file=.env scripts/security/preflight-email-normalization.ts
 *
 * Exit codes: 0 = no collisions, 1 = collisions found (details printed),
 *             2 = could not reach the database.
 */

import "dotenv/config";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

async function main() {
  let rows: Array<{ norm: string; count: bigint; ids: string[] }>;
  try {
    rows = (await prisma.$queryRawUnsafe<{
      norm: string;
      count: bigint;
      ids: string[];
    }>(`
      SELECT lower(btrim("email")) AS norm,
             count(*)               AS count,
             array_agg("id")        AS ids
        FROM "users"
       GROUP BY 1
      HAVING count(*) > 1
       ORDER BY count(*) DESC, norm ASC
    `)) as typeof rows;
  } catch (err) {
    console.error("[preflight] Could not query users table:", (err as Error).message);
    process.exit(2);
  }

  if (rows.length === 0) {
    console.log("[preflight] OK — no normalized-email collisions. Migration can be applied.");
    return;
  }

  console.error(`[preflight] ${rows.length} canonical-email collision group(s) found:`);
  for (const row of rows) {
    console.error(`  ${row.norm} → ${row.count} users: ${row.ids.join(", ")}`);
  }
  console.error(
    "\nResolve each group manually (merge the duplicate Clerk identity into the\n" +
      "surviving users row, or delete the row that has no clerkId) and re-run this\n" +
      "script. See docs/audits/phase31_auth_identity_hardening_report.md (scripts/security/preflight-email-normalization.ts).",
  );
  process.exit(1);
}

main()
  .catch((err) => {
    console.error("[preflight] unexpected error:", err);
    process.exit(2);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
