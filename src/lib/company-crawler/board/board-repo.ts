/**
 * Board registry repository — the only layer that touches `career_boards`.
 * All queries are index-backed and bounded (no full-table scans, no COUNT).
 */

import { prisma } from "../../prisma";
import { Prisma } from "@prisma/client";
import type { CareerBoardRow, BoardSeedInput } from "./types";
import { BOARD_REGISTRY_SCAN_CAP } from "./constants";

const BOARD_SELECT = {
  id: true,
  provider: true,
  boardId: true,
  boardUrl: true,
  companyName: true,
  companyDomain: true,
  discoveryMethod: true,
  providerMeta: true,
  firstDiscoveredAt: true,
  lastDiscoveredAt: true,
  lastAttemptedAt: true,
  lastSuccessfulCrawlAt: true,
  lastJobCount: true,
  lastContentSignal: true,
  nextEligibleCrawlAt: true,
  lastCrawlStatus: true,
  lastError: true,
  consecutiveFailures: true,
  isEnabled: true,
  createdAt: true,
  updatedAt: true,
} satisfies Prisma.CareerBoardSelect;

function toRow(row: Awaited<ReturnType<typeof prisma.careerBoard.findUnique>>): CareerBoardRow | null {
  if (!row) return null;
  return {
    id: row.id,
    provider: row.provider,
    boardId: row.boardId,
    boardUrl: row.boardUrl,
    companyName: row.companyName,
    companyDomain: row.companyDomain,
    discoveryMethod: row.discoveryMethod,
    providerMeta: row.providerMeta,
    firstDiscoveredAt: row.firstDiscoveredAt,
    lastDiscoveredAt: row.lastDiscoveredAt,
    lastAttemptedAt: row.lastAttemptedAt,
    lastSuccessfulCrawlAt: row.lastSuccessfulCrawlAt,
    lastJobCount: row.lastJobCount,
    lastContentSignal: row.lastContentSignal,
    nextEligibleCrawlAt: row.nextEligibleCrawlAt,
    lastCrawlStatus: row.lastCrawlStatus,
    lastError: row.lastError,
    consecutiveFailures: row.consecutiveFailures,
    isEnabled: row.isEnabled,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export async function getCareerBoard(provider: string, boardId: string): Promise<CareerBoardRow | null> {
  const row = await prisma.careerBoard.findUnique({
    where: { provider_boardId: { provider, boardId } },
    select: BOARD_SELECT,
  });
  return toRow(row);
}

export async function upsertCareerBoard(seed: BoardSeedInput): Promise<CareerBoardRow> {
  const now = new Date();
  const row = await prisma.careerBoard.upsert({
    where: { provider_boardId: { provider: seed.provider, boardId: seed.boardId } },
    update: {
      ...(seed.boardUrl ? { boardUrl: seed.boardUrl } : {}),
      ...(seed.companyName ? { companyName: seed.companyName } : {}),
      ...(seed.companyDomain ? { companyDomain: seed.companyDomain } : {}),
      ...(seed.discoveryMethod ? { discoveryMethod: seed.discoveryMethod } : {}),
      lastDiscoveredAt: now,
    },
    create: {
      provider: seed.provider,
      boardId: seed.boardId,
      boardUrl: seed.boardUrl ?? null,
      companyName: seed.companyName ?? null,
      companyDomain: seed.companyDomain ?? null,
      discoveryMethod: seed.discoveryMethod ?? "MANUAL",
      firstDiscoveredAt: now,
      lastDiscoveredAt: now,
    },
    select: BOARD_SELECT,
  });
  return toRow(row)!;
}

/** All (provider, boardId) pairs currently registered — bounded. */
export async function getBoardIdentityKeys(): Promise<{ provider: string; boardId: string }[]> {
  const rows = await prisma.careerBoard.findMany({
    select: { provider: true, boardId: true },
    take: BOARD_REGISTRY_SCAN_CAP,
  });
  return rows;
}

/** Enabled boards due for a crawl, oldest-crawled first. Bounded by cap. */
export async function getCareerBoardsForCrawl(now: Date, cap: number): Promise<CareerBoardRow[]> {
  const rows = await prisma.careerBoard.findMany({
    where: {
      isEnabled: true,
      OR: [{ nextEligibleCrawlAt: null }, { nextEligibleCrawlAt: { lte: now } }],
    },
    orderBy: [{ lastSuccessfulCrawlAt: "asc" }, { consecutiveFailures: "asc" }],
    take: cap,
    select: BOARD_SELECT,
  });
  return rows.map((r) => toRow(r)!);
}

export interface BoardRunPatch {
  lastAttemptedAt: Date;
  lastSuccessfulCrawlAt?: Date | null;
  lastJobCount?: number;
  lastContentSignal?: string | null;
  nextEligibleCrawlAt: Date;
  lastCrawlStatus: string;
  lastError?: string | null;
  consecutiveFailures: number;
}

export async function updateCareerBoardAfterRun(id: string, patch: BoardRunPatch): Promise<void> {
  await prisma.careerBoard.update({
    where: { id },
    data: {
      lastAttemptedAt: patch.lastAttemptedAt,
      ...(patch.lastSuccessfulCrawlAt ? { lastSuccessfulCrawlAt: patch.lastSuccessfulCrawlAt } : {}),
      ...(patch.lastJobCount !== undefined ? { lastJobCount: patch.lastJobCount } : {}),
      ...(patch.lastContentSignal !== undefined ? { lastContentSignal: patch.lastContentSignal } : {}),
      nextEligibleCrawlAt: patch.nextEligibleCrawlAt,
      lastCrawlStatus: patch.lastCrawlStatus,
      ...(patch.lastError !== undefined ? { lastError: patch.lastError } : {}),
      consecutiveFailures: patch.consecutiveFailures,
    },
  });
}

/**
 * Non-destructive passivation of a permanently invalid board: flips
 * isEnabled=false and marks lastCrawlStatus=RETIRED so it is never attempted
 * again. The row is kept (so discovery cannot recreate it) and job rows are
 * untouched. Reversible via `addCareerBoard`/admin re-enable.
 */
export async function retireCareerBoard(id: string, reason: string | null): Promise<void> {
  await prisma.careerBoard.update({
    where: { id },
    data: {
      isEnabled: false,
      lastCrawlStatus: "RETIRED",
      ...(reason ? { lastError: `RETIRED: ${reason}` } : {}),
    },
  });
}

export interface BoardMetaPatch {
  companyName?: string | null;
  companyDomain?: string | null;
  providerMeta?: Prisma.InputJsonValue | null;
}

/** Enrichment-only board write (meta/company fallback). Never required. */
export async function updateCareerBoardMeta(id: string, patch: BoardMetaPatch): Promise<void> {
  await prisma.careerBoard.update({
    where: { id },
    data: {
      ...(patch.companyName !== undefined ? { companyName: patch.companyName } : {}),
      ...(patch.companyDomain !== undefined ? { companyDomain: patch.companyDomain } : {}),
      ...(patch.providerMeta !== undefined
        ? {
            providerMeta:
              patch.providerMeta === null
                ? Prisma.DbNull
                : (patch.providerMeta as Prisma.InputJsonValue),
          }
        : {}),
    },
  });
}