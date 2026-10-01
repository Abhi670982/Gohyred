/**
 * Batch, non-blocking enqueue helper for startup email discovery.
 *
 * Called from the crawler persistence path (`syncStartupsFromJobBatch`) AFTER
 * startup rows are committed. Three properties are non-negotiable:
 *
 *  1. BOUNDED COST. Two indexed queries for the whole batch, regardless of batch
 *     size — never one query per startup.
 *  2. NEVER THROWS, NEVER BLOCKS on providers. If Redis, Docker, or the database
 *     is unhappy, a job card renders exactly as it did before this feature.
 *  3. STARTS UP ONLY. Qualification is evaluated in memory with the SAME pure
 *     function the worker uses (`evaluateStartupQualification`), so the crawl
 *     path and the worker can never disagree about eligibility.
 */

import { prisma } from "@/lib/prisma";
import { isOutreachEnabled } from "./config";
import { evaluateStartupQualification, type StartupGuardRow } from "./guard";
import { outreachLog } from "./logging";
import { enqueueOutreachJob } from "./queue";

export interface EnqueueBatchResult {
  considered: number;
  qualified: number;
  enqueued: number;
  deduplicated: number;
  onCooldown: number;
  rejected: number;
}

/** Hard ceiling per call, so one pathological batch cannot enqueue 10k jobs. */
const MAX_ENQUEUES_PER_BATCH = 50;

export async function enqueueOutreachForStartupIds(startupIds: string[]): Promise<EnqueueBatchResult> {
  const result: EnqueueBatchResult = {
    considered: 0,
    qualified: 0,
    enqueued: 0,
    deduplicated: 0,
    onCooldown: 0,
    rejected: 0,
  };

  if (!isOutreachEnabled() || startupIds.length === 0) return result;

  const uniqueIds = [...new Set(startupIds)].slice(0, 500);
  result.considered = uniqueIds.length;

  try {
    // Query 1: the startups themselves (guard fields only).
    const startups = await prisma.startup.findMany({
      where: { id: { in: uniqueIds }, isDeleted: false },
      select: {
        id: true,
        name: true,
        slug: true,
        domain: true,
        website: true,
        isDeleted: true,
        isSuspiciousWebsite: true,
      },
    });

    if (startups.length === 0) return result;

    // Query 2: existing ledger rows, so the DB cooldown owns retry timing.
    const ledgers = await prisma.companyEmailEnrichment.findMany({
      where: { startupId: { in: startups.map((s) => s.id) } },
      select: { startupId: true, status: true, nextAttemptAt: true, hasOutreachEmail: true },
    });
    const ledgerByStartup = new Map(ledgers.map((row) => [row.startupId, row]));
    const now = Date.now();

    for (const startup of startups) {
      if (result.enqueued >= MAX_ENQUEUES_PER_BATCH) break;

      const verdict = evaluateStartupQualification(startup as StartupGuardRow);
      if (!verdict.qualified || !verdict.domain) {
        result.rejected += 1;
        continue;
      }
      result.qualified += 1;

      const ledger = ledgerByStartup.get(startup.id);
      if (ledger?.nextAttemptAt && ledger.nextAttemptAt.getTime() > now) {
        result.onCooldown += 1;
        continue;
      }

      const enqueueResult = await enqueueOutreachJob({
        domain: verdict.domain,
        startupId: startup.id,
        startupName: startup.name,
        knownPattern: null,
      });

      if (enqueueResult.enqueued) result.enqueued += 1;
      else result.deduplicated += 1;
    }
  } catch (err) {
    outreachLog.warn("outreach.enqueue.batch_error", {
      errorCategory: "batch_enqueue",
      notes: err instanceof Error ? err.message : String(err),
    });
  }

  if (result.enqueued > 0) {
    outreachLog.info("outreach.enqueue.batch", {
      considered: result.considered,
      qualified: result.qualified,
      enqueued: result.enqueued,
      onCooldown: result.onCooldown,
      rejected: result.rejected,
    });
  }

  return result;
}
