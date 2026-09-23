/**
 * Board discovery — incremental, cheap, deduped by (provider, boardId).
 *
 * Discovery sources, cheapest→costliest (costly ones are hooks for future
 * work, not implemented to run today):
 *   1. REGISTRY_SEED  — one-time seed from the legacy CompanySource[] registry
 *                       (converts verified ATS companies into CareerBoard rows).
 *   2. DB_SEED        — boards already in the registry (authoritative).
 *   3. MANUAL         — explicit `addCareerBoard()` (admin/CLI ingest surface).
 *   4. CAREERS_URL    — pure URL detection over career URLs already in Gohyred
 *                       (NO network; provider+boardId parsed by detect.ts).
 *   5. PROVIDER_INDEX — future: provider-side catalogs (none public today).
 *   6. SITEMAP        — future: board-sitemap probing (LAST resort lookup).
 *
 * Discovery never hits a board's live API — it only maintains the registry.
 * All upsert passes are bounded (BOARD_DISCOVERY_UPSERT_CAP).
 */

import { companies, type CompanySource } from "../../jobs/companySearchUrls";
import { getBoardIdentityKeys, upsertCareerBoard } from "./board-repo";
import type { BoardDiscoveryMethod, BoardSeedInput } from "./types";
import {
  BOARD_DISCOVERY_UPSERT_CAP,
  BOARD_REGISTRY_SCAN_CAP,
} from "./constants";
import { detectBoardFromUrl, type BoardUrlDetection } from "./providers/detect";
import {
  SUPPORTED_BOARD_PROVIDERS,
  isSupportedBoardProvider as registryIsSupported,
} from "./providers/registry";

export { SUPPORTED_BOARD_PROVIDERS };

export interface DiscoverySummary {
  added: number;
  skipped: number;
  total: number;
  scanned: number;
}

function identityKey(provider: string, boardId: string): string {
  return `${provider.toLowerCase()}:${boardId}`;
}

/**
 * Pure planner: converts the legacy registry's verified ATS companies into
 * board seeds, skipping any (provider, boardId) already registered.
 */
export function planRegistrySeed(
  registry: readonly Pick<CompanySource, "company" | "careersUrl" | "atsType" | "id" | "slug">[],
  existingKeys: ReadonlySet<string>
): BoardSeedInput[] {
  const seeds: BoardSeedInput[] = [];
  const seen = new Set<string>();

  for (const company of registry) {
    if (company.atsType === "unknown") continue; // no stable board identity
    const boardId = (company.slug || company.id || "").trim();
    const provider = (company.atsType || "").trim().toLowerCase();
    if (!boardId || !provider) continue;

    const key = identityKey(provider, boardId);
    if (existingKeys.has(key) || seen.has(key)) continue;

    seeds.push({
      provider,
      boardId,
      companyName: company.company,
      boardUrl: company.careersUrl || null,
      discoveryMethod: "REGISTRY_SEED",
    });
    seen.add(key);
  }
  return seeds;
}

/** Pure: seeds the registry once from the legacy CompanySource[] registry. */
export function planRegistrySeedFromMembers(
  registry: readonly Pick<CompanySource, "company" | "careersUrl" | "atsType" | "id" | "slug">[],
  existingKeys: ReadonlySet<string>
): { seeds: BoardSeedInput[]; added: number; skipped: number } {
  const seeds = planRegistrySeed(registry, existingKeys);
  return { seeds, added: seeds.length, skipped: registry.length - seeds.length };
}

/**
 * Pure planner for CAREERS_URL discovery: parses each URL through the shared
 * detector and returns board seeds (deduped, capped) that are not yet
 * registered. Works for BOTH supported providers (crawled next run) and
 * detect-but-unsupported ones (registered UNSUPPORTED, re-checked weekly by
 * the crawler gate). Never guesses an identity it cannot parse.
 */
export function planUrlDiscovery(
  urls: readonly (string | null | undefined)[],
  existingKeys: ReadonlySet<string>,
  cap: number = BOARD_DISCOVERY_UPSERT_CAP
): BoardSeedInput[] {
  const seeds: BoardSeedInput[] = [];
  const seen = new Set<string>();
  let added = 0;

  for (const raw of urls) {
    if (added >= cap) break;
    const detection: BoardUrlDetection | null = detectBoardFromUrl(raw);
    if (!detection) continue;
    const { provider, boardId } = detection;
    if (!provider || !boardId) continue;

    const key = identityKey(provider, boardId);
    if (existingKeys.has(key) || seen.has(key)) continue;

    seeds.push({
      provider,
      boardId,
      boardUrl: raw ?? null,
      discoveryMethod: "CAREERS_URL",
    });
    seen.add(key);
    added++;
  }
  return seeds;
}

/**
 * Persists the registry seed + CAREERS_URL discovery (both bounded upsert
 * passes; no live board API involved).
 */
export async function discoverCareerBoards(opts?: {
  careersUrls?: readonly (string | null | undefined)[];
  upsertCap?: number;
}): Promise<DiscoverySummary> {
  const existing = await getBoardIdentityKeys();
  const existingKeys = new Set(existing.map((e) => identityKey(e.provider, e.boardId)));
  const upsertCap = opts?.upsertCap ?? BOARD_DISCOVERY_UPSERT_CAP;

  let added = 0;
  let skipped = 0;

  const seeds = planRegistrySeed(companies, existingKeys);
  for (const seed of seeds.slice(0, upsertCap)) {
    try {
      await upsertCareerBoard(seed);
      added++;
    } catch (err: any) {
      console.warn(`[Board Discovery] Failed to register ${seed.provider}/${seed.boardId}: ${err?.message}`);
      skipped++;
    }
  }

  const urlSeeds = opts?.careersUrls
    ? planUrlDiscovery(opts.careersUrls, existingKeys, upsertCap)
    : [];
  for (const seed of urlSeeds) {
    try {
      await upsertCareerBoard(seed);
      added++;
    } catch (err: any) {
      console.warn(`[Board Discovery] Failed to register ${seed.provider}/${seed.boardId}: ${err?.message}`);
      skipped++;
    }
  }

  return {
    added,
    skipped,
    total: existing.length + added,
    scanned: Math.min(companies.length + existing.length, BOARD_REGISTRY_SCAN_CAP),
  };
}

/**
 * Public ingest surface for a board (future admin UI / CLI). Upserts by
 * (provider, boardId). This is how a board enters V2 WITHOUT a company name.
 */
export async function addCareerBoard(input: {
  provider: string;
  boardId: string;
  boardUrl?: string | null;
  companyName?: string | null;
  companyDomain?: string | null;
  discoveryMethod?: BoardDiscoveryMethod;
}): Promise<{ id: string; created: boolean }> {
  const provider = input.provider.trim().toLowerCase();
  const boardId = input.boardId.trim();
  if (!provider || !boardId) throw new Error("addCareerBoard requires provider + boardId");
  const existing = await getBoardIdentityKeys();
  const key = identityKey(provider, boardId);
  const created = !existing.some((e) => identityKey(e.provider, e.boardId) === key);
  const row = await upsertCareerBoard({
    provider,
    boardId,
    boardUrl: input.boardUrl ?? null,
    companyName: input.companyName ?? null,
    companyDomain: input.companyDomain ?? null,
    discoveryMethod: input.discoveryMethod ?? "MANUAL",
  });
  return { id: row.id, created };
}

/** True when this provider has an implemented V2 fetch driver (seedable set). */
export function isSupportedBoardProvider(provider: string): boolean {
  return registryIsSupported(provider);
}