/**
 * Company Careers Crawler V2 — Workable board driver.
 *
 * Public board widget API returns the whole board in one call:
 *   GET https://apply.workable.com/api/v1/widget/accounts/{boardId}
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

export interface RawWorkableJob {
  title?: string;
  shortcode?: string;
  employment_type?: string;
  telecommuting?: boolean;
  department?: string;
  url?: string;
  shortlink?: string;
  application_url?: string;
  published_on?: string;
  created_at?: string;
  country?: string;
  city?: string;
  state?: string;
  [key: string]: unknown;
}

export async function fetchWorkableBoardJobs(
  board: BoardRowLike,
  ctx: BoardProviderContext
): Promise<BoardFetchResult> {
  const url = `https://apply.workable.com/api/v1/widget/accounts/${encodeURIComponent(board.boardId)}`;
  return fetchOneShotBoard(
    { board, ctx },
    {
      url,
      pluckJobs: (body) => {
        const jobs = (body as { jobs?: unknown } | null)?.jobs;
        return Array.isArray(jobs) ? (jobs as unknown[]) : null;
      },
      jobIdOf: (job: unknown) => String((job as RawWorkableJob)?.shortcode ?? ""),
      malformedHint: "expected { jobs: [...] }",
    }
  );
}

export function normalizeWorkableBoardJob(
  raw: RawWorkableJob,
  board: BoardForNormalize
): BoardJobWrite | null {
  if (!raw || !raw.title) return null;
  const title = String(raw.title).trim();
  const rawLoc = [raw.city, raw.state, raw.country].filter(Boolean).join(", ") || "Remote";
  const rawUrl = raw.application_url || raw.url || raw.shortlink || "";
  return buildBoardJobWrite(
    {
      provider: "workable",
      boardId: board.boardId,
      company: board.companyName ?? "",
      rawSourceJobId: raw.shortcode != null ? String(raw.shortcode) : "",
      title,
      rawLocation: rawLoc,
      applyUrl: rawUrl || null,
      description: null,
      postedAtRaw: raw.published_on ?? raw.created_at ?? null,
      department: raw.department ? String(raw.department) : null,
      jobTypeRaw: raw.employment_type ?? null,
      isRemoteHint: raw.telecommuting === true,
    },
    board
  );
}

export const workableDriver: BoardProviderDriver = {
  provider: "workable",
  contentSignalDateKeys: ["published_on", "created_at"],
  fetch: fetchWorkableBoardJobs,
  normalize: (raw, board) => normalizeWorkableBoardJob(raw as RawWorkableJob, board),
};