import { prisma } from "./prisma";

/**
 * Whether the LEVEL-1/LEVEL-2 identity columns (sourceJobKey, canonicalUrlKey)
 * and the crawler_checkpoints table exist in the database.
 *
 * The migration `20260814020000_add_job_identity_and_checkpoint` adds them; until
 * it is applied, every code path degrades gracefully:
 *   - identity lookups fall back to fingerprint-only
 *   - identity fields are not written
 *   - checkpoint saves are no-ops
 * Checked once per process and cached.
 */
let checked = false;
let available = false;

export async function identityColumnsAvailable(): Promise<boolean> {
  if (checked) return available;
  checked = true;
  try {
    await prisma.$queryRaw`SELECT "sourceJobKey" FROM "jobs" LIMIT 0`;
    await prisma.$queryRaw`SELECT "source" FROM "crawler_checkpoints" LIMIT 0`;
    available = true;
  } catch {
    available = false;
  }
  return available;
}
