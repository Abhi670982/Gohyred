/**
 * BullMQ queue for company-level startup email discovery.
 *
 * ─── WHY A SEPARATE QUEUE ──────────────────────────────────────────────────
 * `background-crawl-queue` (src/lib/queue.ts) is the crawl queue, and reuse is
 * the right instinct — so what is reused is its INFRASTRUCTURE, not its payload
 * space. Outreach jobs are keyed by company domain and carry a completely
 * different payload, timeout profile, and concurrency profile (a single BBOT
 * Docker scan runs for minutes; a crawl job is short). Sharing one queue would
 * let minutes-long enrichment runs starve crawling.
 *
 * What IS shared: `getRedisClient()` from `src/lib/redis.ts`, so there is still
 * exactly one connection pool in the deployment.
 *
 * ─── DEDUPLICATION IS THE PRIMARY REQUIREMENT ───────────────────────────────
 * Thousands of jobs from one company must produce ONE enrichment run. Three
 * layers enforce that, because any one of them alone is bypassable:
 *   1. deterministic BullMQ job id  (`outreach-<sha256(domain)>`)
 *   2. BullMQ native `deduplication.id`
 *   3. the DB cooldown ledger in runner.ts (`nextAttemptAt`)
 *
 * Note the deliberate difference from enqueueCrawlJob: there is NO in-process
 * dev fallback that runs the task inline. Running BBOT inside an HTTP request
 * process is exactly the failure mode this feature must not have, in any
 * environment, so an unreachable Redis degrades to "no work scheduled", never
 * to "work on the web request".
 */

import { Queue } from "bullmq";
import { getRedisClient } from "@/lib/redis";
import { isOutreachEnabled } from "./config";
import { outreachLog } from "./logging";

export const OUTREACH_QUEUE_NAME = "startup-email-outreach-queue";

let outreachQueue: Queue | null = null;

/** Mirrors the crawl queue: null when REDIS_URL is absent. */
export function getOutreachQueue(): Queue | null {
  const redis = getRedisClient();
  if (redis && !outreachQueue) {
    outreachQueue = new Queue(OUTREACH_QUEUE_NAME, {
      connection: redis as any,
      // Company enrichment is I/O-bound and long; a generous default drain is
      // safe because a company is only ever being worked once (deterministic id).
      defaultJobOptions: {
        attempts: 3,
        backoff: { type: "exponential", delay: 30_000 },
        removeOnComplete: { age: 24 * 60 * 60 },
        removeOnFail: { age: 7 * 24 * 60 * 60 },
      },
    });
  }
  return outreachQueue;
}

export interface OutreachJobData {
  /** Company domain. The unit of work and the dedupe key. */
  domain: string;
  startupId: string;
  startupName: string;
  /** Existing known pattern, if any, passed down to the verification stage. */
  knownPattern?: string | null;
  /** 0-based retry counter. The DB ledger owns backoff; this is a transport counter. */
  attempt?: number;
}

/**
 * Deterministic, BullMQ-safe job id. Colons are forbidden in custom job ids,
 * so the domain is hashed rather than embedded.
 */
export async function buildOutreachJobId(domain: string): Promise<string> {
  const { createHash } = await import("node:crypto");
  const hash = createHash("sha256").update(domain.toLowerCase()).digest("hex").slice(0, 32);
  return `outreach-${hash}`;
}

export interface EnqueueResult {
  enqueued: boolean;
  jobId: string | null;
  reason?: string;
}

/**
 * Enqueue one company. Returns `enqueued: false` — never throws — in every
 * non-happy case, because the only caller is on the crawler persistence path
 * and a job card must render identically whether or not this succeeds.
 */
export async function enqueueOutreachJob(data: OutreachJobData): Promise<EnqueueResult> {
  if (!isOutreachEnabled()) {
    return { enqueued: false, jobId: null, reason: "OUTREACH_ENABLED=false" };
  }

  const jobId = await buildOutreachJobId(data.domain);

  let queue: Queue | null = null;
  try {
    queue = getOutreachQueue();
  } catch (err) {
    outreachLog.warn("outreach.queue.error", {
      errorCategory: "connection",
      notes: err instanceof Error ? err.message : String(err),
    });
    return { enqueued: false, jobId: null, reason: "queue unavailable" };
  }

  if (!queue) {
    // No REDIS_URL. Logged once per attempt at info, never an error: a
    // single-node deployment without Redis is a supported configuration.
    outreachLog.info("outreach.queue.disabled", {
      outcome: "no-redis",
      notes: "REDIS_URL not set; startup email discovery is not scheduled",
    });
    return { enqueued: false, jobId: null, reason: "REDIS_URL not configured" };
  }

  try {
    const existing = await queue.getJob(jobId);
    if (existing) {
      const state = await existing.getState();
      if (state === "waiting" || state === "active" || state === "delayed" || state === "prioritized") {
        return { enqueued: false, jobId, reason: `deduplicated:${state}` };
      }
      // A completed/failed job with the same id would block a legitimate
      // re-run, so clear it before adding.
      await existing.remove().catch(() => {});
    }

    await queue.add("discover-company-email", data, {
      jobId,
      deduplication: { id: jobId },
    });

    outreachLog.info("outreach.queue.enqueued", { startupId: data.startupId, domain: data.domain });
    return { enqueued: true, jobId };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (message.includes("already exists")) {
      return { enqueued: false, jobId, reason: "deduplicated:already-exists" };
    }
    outreachLog.warn("outreach.queue.error", { domain: data.domain, errorCategory: "enqueue" });
    return { enqueued: false, jobId, reason: "enqueue failed" };
  }
}

/** Test/ops helper: close the queue without tearing down the shared Redis client. */
export async function closeOutreachQueue(): Promise<void> {
  if (outreachQueue) {
    await outreachQueue.close().catch(() => {});
    outreachQueue = null;
  }
}
