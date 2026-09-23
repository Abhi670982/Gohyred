/**
 * Company Careers Crawler V2 — SmartRecruiters board driver (offset-paged).
 *
 *   GET https://api.smartrecruiters.com/v1/companies/{boardId}/postings
 *       ?limit={pageSize}&offset={offset}  → { content: [...], pagination: { totalFound } }
 *
 * Completion:
 *   - provider totalFound reached → complete
 *   - content empty/short page    → complete (unless totalFound contradicts → PARTIAL)
 *   - hard job ceiling            → PARTIAL
 *   - page error at offset > 0    → PARTIAL (reachable but provably incomplete)
 *   - page error at offset 0      → throw (board-level failure; never an empty set)
 */

import { fetchBoardJson, type RunCounters } from "./http";
import { buildBoardJobWrite } from "./identity";
import type { BoardFetchResult, BoardJobWrite } from "../types";
import type {
  BoardProviderContext,
  BoardProviderDriver,
  BoardRowLike,
  BoardForNormalize,
} from "./registry-types";

export interface RawSmartRecruitersJob {
  id?: string;
  name?: string;
  location?: {
    fullLocation?: string;
    city?: string;
    country?: string;
  };
  releasedDate?: string;
  typeOfEmployment?: { label?: string };
  department?: { label?: string };
  [key: string]: unknown;
}

export interface SmartRecruitersFetchOptions {
  maxJobs?: number;
  pageSize?: number;
  timeoutMs?: number;
  maxResponseBytes?: number;
  retries?: number;
  counters?: RunCounters;
  maxRequests?: number;
}

export async function fetchSmartRecruitersBoardJobs(
  board: BoardRowLike,
  ctx: BoardProviderContext
): Promise<BoardFetchResult> {
  const pageSize = Math.max(1, ctx.pageSize || 100);
  const maxJobs = Math.max(1, ctx.maxJobs);
  const jobs: RawSmartRecruitersJob[] = [];
  const seenIds = new Set<string>();
  let totalFound: number | null = null;
  let partial = false;
  let maxJobsHit = false;
  let lastError: string | null = null;
  let offset = 0;
  let fetchedPages = 0;

  while (jobs.length < maxJobs) {
    const url =
      `https://api.smartrecruiters.com/v1/companies/${encodeURIComponent(board.boardId)}/postings` +
      `?limit=${pageSize}&offset=${offset}`;

    let content: RawSmartRecruitersJob[];
    try {
      const res = await fetchBoardJson(url, {
        timeoutMs: ctx.timeoutMs,
        maxResponseBytes: ctx.maxResponseBytes,
        retries: ctx.retries,
        counters: ctx.counters,
        maxRequests: ctx.maxRequests,
      });
      const body = res.body as { content?: unknown; pagination?: { totalFound?: unknown } } | null;
      if (!body || typeof body !== "object" || !Array.isArray(body.content)) {
        throw new Error("malformed payload (expected { content: [...] })");
      }
      content = body.content as RawSmartRecruitersJob[];
      const t = body.pagination?.totalFound;
      if (typeof t === "number") totalFound = t;
    } catch (err: any) {
      if (fetchedPages === 0) throw err; // first-request failure = board failure
      partial = true;
      lastError = err?.message || "Paginated fetch failed";
      break;
    }
    fetchedPages++;

    for (const job of content) {
      const id = String(job?.id ?? "");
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
    if (totalFound !== null && collected >= totalFound) break; // total reached → complete
    if (content.length === 0 || content.length < pageSize) {
      // Short/empty page. Provider's own total contradicting ⇒ PARTIAL.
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
    provider: "smartrecruiters",
    boardId: board.boardId,
    rawJobs: jobs,
    totalFound,
    pagesFetched: fetchedPages,
    partial,
    maxJobsHit,
    error: lastError,
  };
}

export function normalizeSmartRecruitersBoardJob(
  raw: RawSmartRecruitersJob,
  board: BoardForNormalize
): BoardJobWrite | null {
  if (!raw || !raw.name) return null;
  const title = String(raw.name).trim();
  const rawId = raw.id != null ? String(raw.id) : "";
  const rawUrl = `https://jobs.smartrecruiters.com/${encodeURIComponent(board.boardId)}/${rawId}`;
  return buildBoardJobWrite(
    {
      provider: "smartrecruiters",
      boardId: board.boardId,
      company: board.companyName ?? "",
      rawSourceJobId: rawId,
      title,
      rawLocation: raw.location?.fullLocation || raw.location?.city || "Remote",
      applyUrl: rawUrl,
      description: null,
      postedAtRaw: raw.releasedDate ?? null,
      department: raw.department?.label ?? null,
      jobTypeRaw: raw.typeOfEmployment?.label ?? null,
    },
    board
  );
}

export const smartRecruitersDriver: BoardProviderDriver = {
  provider: "smartrecruiters",
  contentSignalDateKeys: ["releasedDate", "updatedDate"],
  fetch: fetchSmartRecruitersBoardJobs,
  normalize: (raw, board) => normalizeSmartRecruitersBoardJob(raw as RawSmartRecruitersJob, board),
};