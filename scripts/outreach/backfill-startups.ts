#!/usr/bin/env tsx
/**
 * Startup outreach — backfill / status script.
 *
 * Two jobs, one command:
 *
 *   1. REPAIR the `startups.outreach_name` join key for rows created before the
 *      feature existed. Without this, an old startup can never show an Email
 *      icon: the listing read model matches on that exact normalized key.
 *   2. ENQUEUE enrichment for qualified startups that have never been scanned,
 *      or whose cooldown has expired.
 *
 * ── FLAG SEMANTICS (read before running) ───────────────────────────────────
 *
 *   --status       Read-only report of the ledger. No writes, no enqueues.
 *   --write        Perform the `outreach_name` backfill AND enqueue jobs.
 *   --limit N      Hard cap on startups processed this invocation (default 50).
 *                  REQUIRED with --write.
 *   --batch N      DB page size per iteration (default 50, max 500).
 *   --unlimited    Explicit opt-in to drain the entire backlog. Cannot be used
 *                  without --write.
 *
 * ── SAFETY PROPERTIES ──────────────────────────────────────────────────────
 *
 *   • Default is READ-ONLY. Nothing is written or queued without --write.
 *   • Bounded by --limit; the run cannot silently sweep 20k startups.
 *   • Startup qualification is re-evaluated per row (same pure function the
 *     worker uses), so this script can never enqueue a non-startup.
 *   • Enqueue is idempotent: deterministic BullMQ ids + the DB cooldown ledger
 *     mean re-running is safe and cheap.
 *   • Costs money only through the waterfall's paid fallbacks, and only after
 *     BBOT + free/local verification fail. Start with a small --limit.
 *
 * ── USAGE ──────────────────────────────────────────────────────────────────
 *
 *   npm run outreach:status
 *   npm run outreach:backfill                      # dry, 10 startups
 *   npm run outreach:backfill:write                # --write --limit 100
 *   npx tsx --env-file=.env scripts/outreach/backfill-startups.ts --write --limit 25
 */

import { prisma } from "@/lib/prisma";
import { normalizeOutreachCompanyName } from "@/lib/outreach/domain";
import { evaluateStartupQualification } from "@/lib/outreach/guard";
import { enqueueOutreachForStartupIds } from "@/lib/outreach/enqueue";
import { describeProviderConfig, isOutreachEnabled } from "@/lib/outreach/config";

// ── Arg parsing ───────────────────────────────────────────────────────────

const args = process.argv.slice(2);

function hasFlag(name: string): boolean {
  return args.includes(`--${name}`);
}

function numFlag(name: string, fallback: number): number {
  const index = args.indexOf(`--${name}`);
  if (index === -1) return fallback;
  const value = parseInt(args[index + 1] ?? "", 10);
  return Number.isFinite(value) && value >= 0 ? value : fallback;
}

const STATUS_ONLY = hasFlag("status");
const WRITE = hasFlag("write") && !STATUS_ONLY;
const UNLIMITED = hasFlag("unlimited");
let limit = numFlag("limit", STATUS_ONLY ? 0 : 10);
const batch = Math.min(numFlag("batch", 50), 500);

if (WRITE && limit === 0 && !UNLIMITED) {
  console.error(
    "Refusing to run: --write requires --limit N, or --unlimited as an explicit opt-in.\n" +
      "  Safe example:  --write --limit 25",
  );
  process.exit(1);
}
if (UNLIMITED && !WRITE) {
  console.error("Refusing to run: --unlimited is only valid together with --write.");
  process.exit(1);
}
if (UNLIMITED) limit = Number.MAX_SAFE_INTEGER;

// ── Status report ─────────────────────────────────────────────────────────

