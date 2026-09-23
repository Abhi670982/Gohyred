/**
 * Company Careers Crawler V2 — shared single-shot board fetch helper.
 *
 * Used by providers whose public board API returns the full job set in ONE
 * request (Lever, Ashby, Recruitee, Workable, Breezy). Completeness on a
 * single successful response is trivial: the provider returned its whole
 * board, so the fetch is FULL. The only partial paths are a hard job-cap hit
 * or a malformed/errored response (which throws — never a silent empty set).
 */

import { fetchBoardJson, type RunCounters } from "./http";
import type { BoardFetchResult } from "../types";
import type { BoardRowLike, BoardProviderContext } from "./registry-types";

export interface OneShotOptions {
  url: string;
  /**
   * Extracts the raw jobs array. Return `null` when the body does NOT carry the
   * provider's array key (malformed → throw). Return an EMPTY array only for a
   * genuinely verified empty board.
   */
  pluckJobs: (body: unknown) => unknown[] | null;
  jobIdOf: (job: unknown) => string;
  malformedHint?: string;
}

export interface OneShotContext {
  board: BoardRowLike;
  ctx: BoardProviderContext;
  counters?: RunCounters;
}

export async function fetchOneShotBoard(
  input: OneShotContext,
  opts: OneShotOptions
): Promise<BoardFetchResult> {
  const { board, ctx } = input;
  const res = await fetchBoardJson(opts.url, {
    timeoutMs: ctx.timeoutMs,
    maxResponseBytes: ctx.maxResponseBytes,
    retries: ctx.retries,
    counters: input.counters ?? ctx.counters,
    maxRequests: ctx.maxRequests,
  });

  let jobs: unknown[];
  try {
    const plucked = opts.pluckJobs(res.body);
    if (plucked === null || !Array.isArray(plucked)) {
      throw new Error("pluckJobs returned a non-array");
    }
    jobs = plucked;
  } catch {
    throw new Error(
      `${board.provider} board ${board.boardId} returned a malformed payload (${opts.malformedHint ?? "expected a JSON array"})`
    );
  }

  const seenIds = new Set<string>();
  const rawJobs: unknown[] = [];
  let maxJobsHit = false;
  for (const job of jobs) {
    const id = String(opts.jobIdOf(job) ?? "").trim();
    if (!id || seenIds.has(id)) continue;
    seenIds.add(id);
    if (rawJobs.length >= ctx.maxJobs) {
      maxJobsHit = true;
      break;
    }
    rawJobs.push(job);
  }

  return {
    provider: board.provider,
    boardId: board.boardId,
    rawJobs,
    totalFound: jobs.length,
    pagesFetched: 1,
    partial: maxJobsHit,
    maxJobsHit,
    error: maxJobsHit ? "JOBS_CAP_HIT" : null,
  };
}