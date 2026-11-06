/**
 * Company Careers Crawler V2 — shared bounded HTTP client for board providers.
 *
 * ONE retry/backoff/429/5xx/timeout/malformed/size-cap policy is used by every
 * provider driver so their pagination loops behave identically under failure:
 *
 *   - transient 429 / 5xx → exponential backoff + jitter, honoring Retry-After
 *   - network/timeout errors  → bounded backoff + jitter
 *   - permanent 4xx (404 board, 403, 400) → thrown immediately (never retried)
 *   - malformed JSON / oversize body → thrown immediately (never retried)
 *   - every request and retry counts into the optional run-shared counters
 *     (httpRequests / retries) so a run can enforce a hard request budget.
 *
 * The client never decides board completeness — it only returns a parsed JSON
 * body or throws a classified error. Pagination/completion semantics live in
 * each driver.
 */

import { isTransientError } from "../../errors";
import {
  getBoardMaxResponseBytes,
  getBoardRetryLimit,
  boundedBackoffMs,
  parseRetryAfterSeconds,
  BOARD_FETCH_TIMEOUT_MS,
} from "../constants";

export interface RunCounters {
  httpRequests: number;
  retries: number;
}

/** Minimal shape of the fetch(Response) surface the client relies on. */
export interface HttpResponseLike {
  ok: boolean;
  status: number;
  headers?: { get(name: string): string | null };
  json?: () => Promise<unknown>;
  text?: () => Promise<string>;
}

export interface FetchBoardJsonOptions {
  method?: "GET" | "POST";
  headers?: Record<string, string>;
  body?: unknown;
  timeoutMs?: number;
  /** Response-size hard cap (bytes). */
  maxResponseBytes?: number;
  /** Retries (0..clamp). Defaults to the shared board retry bound. */
  retries?: number;
  /** Run-shared request/retry counters (optional). */
  counters?: RunCounters;
  /** Run-wide request budget: no request is issued once counters.httpRequests
   *  reaches it (throws RUN_REQUEST_BUDGET_EXHAUSTED → drivers finish PARTIAL). */
  maxRequests?: number;
}

export interface BoardJsonResult {
  status: number;
  /** Parsed JSON payload (object or array). */
  body: unknown;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isOversizeHeader(res: HttpResponseLike, cap: number): boolean {
  const raw = res.headers?.get("content-length") ?? null;
  if (!raw) return false;
  const n = Number(raw);
  return Number.isFinite(n) && n > cap;
}

/**
 * Fetches `url` and returns the parsed JSON body under the shared policy above.
 * Throws `Error` with a provider-agnostic message prefix on hard failures so
 * drivers / orchestrator can classify (RATE_LIMIT/HTTP_ERROR/MALFORMED/...).
 */
export async function fetchBoardJson(
  url: string,
  opts: FetchBoardJsonOptions = {}
): Promise<BoardJsonResult> {
  const maxResponseBytes = opts.maxResponseBytes ?? getBoardMaxResponseBytes();
  const retries = opts.retries ?? getBoardRetryLimit();
  const timeoutMs = opts.timeoutMs ?? BOARD_FETCH_TIMEOUT_MS;
  const maxAttempts = Math.max(1, retries + 1);

  if (
    opts.maxRequests != null &&
    opts.counters &&
    opts.counters.httpRequests >= opts.maxRequests
  ) {
    throw new Error(
      `RUN_REQUEST_BUDGET_EXHAUSTED (${opts.counters.httpRequests}/${opts.maxRequests})`
    );
  }

  let lastErr: unknown = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      const res: HttpResponseLike = await fetch(url, {
        method: opts.method ?? "GET",
        headers: {
          Accept: "application/json",
          "Content-Type": opts.method === "POST" ? "application/json" : "application/json",
          "User-Agent": "Gohyred-CrawlEngine/2.0",
          ...(opts.headers ?? {}),
        },
        ...(opts.body !== undefined
          ? { body: typeof opts.body === "string" ? opts.body : JSON.stringify(opts.body) }
          : {}),
        ...(timeoutMs !== undefined ? { signal: AbortSignal.timeout(timeoutMs) } : {}),
      });

      if (opts.counters) opts.counters.httpRequests++;

      const status = res.status;

      if (status === 429 || status >= 500) {
        if (attempt < maxAttempts) {
          if (opts.counters) opts.counters.retries++;
          const rawHeader = res.headers?.get("retry-after") ?? undefined;
          const delay = parseRetryAfterSeconds(rawHeader, boundedBackoffMs(500, attempt - 1, 30_000));
          await sleep(delay);
          continue;
        }
        throw new Error(status === 429 ? `HTTP 429 (rate limited)` : `HTTP ${status}`);
      }

      if (status < 200 || status > 299) {
        throw new Error(`HTTP ${status}`);
      }

      if (isOversizeHeader(res, maxResponseBytes)) {
        throw new Error(
          `response exceeds max size (content-length > ${maxResponseBytes} bytes)`
        );
      }

      let rawText: string | null = null;
      try {
        if (typeof (res as any).text === "function") {
          const text = await (res as any).text();
          if (text && Buffer.byteLength(String(text), "utf8") > maxResponseBytes) {
            throw new Error(`response exceeds max size (> ${maxResponseBytes} bytes)`);
          }
          rawText = String(text);
        }
      } catch (err: unknown) {
        if (err instanceof Error && /exceeds max size/.test(err.message)) throw err;
        throw err;
      }

      let body: unknown;
      if (rawText !== null) {
        try {
          body = JSON.parse(rawText);
        } catch {
          throw new Error("malformed JSON payload");
        }
      } else if (typeof res.json === "function") {
        body = await res.json();
      } else {
        body = null;
      }

      return { status, body };
    } catch (err: unknown) {
      lastErr = err;
      if (attempt >= maxAttempts || !isTransientError(err)) throw err;
      if (opts.counters) opts.counters.retries++;
      const delay = boundedBackoffMs(500, attempt - 1, 30_000);
      await sleep(delay);
    }
  }

  throw lastErr ?? new Error("fetchBoardJson failed");
}