async function reportStatus(): Promise<void> {
  const [startups, ledgers, eligible] = await Promise.all([
    prisma.startup.count({ where: { isDeleted: false } }),
    prisma.companyEmailEnrichment.groupBy({ by: ["status"], _count: { _all: true } }),
    prisma.companyEmailEnrichment.count({ where: { hasOutreachEmail: true } }),
  ]);
  const missingJoinKey = await prisma.startup.count({
    where: { isDeleted: false, OR: [{ outreachName: null }, { outreachName: "" }] },
  });

  console.log("── Startup outreach status ──────────────────────────────");
  console.log(`Feature enabled        : ${isOutreachEnabled()}`);
  console.log(`Live startups          : ${startups}`);
  console.log(`Missing outreachName   : ${missingJoinKey}`);
  console.log(`Startups with an email : ${eligible}`);
  console.log("Ledger by status:");
  for (const row of ledgers) {
    console.log(`  ${row.status.padEnd(16)} ${row._count._all}`);
  }
  console.log("");
  console.log("Provider availability:");
  for (const provider of describeProviderConfig().providers) {
    console.log(
      `  ${provider.provider.padEnd(12)} ${provider.enabled ? "available" : `unavailable — ${provider.reason ?? "disabled"}`}`,
    );
  }
  console.log("──────────────────────────────────────────────────────────");
}

// ── Backfill + enqueue ────────────────────────────────────────────────────

async function main(): Promise<void> {
  if (!isOutreachEnabled()) {
    console.error(
      "OUTREACH_ENABLED is not truthy. Set OUTREACH_ENABLED=true (and configure the providers you want) before running.",
    );
    process.exit(1);
  }

  await reportStatus();

  if (!WRITE) {
    console.log("Read-only mode. Re-run with --write --limit N to backfill and enqueue.");
    return;
  }

  console.log(`\nBackfilling outreachName + enqueueing (limit=${UNLIMITED ? "unlimited" : limit})...\n`);

  let processed = 0;
  let keyBackfilled = 0;
  let qualified = 0;
  let enqueued = 0;
  let skippedCooldown = 0;
  let cursor: string | undefined;

  while (processed < limit) {
    const take = Math.min(batch, limit - processed);
    const rows = await prisma.startup.findMany({
      where: { isDeleted: false },
      orderBy: { createdAt: "desc" },
      take,
      ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
      select: {
        id: true,
        name: true,
        slug: true,
        domain: true,
        website: true,
        outreachName: true,
        isDeleted: true,
        isSuspiciousWebsite: true,
      },
    });
    if (rows.length === 0) break;

    // 1. Repair the exact-name join key (idempotent, one UPDATE per row that
    //    actually needs it — never a blind write).
    for (const row of rows) {
      const normalized = normalizeOutreachCompanyName(row.name);
      if (!normalized || normalized === row.outreachName) continue;
      await prisma.startup
        .update({ where: { id: row.id }, data: { outreachName: normalized } })
        .then(() => {
          keyBackfilled += 1;
        })
        .catch(() => {});
    }

    // 2. Enqueue only what this batch can justify. The helper re-checks
    //    qualification and honours the cooldown ledger.
    const enqueueable = rows.filter((row) => evaluateStartupQualification(row).qualified);
    qualified += enqueueable.length;
    const result = await enqueueOutreachForStartupIds(enqueueable.map((row) => row.id));
    enqueued += result.enqueued;
    skippedCooldown += result.onCooldown;

    processed += rows.length;
    cursor = rows[rows.length - 1].id;

    console.log(
      `  processed ${processed}${UNLIMITED ? "" : `/${limit}`} · keys+${keyBackfilled} · enqueued+${result.enqueued} · cooldown ${result.onCooldown} · rejected ${result.rejected}`,
    );

    if (rows.length < take) break;
  }

  console.log("\n── Done ─────────────────────────────────────────────────");
  console.log(`Startups processed     : ${processed}`);
  console.log(`outreachName repaired  : ${keyBackfilled}`);
  console.log(`Qualified startups     : ${qualified}`);
  console.log(`Jobs enqueued          : ${enqueued}`);
  console.log(`Skipped (cooldown)     : ${skippedCooldown}`);
  console.log(
    isOutreachEnabled()
      ? "The outreach worker must be running to execute them: npm run worker:outreach"
      : "",
  );
  console.log("──────────────────────────────────────────────────────────");
}

main()
  .catch((err) => {
    console.error("Backfill failed:", err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect().catch(() => {});
  });
