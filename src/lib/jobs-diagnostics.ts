import { NextResponse } from "next/server";

export interface TimingRecord {
  label: string;
  durationMs: number;
  isDb?: boolean;
}

export type CacheState = "FRESH_HIT" | "STALE_HIT" | "CACHE_MISS" | "BYPASS";

/**
 * Diagnostic performance tracker for API routes.
 * Measures high-resolution sub-millisecond timings and outputs Server-Timing headers and logs.
 */
export class JobsDiagnosticsTracker {
  private startTime: number;
  private timings: TimingRecord[] = [];
  private dbQueryCount = 0;
  private cacheOpCount = 0;
  private endpoint: string;
  private cacheState: CacheState = "CACHE_MISS";
  public readonly enabled: boolean;

  constructor(endpoint: string = "/api/jobs", req?: Request) {
    this.startTime = performance.now();
    this.endpoint = endpoint;
    // Always enabled in dev / testing, or when explicit env or header is set
    this.enabled =
      process.env.NODE_ENV !== "production" ||
      process.env.JOBS_QUERY_DIAGNOSTICS === "true" ||
      (req?.headers.get("x-jobs-diagnostics") === "true");
  }

  setCacheState(state: CacheState): void {
    this.cacheState = state;
  }

  /** Record a pre-calculated timing duration */
  record(label: string, durationMs: number, isDb: boolean = false): void {
    if (!this.enabled) return;
    if (isDb) this.dbQueryCount++;
    this.timings.push({ label, durationMs: Math.round(durationMs * 100) / 100, isDb });
  }

  /** Time an asynchronous operation (e.g. database query, redis call) */
  async time<T>(label: string, fn: () => Promise<T>, isDb: boolean = false): Promise<T> {
    if (!this.enabled) {
      return fn();
    }
    if (isDb) this.dbQueryCount++;
    const t0 = performance.now();
    try {
      return await fn();
    } finally {
      const dur = Math.round((performance.now() - t0) * 100) / 100;
      this.timings.push({ label, durationMs: dur, isDb });
    }
  }

  /** Time a synchronous CPU-bound operation (e.g. scoring, sorting, mapping) */
  timeSync<T>(label: string, fn: () => T, isDb: boolean = false): T {
    if (!this.enabled) {
      return fn();
    }
    if (isDb) this.dbQueryCount++;
    const t0 = performance.now();
    try {
      return fn();
    } finally {
      const dur = Math.round((performance.now() - t0) * 100) / 100;
      this.timings.push({ label, durationMs: dur, isDb });
    }
  }

  /** Increment recorded cache operation count */
  incCacheOp(count: number = 1): void {
    if (this.enabled) this.cacheOpCount += count;
  }

  /** Increment recorded database query count */
  incDbQuery(count: number = 1): void {
    if (this.enabled) this.dbQueryCount += count;
  }

  /** Add Server-Timing and diagnostic headers to the NextResponse */
  applyHeaders(resp: NextResponse): NextResponse {
    if (!this.enabled) return resp;

    const totalDuration = Math.round((performance.now() - this.startTime) * 100) / 100;
    this.timings.push({ label: "total", durationMs: totalDuration });

    // Format Server-Timing header: label;dur=123.45
    const serverTimingValue = this.timings
      .map((t) => `${t.label.replace(/[^a-zA-Z0-9_\-]/g, "_")};dur=${t.durationMs}`)
      .join(", ");

    resp.headers.set("Server-Timing", serverTimingValue);
    resp.headers.set("X-Cache-Status", this.cacheState);
    resp.headers.set("X-Diagnostic-DB-Queries", String(this.dbQueryCount));
    resp.headers.set("X-Diagnostic-Cache-Ops", String(this.cacheOpCount));
    resp.headers.set("X-Diagnostic-Total-Ms", String(totalDuration));

    // Structured server-side summary log for terminal visibility
    const lines = [
      `[Profile: ${this.endpoint}] [${this.cacheState}] Total: ${totalDuration}ms | DB Queries: ${this.dbQueryCount} | Cache Ops: ${this.cacheOpCount}`,
      ...this.timings.map((t) => `  - ${t.label}: ${t.durationMs}ms`),
    ];
    console.log(lines.join("\n"));

    return resp;
  }
}
