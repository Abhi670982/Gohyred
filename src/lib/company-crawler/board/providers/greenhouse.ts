/**
 * Company Careers Crawler V2 — Greenhouse board driver.
 *
 * Reference implementation. Streams a PAGED board:
 *
 *   GET /v1/boards/{boardId}/jobs?content=true&per_page={pageSize}&page={page}
 *
 * Completion detection is defensive (it works whether or not the API honors
 * paging params):
 *   - meta.total known  → stop once collected >= total
 *   - short page        → stop (page returned < pageSize)
 *   - empty page        → stop (complete; page 1 empty ⇒ verified EMPTY board)
 *   - total contradicts → PARTIAL (provider said more than we collected)
 *   - hard ceiling      → PARTIAL (maxJobs reached before total proved)
 *   - mid-pagination error → PARTIAL (reachable but provably incomplete)
 *   - page-1 error      → throw (board-level failure; NOT an empty board)
 *
 * Company-independent: fetching and normalizing a board needs ONLY boardId.
 */

import { resolveGreenhousePostedDate } from "../../../adapters/GreenhouseAdapter";
import { fetchBoardJson, type RunCounters } from "./http";
import {
  buildBoardJobWrite,
  deriveContentSignalFrom,
} from "./identity";
import type { BoardFetchResult, BoardJobWrite } from "../types";
import {
  BOARD_FETCH_TIMEOUT_MS,
  BOARD_MAX_JOBS_MIN,
  GREENHOUSE_PAGE_SIZE,
  getBoardMaxJobs,
} from "../constants";
import type {
  BoardForNormalize,
  BoardProviderContext,
  BoardRowLike,
  BoardProviderDriver,
} from "./registry-types";

export interface RawGreenhouseJob {
  id?: number | string;
  title?: string;
  location?: { name?: string } | string;
  absolute_url?: string;
  updated_at?: string;
  first_published?: string;
  content?: string;
  departments?: Array<{ name?: string }>;
  [key: string]: unknown;
}

export interface GreenhouseBoardMeta {
  name?: string | null;
  website?: string | null;
  logo?: string | null;
}

export interface GreenhouseFetchOptions {
  pageSize?: number;
  maxJobs?: number;
  timeoutMs?: number;
  maxResponseBytes?: number;
  retries?: number;
  counters?: RunCounters;
  maxRequests?: number;
}

/**
 * Streams ALL jobs of a Greenhouse board with bounded pagination.
 * Returns raw jobs + completeness signals (see module docs for termination).
 */
