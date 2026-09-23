/**
 * Company Careers Crawler V2 — Workday board driver (POST/offset-paged).
 *
 * Workday does NOT expose a plain GET board feed per tenant slug; it uses the
 * public (anonymous) job-search endpoint:
 *
 *   POST https://{host}/wday/cxs/{tenant}/{siteId}/jobs
 *   body { searchText: "", appliedFacets: {}, limit, offset }
 *   → { jobPostings: [...], total, ... }
 *
 * Many Workday customers publicly enable this anonymous feed, so a board is
 * fetchable whenever a boardUrl of the standard shapes is known:
 *   - careers page:  https://{tenant}.{host}.myworkdayjobs.com/{...}/{SiteId}
 *   - cxs API page:  https://{host}/wday/cxs/{tenant}/{siteId}/jobs
 * Boards without a resolvable config are declared UNSUPPORTED (never guessed).
 *
 * Because Workday is never auto-seeded by Gohyred's discovery (legacy ATS set
 * excludes it), it lives here as a fully implemented driver that only activates
 * for a board that already carries the required URL metadata.
 */

import { fetchBoardJson } from "./http";
import { buildBoardJobWrite } from "./identity";
import { UnsupportedProviderError } from "./registry-types";
import type { BoardFetchResult, BoardJobWrite } from "../types";
import type {
  BoardProviderContext,
  BoardProviderDriver,
  BoardRowLike,
  BoardForNormalize,
} from "./registry-types";

export interface RawWorkdayJob {
  title?: string;
  externalPath?: string;
  locationsText?: string;
  postedOn?: string;
  [key: string]: unknown;
}

export interface WorkdayCxsConfig {
  host: string;
  tenant: string;
  siteId: string;
}

const LOCALE_SEGMENT_RE = /^[a-z]{2}(-[A-Z]{2})?$/i;

export function resolveWorkdayCxs(
  board: Pick<BoardRowLike, "boardUrl" | "providerMeta">
): WorkdayCxsConfig | null {
  const meta = (board.providerMeta ?? {}) as Record<string, unknown>;
  if (
    typeof meta.host === "string" &&
    typeof meta.tenant === "string" &&
    typeof meta.siteId === "string" &&
    meta.host &&
    meta.tenant &&
    meta.siteId
  ) {
    return { host: meta.host, tenant: meta.tenant, siteId: meta.siteId };
  }

  const url = board.boardUrl;
  if (!url) return null;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  const host = parsed.hostname;

  // Canonical cxs API page: /wday/cxs/{tenant}/{siteId}/jobs
  const cxs = parsed.pathname.match(/^\/wday\/cxs\/([^/]+)\/([^/]+)\/(?:.*)$/);
  if (cxs) {
    return { host, tenant: cxs[1]!, siteId: cxs[2]! };
  }

  // Standard careers page: https://{tenant}.{...}.myworkdayjobs.com/{locale?}/{SiteId}
  if (!host.endsWith("myworkdayjobs.com")) return null;
  const labels = host.split(".");
  const tenant = labels[0] ?? "";
  const segments = parsed.pathname
    .split("/")
    .filter(Boolean)
    .filter((s) => !LOCALE_SEGMENT_RE.test(s));
  const siteId = segments[segments.length - 1] ?? "";
  if (!tenant || !siteId) return null;
  return { host, tenant, siteId };
}

