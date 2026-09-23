/**
 * Company Careers Crawler V2 — provider driver registry + dispatchers.
 *
 * The registry is the single place an ATS gets wired into V2. A driver exists
 * for every provider we can fetch; "supported" additionally gates the
 * auto-seeded set (Workday is implemented but ONLY fetchable when a board
 * already carries the required host/tenant/siteId — it is never seeded).
 */

import { greenhouseDriver } from "./greenhouse";
import { leverDriver } from "./lever";
import { ashbyDriver } from "./ashby";
import { smartRecruitersDriver } from "./smartrecruiters";
import { recruiteeDriver } from "./recruitee";
import { workableDriver } from "./workable";
import { breezyDriver } from "./breezy";
import { workdayDriver, resolveWorkdayCxs } from "./workday";
import type { BoardFetchResult, BoardJobWrite } from "../types";
import type {
  BoardForNormalize,
  BoardProviderContext,
  BoardProviderDriver,
  BoardRowLike,
} from "./registry-types";
import { UnsupportedProviderError } from "./registry-types";

/**
 * Providers with a public, fetchable V2 driver that discovery may SEED.
 * Workday is intentionally absent: its anonymous feed is per-URL opt-in, and
 * V2 must never guess a cxs config for a board that does not carry one.
 */
export const SUPPORTED_BOARD_PROVIDERS: readonly string[] = [
  "greenhouse",
  "lever",
  "ashby",
  "smartrecruiters",
  "recruitee",
  "workable",
  "breezy",
];

const DRIVERS: Record<string, BoardProviderDriver> = {
  greenhouse: greenhouseDriver,
  lever: leverDriver,
  ashby: ashbyDriver,
  smartrecruiters: smartRecruitersDriver,
  recruitee: recruiteeDriver,
  workable: workableDriver,
  breezy: breezyDriver,
  workday: workdayDriver,
};

export function normalizeProviderName(provider: string | null | undefined): string {
  return String(provider ?? "").trim().toLowerCase();
}

export function getBoardProviderDriver(provider: string): BoardProviderDriver | null {
  return DRIVERS[normalizeProviderName(provider)] ?? null;
}

/** True when any implemented driver exists (including Workday). */
export function isRegisteredBoardProvider(provider: string): boolean {
  return getBoardProviderDriver(provider) !== null;
}

/** True when discovery may auto-seed new boards of this provider. */
export function isSupportedBoardProvider(provider: string): boolean {
  return SUPPORTED_BOARD_PROVIDERS.includes(normalizeProviderName(provider));
}

/** True when a driver exists AND the board's identity is fetchable (Workday needs URL config). */
export function isBoardAttemptable(board: Pick<BoardRowLike, "provider" | "boardUrl" | "providerMeta">): boolean {
  const driver = getBoardProviderDriver(board.provider);
  if (!driver) return false;
  if (!driver.requiresBoardUrl) return true;
  return resolveWorkdayCxs(board) !== null;
}

export function contentSignalDateKeysFor(provider: string): readonly string[] {
  return getBoardProviderDriver(provider)?.contentSignalDateKeys ?? [];
}

/**
 * Fetches a board's raw jobs through its registered driver.
 * Throws `UnsupportedProviderError` when no driver / unresolvable config.
 */
export async function fetchBoardJobsForProvider(
  board: BoardRowLike,
  ctx: BoardProviderContext
): Promise<BoardFetchResult> {
  const provider = normalizeProviderName(board.provider);
  const driver = DRIVERS[provider];
  if (!driver) {
    throw new UnsupportedProviderError(provider, "no driver registered");
  }
  if (driver.requiresBoardUrl && !resolveWorkdayCxs(board)) {
    throw new UnsupportedProviderError(provider, "board URL missing host/tenant/siteId");
  }
  return driver.fetch(board, ctx);
}

/** Normalizes one raw job via the provider's registered driver. */
export function normalizeBoardJobForProvider(
  provider: string,
  raw: unknown,
  board: BoardForNormalize
): BoardJobWrite | null {
  const driver = DRIVERS[normalizeProviderName(provider)];
  if (!driver) return null;
  return driver.normalize(raw, board);
}