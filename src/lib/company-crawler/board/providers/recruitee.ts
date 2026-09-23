/**
 * Company Careers Crawler V2 — Recruitee board driver.
 *
 * Public board API returns the whole board in one call:
 *   GET https://{boardId}.recruitee.com/api/offers  → { offers: [...] }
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

export interface RawRecruiteeJob {
  id?: number | string;
  title?: string;
  location?: string;
  city?: string;
  country_code?: string;
  careers_url?: string;
  careers_apply_url?: string;
  published_at?: string;
  created_at?: string;
  employment_type_code?: string;
  department?: string;
  description?: string;
  [key: string]: unknown;
}

export async function fetchRecruiteeBoardJobs(
  board: BoardRowLike,
  ctx: BoardProviderContext
): Promise<BoardFetchResult> {
  const url = `https://${encodeURIComponent(board.boardId)}.recruitee.com/api/offers`;
  return fetchOneShotBoard(
    { board, ctx },
    {
      url,
      pluckJobs: (body) => {
        const offers = (body as { offers?: unknown } | null)?.offers;
        return Array.isArray(offers) ? (offers as unknown[]) : null;
      },
      jobIdOf: (job: unknown) => String((job as RawRecruiteeJob)?.id ?? ""),
      malformedHint: "expected { offers: [...] }",
    }
  );
}

export function normalizeRecruiteeBoardJob(
  raw: RawRecruiteeJob,
  board: BoardForNormalize
): BoardJobWrite | null {
  if (!raw || !raw.title) return null;
  const title = String(raw.title).trim();
  const rawUrl = raw.careers_url || raw.careers_apply_url || "";
  return buildBoardJobWrite(
    {
      provider: "recruitee",
      boardId: board.boardId,
      company: board.companyName ?? "",
      rawSourceJobId: raw.id != null ? String(raw.id) : "",
      title,
      rawLocation: raw.location || raw.city || "Remote",
      applyUrl: rawUrl || null,
      description: raw.description ?? null,
      postedAtRaw: raw.published_at ?? raw.created_at ?? null,
      department: raw.department ?? null,
      jobTypeRaw: raw.employment_type_code ?? null,
    },
    board
  );
}

export const recruiteeDriver: BoardProviderDriver = {
  provider: "recruitee",
  contentSignalDateKeys: ["published_at", "created_at"],
  fetch: fetchRecruiteeBoardJobs,
  normalize: (raw, board) => normalizeRecruiteeBoardJob(raw as RawRecruiteeJob, board),
};