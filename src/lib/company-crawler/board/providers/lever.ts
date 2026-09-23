/**
 * Company Careers Crawler V2 — Lever board driver.
 *
 * Public board API returns the WHOLE board in one call:
 *   GET https://api.lever.co/v0/postings/{boardId}?mode=json  → [ ... ]
 * No pagination exists, so a single successful response is a FULL board.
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

export interface RawLeverJob {
  id?: string;
  text?: string;
  categories?: {
    location?: string;
    team?: string;
    commitment?: string;
  };
  hostedUrl?: string;
  createdAt?: number | string;
  updatedAt?: number | string;
  descriptionPlain?: string;
  [key: string]: unknown;
}

export async function fetchLeverBoardJobs(
  board: BoardRowLike,
  ctx: BoardProviderContext
): Promise<BoardFetchResult> {
  const url = `https://api.lever.co/v0/postings/${encodeURIComponent(board.boardId)}?mode=json`;
  return fetchOneShotBoard(
    { board, ctx },
    {
      url,
      pluckJobs: (body) => (Array.isArray(body) ? (body as unknown[]) : null),
      jobIdOf: (job: unknown) => String((job as RawLeverJob)?.id ?? ""),
      malformedHint: "expected a JSON array",
    }
  );
}

export function normalizeLeverBoardJob(
  raw: RawLeverJob,
  board: BoardForNormalize
): BoardJobWrite | null {
  if (!raw || !raw.text) return null;
  const title = String(raw.text).trim();
  const rawLoc = raw.categories?.location || "Remote";
  return buildBoardJobWrite(
    {
      provider: "lever",
      boardId: board.boardId,
      company: board.companyName ?? "",
      rawSourceJobId: raw.id != null ? String(raw.id) : "",
      title,
      rawLocation: rawLoc,
      applyUrl: raw.hostedUrl ?? null,
      description: raw.descriptionPlain ?? null,
      postedAtRaw: raw.createdAt ?? raw.updatedAt ?? null,
      department: raw.categories?.team ?? null,
      jobTypeRaw: raw.categories?.commitment ?? null,
    },
    board
  );
}

export const leverDriver: BoardProviderDriver = {
  provider: "lever",
  contentSignalDateKeys: ["updatedAt", "createdAt"],
  fetch: fetchLeverBoardJobs,
  normalize: (raw, board) => normalizeLeverBoardJob(raw as RawLeverJob, board),
};