export async function fetchGreenhouseBoardJobs(
  boardId: string,
  opts?: GreenhouseFetchOptions
): Promise<BoardFetchResult> {
  const pageSize = Math.max(1, opts?.pageSize ?? GREENHOUSE_PAGE_SIZE);
  const maxJobs = Math.max(BOARD_MAX_JOBS_MIN, opts?.maxJobs ?? getBoardMaxJobs());
  const jobs: RawGreenhouseJob[] = [];
  const seenIds = new Set<string>();
  let totalFound: number | null = null;
  let partial = false;
  let maxJobsHit = false;
  let lastError: string | null = null;
  let fetchedPages = 0;

  const maxPages = Math.ceil(maxJobs / pageSize) + 1;

  for (let page = 1; page <= maxPages; page++) {
    if (jobs.length >= maxJobs) {
      maxJobsHit = true;
      partial = true;
      break;
    }

    const url =
      `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(boardId)}/jobs` +
      `?content=true&per_page=${pageSize}&page=${page}`;

    let payload: { jobs: RawGreenhouseJob[]; meta?: { total?: number } | null };
    try {
      const res = await fetchBoardJson(url, {
        timeoutMs: opts?.timeoutMs ?? BOARD_FETCH_TIMEOUT_MS,
        maxResponseBytes: opts?.maxResponseBytes,
        retries: opts?.retries,
        counters: opts?.counters,
        maxRequests: opts?.maxRequests,
      });
      const body = res.body as { jobs?: unknown; meta?: { total?: number } | null };
      if (!body || typeof body !== "object" || !Array.isArray(body.jobs)) {
        throw new Error(`malformed payload (expected { jobs: [...] })`);
      }
      payload = { jobs: body.jobs as RawGreenhouseJob[], meta: body.meta ?? null };
    } catch (err: any) {
      if (fetchedPages === 0) throw err; // page-1 failure = board failure
      partial = true;
      lastError = err?.message || "Paginated fetch failed";
      break;
    }
    fetchedPages++;

    if (payload.meta && typeof payload.meta.total === "number") {
      totalFound = payload.meta.total;
    }

    const pageJobs = Array.isArray(payload.jobs) ? payload.jobs : [];
    for (const job of pageJobs) {
      const id = String((job as RawGreenhouseJob)?.id ?? "");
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
    if (totalFound !== null && collected >= totalFound) break; // total known → complete
    if (pageJobs.length === 0 || pageJobs.length < pageSize) {
      // Short/empty page. If the provider's own total claims more remains, the
      // stop is PROVABLY incomplete → PARTIAL (never an EMPTY/FULL_SUCCESS).
      if (totalFound !== null && collected < totalFound) {
        partial = true;
        lastError = lastError ?? `PAGE_INCOMPLETE (collected ${collected}/${totalFound})`;
      }
      break;
    }
  }

  return {
    provider: "greenhouse",
    boardId,
    rawJobs: jobs,
    totalFound,
    pagesFetched: fetchedPages,
    partial,
    maxJobsHit,
    error: lastError,
  };
}

/** Best-effort board metadata (company name enrichment). Never required. */
export async function fetchGreenhouseBoardMeta(
  boardId: string
): Promise<GreenhouseBoardMeta | null> {
  const url = `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(boardId)}`;
  try {
    const res = await fetchBoardJson(url, { timeoutMs: BOARD_FETCH_TIMEOUT_MS });
    const d = res.body as { name?: unknown; website?: unknown; content?: unknown };
    if (!d || typeof d !== "object") return null;
    return {
      name: typeof d.name === "string" && d.name.trim() ? d.name.trim() : null,
      website: typeof d.website === "string" && d.website.trim() ? d.website.trim() : null,
      logo: typeof d.content === "string" && d.content.trim() ? d.content.trim() : null,
    };
  } catch {
    return null; // metadata is enrichment only — a failed meta fetch never kills a crawl
  }
}

/**
 * Normalizes one Greenhouse raw job into a persistable BoardJobWrite.
 * Company name is NOT required — falls back to board metadata, then a
 * humanized board token. Global locations and dateless jobs are kept.
 */
export function normalizeGreenhouseBoardJob(
  raw: RawGreenhouseJob,
  board: BoardForNormalize
): BoardJobWrite | null {
  if (!raw || !raw.title) return null;
  return buildBoardJobWrite(
    {
      provider: "greenhouse",
      boardId: board.boardId,
      company: board.companyName ?? "",
      rawSourceJobId: raw.id != null ? String(raw.id) : "",
      title: String(raw.title).trim(),
      rawLocation:
        typeof raw.location === "string" ? raw.location : (raw.location?.name ?? "Remote"),
      applyUrl: raw.absolute_url ?? null,
      description: raw.content ?? null,
      postedAtRaw: resolveGreenhousePostedDate(raw),
      department: raw.departments?.[0]?.name ?? null,
      isRemoteHint: false,
    },
    board
  );
}

/** Newest board content signal from raw jobs (updated_at / first_published). */
export function deriveBoardContentSignal(rawJobs: RawGreenhouseJob[]): string | null {
  return deriveContentSignalFrom(rawJobs as Array<Record<string, unknown>>, [
    "first_published",
    "updated_at",
  ]);
}

export const greenhouseDriver: BoardProviderDriver = {
  provider: "greenhouse",
  contentSignalDateKeys: ["first_published", "updated_at"],
  fetch: (board: BoardRowLike, ctx: BoardProviderContext) =>
    fetchGreenhouseBoardJobs(board.boardId, {
      pageSize: ctx.pageSize || GREENHOUSE_PAGE_SIZE,
      maxJobs: ctx.maxJobs,
      timeoutMs: ctx.timeoutMs,
      maxResponseBytes: ctx.maxResponseBytes,
      retries: ctx.retries,
      counters: ctx.counters,
      maxRequests: ctx.maxRequests,
    }),
  normalize: (raw, board) => normalizeGreenhouseBoardJob(raw as RawGreenhouseJob, board),
};