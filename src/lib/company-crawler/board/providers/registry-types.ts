/**
 * Company Careers Crawler V2 — provider driver contracts (shared types).
 *
 * A driver knows how to fetch and normalize ONE provider's jobs given only a
 * board identity (boardId + optional boardUrl/providerMeta). It never needs a
 * company list and never decides persistence/reconciliation.
 */

import type { BoardFetchResult, BoardJobWrite, CareerBoardRow } from "../types";
import type { RunCounters } from "./http";

/** Board projection a driver needs to work (never the full row). */
export type BoardRowLike = Pick<
  CareerBoardRow,
  "provider" | "boardId" | "companyName" | "companyDomain" | "boardUrl" | "providerMeta"
>;

export type BoardForNormalize = Pick<CareerBoardRow, "boardId" | "companyName"> & {
  boardUrl?: string | null;
};

/** Per-board fetch bounds handed to every driver by the orchestrator. */
export interface BoardProviderContext {
  maxJobs: number;
  pageSize: number;
  timeoutMs: number;
  maxResponseBytes?: number;
  retries?: number;
  counters?: RunCounters;
  /** Run-wide request budget shared by all boards via the counters. */
  maxRequests?: number;
}

export interface BoardProviderDriver {
  provider: string;
  /**
   * True when the driver must parse host/tenant/site from the board URL before
   * it can fetch (Workday). Boards without resolvable config surface as
   * UNSUPPORTED instead of being attempted blindly.
   */
  requiresBoardUrl?: boolean;
  /** Raw-job date fields used to build the board content-change signal. */
  contentSignalDateKeys: readonly string[];
  fetch(board: BoardRowLike, ctx: BoardProviderContext): Promise<BoardFetchResult>;
  normalize(raw: unknown, board: BoardForNormalize): BoardJobWrite | null;
}

export class UnsupportedProviderError extends Error {
  readonly provider: string;
  constructor(provider: string, detail?: string) {
    super(`UNSUPPORTED_PROVIDER:${provider}${detail ? ` ${detail}` : ""}`);
    this.name = "UnsupportedProviderError";
    this.provider = provider;
  }
}