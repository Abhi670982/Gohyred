/**
 * Company Careers Crawler V2 — Breezy board driver.
 *
 * Public board JSON feed returns the whole board in one call:
 *   GET https://{boardId}.breezy.hr/json  → [ ... ]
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

export interface RawBreezyJob {
  id?: string;
  friendly_id?: string;
  name?: string;
  url?: string;
  published_date?: string;
  type?: { id?: string; name?: string };
  location?: {
    city?: string;
    state?: { name?: string; code?: string };
    country?: { name?: string; code?: string };
    name?: string;
    is_remote?: boolean;
  };
  department?: string;
  [key: string]: unknown;
}

export async function fetchBreezyBoardJobs(
  board: BoardRowLike,
  ctx: BoardProviderContext
): Promise<BoardFetchResult> {
  const url = `https://${encodeURIComponent(board.boardId)}.breezy.hr/json`;
  return fetchOneShotBoard(
    { board, ctx },
    {
      url,
      pluckJobs: (body) => (Array.isArray(body) ? (body as unknown[]) : null),
      jobIdOf: (job: unknown) =>
        String((job as RawBreezyJob)?.id ?? (job as RawBreezyJob)?.friendly_id ?? ""),
      malformedHint: "expected a JSON array",
    }
  );
}

export function normalizeBreezyBoardJob(
  raw: RawBreezyJob,
  board: BoardForNormalize
): BoardJobWrite | null {
  if (!raw || !raw.name) return null;
  const title = String(raw.name).trim();
  const rawId = raw.id || raw.friendly_id || "";
  return buildBoardJobWrite(
    {
      provider: "breezy",
      boardId: board.boardId,
      company: board.companyName ?? "",
      rawSourceJobId: String(rawId),
      title,
      rawLocation: raw.location?.name || "Remote",
      applyUrl: raw.url ?? null,
      description: null,
      postedAtRaw: raw.published_date ?? null,
      department: raw.department ? String(raw.department) : null,
      jobTypeRaw: raw.type?.name ?? null,
      isRemoteHint: raw.location?.is_remote === true,
    },
    board
  );
}

export const breezyDriver: BoardProviderDriver = {
  provider: "breezy",
  contentSignalDateKeys: ["published_date"],
  fetch: fetchBreezyBoardJobs,
  normalize: (raw, board) => normalizeBreezyBoardJob(raw as RawBreezyJob, board),
};