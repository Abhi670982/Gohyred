/**
 * Elasticsearch client (server-only). Never imported by client components.
 *
 * Activation:
 * - Default OFF. `ELASTICSEARCH_ENABLED=true` switches /api/jobs to ES-backed search.
 * - With the flag off, zero modules beyond this file do network I/O and the
 *   legacy Redis→Postgres path behaves exactly as before.
 */
import "server-only";
import { Client } from "@elastic/elasticsearch";

export const ES_ENABLED = process.env.ELASTICSEARCH_ENABLED === "true";
export const ES_INDEX = process.env.ELASTICSEARCH_JOBS_INDEX || "jobs-v1";

/** Central version bump: switches the Redis cache key namespace so old cached
 * Postgres-era results can never be served under the ES regime (and vice versa). */
export const ES_CACHE_VERSION = "es1";

const ES_NODE = process.env.ELASTICSEARCH_NODE || "";
const ES_API_KEY = process.env.ELASTICSEARCH_API_KEY || "";
const ES_USERNAME = process.env.ELASTICSEARCH_USERNAME || "";
const ES_PASSWORD = process.env.ELASTICSEARCH_PASSWORD || "";

let _client: Client | null = null;

/** Lazily created shared client. Returns null when not configured. */
export function getEsClient(): Client | null {
  if (!ES_ENABLED || !ES_NODE) return null;
  if (_client) return _client;
  _client = new Client({
    node: ES_NODE,
    ...(ES_API_KEY ? { auth: { apiKey: ES_API_KEY } }
      : ES_USERNAME ? { auth: { username: ES_USERNAME, password: ES_PASSWORD } }
      : {}),
    requestTimeout: 3000,
    // Bounded socket pool; single shared client per serverless instance.
    maxRetries: 1,
  });
  return _client;
}

// ─── Lightweight metrics (per-instance, log-only) ────────────────────────────
const metrics = { queries: 0, errors: 0, totalLatencyMs: 0, maxLatencyMs: 0 };

export function esMetricsSnapshot() {
  return { ...metrics };
}

/** Wraps an ES call with latency/error accounting. Never logs query content or credentials. */
export async function trackedEsCall<T>(name: string, fn: () => Promise<T>): Promise<T> {
  const start = Date.now();
  try {
    const result = await fn();
    const ms = Date.now() - start;
    metrics.queries++;
    metrics.totalLatencyMs += ms;
    if (ms > metrics.maxLatencyMs) metrics.maxLatencyMs = ms;
    if (process.env.NODE_ENV !== "production") {
      console.log(`[es-search] ${name} latency=${ms}ms`);
    }
    return result;
  } catch (err) {
    metrics.errors++;
    const msg = err instanceof Error ? err.message : String(err);
    // Log failure type only — no query bodies, no credentials, no cluster URLs.
    console.error(`[es-search] ${name} failed: ${msg.slice(0, 120)}`);
    throw err;
  }
}
