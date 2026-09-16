/**
 * Controlled Elasticsearch bootstrap indexer for Gohyred jobs.
 *
 * Usage (server env vars required):
 *   ELASTICSEARCH_ENABLED=true
 *   ELASTICSEARCH_NODE=... (plus ELASTICSEARCH_API_KEY or USERNAME/PASSWORD)
 *   DATABASE_URL=...
 *
 *   npx tsx scripts/es-bootstrap.ts            # batched full (re)index
 *   npx tsx scripts/es-bootstrap.ts --limit 500   # smoke-run a bounded slice
 *
 * Safety: id-cursor pagination (bounded memory), batches of 250, idempotent
 * document ids (safe to re-run/resume), aborts on repeated bulk failures,
 * refreshes the index once at the end. Read-only against Supabase.
 */

import "dotenv/config";
import { ensureJobsIndex, indexAllJobs } from "../src/lib/search/es-index";
import { ES_ENABLED } from "../src/lib/search/es-client";

const argLimit = Number(process.argv.find((a) => a.startsWith("--limit="))?.split("=")[1] ?? 0);

(async () => {
  if (!ES_ENABLED) {
    console.error("ELASTICSEARCH_ENABLED is not true — refusing to run.");
    process.exit(1);
  }
  console.log(`Ensuring index exists...`);
  const { created } = await ensureJobsIndex();
  console.log(created ? "Index created with production mapping." : "Index already exists.");

  console.log("Starting batched bootstrap indexing...");
  const started = Date.now();
  const result = await indexAllJobs({
    maxJobs: argLimit > 0 ? argLimit : Infinity,
    onProgress: (indexed) => {
      if (indexed % 1000 === 0) console.log(`  indexed ${indexed} jobs...`);
    },
  });
  const secs = ((Date.now() - started) / 1000).toFixed(1);
  console.log(`Done: indexed=${result.indexed} failed=${result.failed} batches=${result.batches} in ${secs}s`);
  if (result.failed > 0) process.exit(2);
})().catch((err) => {
  console.error("Bootstrap failed:", err instanceof Error ? err.message : err);
  process.exit(1);
});
