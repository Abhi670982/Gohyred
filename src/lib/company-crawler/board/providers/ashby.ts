/**
 * Company Careers Crawler V2 — Ashby board driver.
 *
 * Public board API returns the whole board in one call:
 *   GET https://api.ashbyhq.com/posting-api/job-board/{boardId}
 *   → { jobs: [...] }
 */

import { fetchOneShotBoard } from "./one-shot";
import { buildBoardJobWrite } from "./identity";
import type { BoardFetchResult, BoardJobWrite } from "../types";
import type {
  BoardProviderContext,
  BoardProviderDriver,
  BoardRowLike,
  BoardForNormalize,
} from "./registry-types";

export interface RawAshbyJob {
  id?: string;
  title?: string;
  location?: string;
  jobUrl?: string;
  applyUrl?: string;
  publishedAt?: string;
  employmentType?: string;
  department?: string;
  descriptionPlain?: string;
  descriptionHtml?: string;
  [key: string]: unknown;
}

export async function fetchAshbyBoardJobs(
  board: BoardRowLike,
  ctx: BoardProviderContext
): Promise<BoardFetchResult> {
  const url = `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(board.boardId)}`;
  return fetchOneShotBoard(
    { board, ctx },
    {
      url,
      pluckJobs: (body) => {
        const jobs = (body as { jobs?: unknown } | null)?.jobs;
        return Array.isArray(jobs) ? (jobs as unknown[]) : null;
      },
      jobIdOf: (job: unknown) => String((job as RawAshbyJob)?.id ?? ""),
      malformedHint: "expected { jobs: [...] }",
    }
  );
}

export function normalizeAshbyBoardJob(
  raw: RawAshbyJob,
  board: BoardForNormalize
): BoardJobWrite | null {
  if (!raw || !raw.title) return null;
  const title = String(raw.title).trim();
  const rawUrl = raw.jobUrl || raw.applyUrl || "";
  return buildBoardJobWrite(
    {
      provider: "ashby",
      boardId: board.boardId,
      company: board.companyName ?? "",
      rawSourceJobId: raw.id != null ? String(raw.id) : "",
      title,
      rawLocation: raw.location || "Remote",
      applyUrl: rawUrl || null,
      description: raw.descriptionPlain ?? raw.descriptionHtml ?? null,
      descriptionHtml: raw.descriptionHtml ?? null,
      postedAtRaw: raw.publishedAt ?? null,
      department: raw.department ?? null,
      jobTypeRaw: raw.employmentType ?? null,
    },
    board
  );
}

export const ashbyDriver: BoardProviderDriver = {
  provider: "ashby",
  contentSignalDateKeys: ["publishedAt"],
  fetch: fetchAshbyBoardJobs,
  normalize: (raw, board) => normalizeAshbyBoardJob(raw as RawAshbyJob, board),
};