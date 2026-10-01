import { Worker, Job } from "bullmq";
import IORedis from "ioredis";
import { OUTREACH_QUEUE_NAME, type OutreachJobData } from "../lib/outreach/queue";
import { executeOutreachForCompany } from "../lib/outreach/runner";
import { isOutreachEnabled } from "../lib/outreach/config";

/**
 * Dedicated worker for startup company-email discovery.
 *
 * Separate PROCESS, not just a separate queue: a BBOT Docker scan can hold a
 * slot for minutes, and sharing the crawl worker process would mean sharing its
 * concurrency budget and its blast radius.
 *
 * Concurrency is low by default because each job can spawn a Docker container
 * and can spend money on Apollo/Prospeo. Raise OUTREACH_WORKER_CONCURRENCY only
 * when provider quotas allow it.
 */

const REDIS_URL = process.env.REDIS_URL;
const CONCURRENCY = parseInt(process.env.OUTREACH_WORKER_CONCURRENCY || "2", 10);

const enabled = (process.env.OUTREACH_ENABLED ?? "false").toLowerCase();

if (!isOutreachEnabled() || enabled === "false" || enabled === "0") {
  console.log("[Outreach Worker] OUTREACH_ENABLED is not truthy — worker will NOT start.");
  console.log("[Outreach Worker] No Redis connection will be established.");
  process.exit(0);
}

if (!REDIS_URL) {
  console.error("[Outreach Worker] REDIS_URL is not set. Cannot start.");
  process.exit(1);
}

console.log("------------------------------------------------------------");
console.log("[Outreach Worker] Starting startup email-intelligence worker...");
console.log(`[Outreach Worker] Connecting to Redis: ${REDIS_URL.replace(/:[^:@]+@/, ":****@")}`);
console.log(`[Outreach Worker] Concurrency limit: ${CONCURRENCY}`);
console.log(`[Outreach Worker] Queue: ${OUTREACH_QUEUE_NAME}`);
console.log("------------------------------------------------------------");

const redisConnection = new IORedis(REDIS_URL, {
  maxRetriesPerRequest: null,
  connectTimeout: 5000,
  tls: REDIS_URL.startsWith("rediss://") ? {} : undefined,
});

redisConnection.on("connect", () => {
  console.log(`[Outreach Worker] Redis connected. Listening on "${OUTREACH_QUEUE_NAME}".`);
});

redisConnection.on("error", (err: Error) => {
  console.error(`[Outreach Worker] Redis connection error: ${err.message}`);
});

export const outreachWorker = new Worker<OutreachJobData>(
  OUTREACH_QUEUE_NAME,
  async (job: Job<OutreachJobData>) => {
    const { domain, startupId, startupName } = job.data ?? ({} as OutreachJobData);
    if (!domain || !startupId) {
      throw new Error("[Outreach Worker] Invalid payload: missing domain or startupId.");
    }

    console.log(
      `[Outreach Worker] ${startupName} <${domain}> (attempt ${job.attemptsMade + 1}/${job.opts.attempts || 3})`,
    );

    // The runner never throws; a SKIPPED or FAILED outcome is data, not a
    // transport failure, so it must not trigger a BullMQ retry.
    const result = await executeOutreachForCompany({ domain, startupId, startupName });
    console.log(
      `[Outreach Worker] ${startupName} <${domain}> -> ${result.status}: ${result.reason} (eligible=${result.eligible})`,
    );
    return result;
  },
  {
    connection: redisConnection as any,
    concurrency: CONCURRENCY,
  },
);

outreachWorker.on("completed", (job: Job) => {
  console.log(`[Outreach Worker] Completed "${job.id}".`);
});

outreachWorker.on("failed", (job: Job | undefined, err: Error) => {
  console.error(`[Outreach Worker] Failed "${job?.id ?? "unknown"}": ${err.message}`);
});

outreachWorker.on("error", (err: Error) => {
  if (!err.message?.includes("ECONNRESET")) {
    console.error(`[Outreach Worker] Internal error: ${err.message}`);
  }
});

async function shutdown(signal: string) {
  console.log(`[Outreach Worker] ${signal} received — graceful shutdown.`);
  try {
    await outreachWorker.close();
    await redisConnection.quit();
    console.log("[Outreach Worker] Closed cleanly. Exiting.");
    process.exit(0);
  } catch (err: any) {
    console.error("[Outreach Worker] Shutdown error:", err.message);
    process.exit(1);
  }
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