export async function fetchWorkdayBoardJobs(
  board: BoardRowLike,
  ctx: BoardProviderContext
): Promise<BoardFetchResult> {
  const cfg = resolveWorkdayCxs(board);
  if (!cfg) {
    throw new UnsupportedProviderError("workday", "board URL missing host/tenant/siteId");
  }

  const pageSize = Math.max(1, ctx.pageSize || 20);
  const maxJobs = Math.max(1, ctx.maxJobs);
  const jobs: RawWorkdayJob[] = [];
  const seenIds = new Set<string>();
  let totalFound: number | null = null;
  let partial = false;
  let maxJobsHit = false;
  let lastError: string | null = null;
  let offset = 0;
  let fetchedPages = 0;

  const url = `https://${cfg.host}/wday/cxs/${encodeURIComponent(cfg.tenant)}/${encodeURIComponent(cfg.siteId)}/jobs`;

  while (jobs.length < maxJobs) {
    let pageJobs: RawWorkdayJob[];
    try {
      const res = await fetchBoardJson(url, {
        method: "POST",
        body: { searchText: "", appliedFacets: {}, limit: pageSize, offset },
        timeoutMs: ctx.timeoutMs,
        maxResponseBytes: ctx.maxResponseBytes,
        retries: ctx.retries,
        counters: ctx.counters,
        maxRequests: ctx.maxRequests,
      });
      const body = res.body as { jobPostings?: unknown; total?: unknown } | null;
      if (!body || typeof body !== "object" || !Array.isArray(body.jobPostings)) {
        throw new Error("malformed payload (expected { jobPostings: [...] })");
      }
      pageJobs = body.jobPostings as RawWorkdayJob[];
      if (typeof body.total === "number") totalFound = body.total;
    } catch (err: any) {
      if (fetchedPages === 0) throw err;
      partial = true;
      lastError = err?.message || "Paginated fetch failed";
      break;
    }
    fetchedPages++;

    for (const job of pageJobs) {
      const path = job?.externalPath || "";
      const id = path.split("/").pop() || path.replace(/[^a-zA-Z0-9_-]/g, "_");
      if (!id || seenIds.has(id)) continue;
      seenIds.add(id);
      if (jobs.length >= maxJobs) {
        maxJobsHit = true;
        partial = true;
        break;
      }
      jobs.push(job);
    }
    if (maxJobsHit) break;

    const collected = jobs.length;
    if (totalFound !== null && collected >= totalFound) break;
    if (pageJobs.length === 0 || pageJobs.length < pageSize) {
      if (totalFound !== null && collected < totalFound) {
        partial = true;
        lastError = lastError ?? `PAGE_INCOMPLETE (collected ${collected}/${totalFound})`;
      }
      break;
    }
    offset += pageSize;
    if (totalFound !== null && offset >= totalFound) break;
  }

  return {
    provider: "workday",
    boardId: board.boardId,
    rawJobs: jobs,
    totalFound,
    pagesFetched: fetchedPages,
    partial,
    maxJobsHit,
    error: lastError,
  };
}

export function normalizeWorkdayBoardJob(
  raw: RawWorkdayJob,
  board: BoardForNormalize
): BoardJobWrite | null {
  const titleText = raw?.title;
  if (!titleText) return null;
  const title = String(titleText).trim();
  const path = raw.externalPath || "";
  const sourceJobId = path.split("/").pop() || path.replace(/[^a-zA-Z0-9_-]/g, "_");

  let applyUrl: string | null = null;
  const host = board.boardUrl ? resolveHostFromUrl(board.boardUrl) : null;
  if (path && host) applyUrl = `https://${host}${path}`;

  return buildBoardJobWrite(
    {
      provider: "workday",
      boardId: board.boardId,
      company: board.companyName ?? "",
      rawSourceJobId: sourceJobId,
      title,
      rawLocation: raw.locationsText || "Remote",
      applyUrl,
      description: null,
      postedAtRaw: raw.postedOn ?? null,
    },
    board
  );
}

function resolveHostFromUrl(url: string): string | null {
  try {
    return new URL(url).hostname;
  } catch {
    return null;
  }
}

export const workdayDriver: BoardProviderDriver = {
  provider: "workday",
  requiresBoardUrl: true,
  contentSignalDateKeys: ["postedOn"],
  fetch: fetchWorkdayBoardJobs,
  normalize: (raw, board) => normalizeWorkdayBoardJob(raw as RawWorkdayJob, board),
};