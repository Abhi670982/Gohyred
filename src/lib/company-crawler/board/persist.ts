/**
 * Batch persistence for board crawls — NO per-row identity lookups (no N+1),
 * NO COUNT scans, NO full-table updates. Per board the work is:
 *
 *   1. ONE bounded identity lookup (sourceJobKey/dedupeHash/fingerprint IN).
 *   2. ONE bounded board-scoped lookup (sourceId startsWith board prefix) for
 *      reconciliation.
 *   3. Pure diff planning in memory.
 *   4. Chunked createMany (skips genuine races) + grouped updateMany + ONE
 *      closure updateMany.
 */

import { Prisma, JobSourceCategory, JobType } from "@prisma/client";
import { prisma } from "../../prisma";
import { classifyEmploymentType } from "../../utils/classifyEmploymentType";
import { toRelativeTimeString } from "../../pipeline";
import { BOARD_WRITE_CHUNK } from "./constants";
import type { BoardJobWrite, CareerBoardRow } from "./types";

export interface ExistingJobRow {
  id: string;
  source: string | null;
  sourceId: string | null;
  sourceJobKey: string | null;
  dedupeHash: string | null;
  fingerprint: string | null;
  canonicalUrlKey: string | null;
  title: string | null;
  company: string | null;
  location: string | null;
  applyUrl: string | null;
  sourceUrl: string | null;
  postedAtDate: Date | null;
  description: string | null;
  matchScore: number | null;
  matchedSkill: string | null;
  department: string | null;
  skills: string[];
  isActive: boolean;
}

export interface BatchPlan {
  toCreate: BoardJobWrite[];
  toUpdate: Array<{ id: string; write: BoardJobWrite }>;
  toRevive: Array<{ id: string; write: BoardJobWrite }>;
  unchanged: number;
  /** Rows skipped because an ACTIVE row already owns this fingerprint. */
  duplicatesRemoved: number;
}

function jobRowChanged(row: ExistingJobRow, write: BoardJobWrite): boolean {
  if (row.postedAtDate?.getTime() !== (write.postedAtDate?.getTime() ?? undefined)) return true;
  if ((row.applyUrl ?? null) !== (write.applyUrl ?? null)) return true;
  if ((row.sourceUrl ?? null) !== (write.sourceUrl ?? null)) return true;
  if ((row.company ?? null) !== write.company) return true;
  if ((row.title ?? null) !== write.title) return true;
  if ((row.location ?? null) !== write.location) return true;
  if ((row.description ?? "") !== (write.description ?? "")) return true;
  return false;
}

/**
 * Pure diff planner. `existingRows` = identity lookup rows for the candidate
 * writes (any source — fingerprint is a GLOBAL active-unique guarantee).
 *
 * Matching precedence: sourceJobKey → dedupeHash → fingerprint.
 *   - key/hash match             → row belongs to a careers crawl of this job → update
 *   - fingerprint match, careers → cross-board careers duplicate → reuse ONE row
 *   - fingerprint match, other   → portal/other-source duplicate → never touch it
 *   - inactive careers fingerprint → revive the stale careers row
 *   - otherwise                  → create
 */
export function planBatchPersist(existingRows: ExistingJobRow[], writes: BoardJobWrite[]): BatchPlan {
  const byKey = new Map<string, ExistingJobRow>();
  const byHash = new Map<string, ExistingJobRow>();
  const byFingerprint = new Map<string, ExistingJobRow[]>();

  for (const row of existingRows) {
    if (row.sourceJobKey) byKey.set(row.sourceJobKey, row);
    if (row.dedupeHash) byHash.set(row.dedupeHash, row);
    if (row.fingerprint) {
      const list = byFingerprint.get(row.fingerprint) ?? [];
      list.push(row);
      byFingerprint.set(row.fingerprint, list);
    }
  }

  const plan: BatchPlan = {
    toCreate: [],
    toUpdate: [],
    toRevive: [],
    unchanged: 0,
    duplicatesRemoved: 0,
  };

  for (const write of writes) {
    const keyRow = write.sourceJobKey ? byKey.get(write.sourceJobKey) : undefined;
    const hashRow = write.dedupeHash ? byHash.get(write.dedupeHash) : undefined;
    const primaryRow = keyRow ?? hashRow;

    if (primaryRow) {
      if (!primaryRow.isActive) {
        plan.toRevive.push({ id: primaryRow.id, write });
        continue;
      }
      if (jobRowChanged(primaryRow, write)) {
        plan.toUpdate.push({ id: primaryRow.id, write });
      } else {
        plan.unchanged++;
      }
      continue;
    }

    const fpRows = write.fingerprint ? (byFingerprint.get(write.fingerprint) ?? []) : [];
    const activeFp = fpRows.find((r) => r.isActive);
    if (activeFp) {
      if (activeFp.source === "careers") {
        if (jobRowChanged(activeFp, write)) {
          plan.toUpdate.push({ id: activeFp.id, write });
        } else {
          plan.unchanged++;
        }
      } else {
        // Another source already owns this posting — never overwrite or duplicate.
        plan.duplicatesRemoved++;
      }
      continue;
    }

    const inactiveCareersFp = fpRows.find((r) => !r.isActive && r.source === "careers");
    if (inactiveCareersFp) {
      plan.toRevive.push({ id: inactiveCareersFp.id, write });
      continue;
    }

    plan.toCreate.push(write);
  }

  return plan;
}

/**
 * Pure closure planner for board-scoped reconciliation. Only ACTIVE rows whose
 * sourceId belongs to this board but was NOT seen in this run are closed.
 * (Caller must only invoke this for FULL_SUCCESS / verified-EMPTY outcomes.)
 */
export function planBoardClosures(
  boardRows: ExistingJobRow[],
  seenSourceIds: ReadonlySet<string>
): string[] {
  const ids: string[] = [];
  for (const row of boardRows) {
    if (!row.isActive) continue;
    if (!row.sourceId || seenSourceIds.has(row.sourceId)) continue;
    ids.push(row.id);
  }
  return ids;
}

/** Bounded identity lookup for candidate writes (chunked IN lists). */
export async function fetchExistingIdentityRows(
  writes: BoardJobWrite[],
  chunkSize: number = BOARD_WRITE_CHUNK
): Promise<ExistingJobRow[]> {
  const keys: string[] = [];
  const hashes: string[] = [];
  const fingerprints: string[] = [];
  for (const w of writes) {
    if (w.sourceJobKey) keys.push(w.sourceJobKey);
    if (w.dedupeHash) hashes.push(w.dedupeHash);
    if (w.fingerprint) fingerprints.push(w.fingerprint);
  }

  const select = {
    id: true,
    source: true,
    sourceId: true,
    sourceJobKey: true,
    dedupeHash: true,
    fingerprint: true,
    canonicalUrlKey: true,
    title: true,
    company: true,
    location: true,
    applyUrl: true,
    sourceUrl: true,
    postedAtDate: true,
    description: true,
    matchScore: true,
    matchedSkill: true,
    department: true,
    skills: true,
    isActive: true,
  } satisfies Prisma.JobSelect;

  const results: ExistingJobRow[] = [];
  const keyChunks = keys.length ? chunkIn(keys, chunkSize) : [];
  const hashChunks = hashes.length ? chunkIn(hashes, chunkSize) : [];
  const fpChunks = fingerprints.length ? chunkIn(fingerprints, chunkSize) : [];

  const runs: Array<Promise<ExistingJobRow[]>> = [];
  for (const chunk of keyChunks) runs.push(orQuery(chunk, "sourceJobKey", select));
  for (const chunk of hashChunks) runs.push(orQuery(chunk, "dedupeHash", select));
  for (const chunk of fpChunks) runs.push(orQuery(chunk, "fingerprint", select));
  const settled = await Promise.allSettled(runs);

  for (const res of settled) {
    if (res.status === "fulfilled") results.push(...res.value);
  }
  return results;
}

async function orQuery(
  values: string[],
  field: "sourceJobKey" | "dedupeHash" | "fingerprint",
  select: Prisma.JobSelect
): Promise<ExistingJobRow[]> {
  return prisma.job.findMany({
    where: { [field]: { in: values } },
    select,
  });
}

function chunkIn(values: string[], size: number): string[][] {
  const chunks: string[][] = [];
  for (let i = 0; i < values.length; i += size) chunks.push(values.slice(i, i + size));
  return chunks;
}

/** Board-scoped rows for reconciliation (sourceId prefix — index-backed). */
export async function fetchBoardRowsForReconciliation(
  board: Pick<CareerBoardRow, "provider" | "boardId">,
  chunkSize: number = BOARD_WRITE_CHUNK
): Promise<ExistingJobRow[]> {
  const prefix = `${board.provider}-${board.boardId}-`;
  const rows: ExistingJobRow[] = [];
  // Safe, bounded: sourceId has a btree index and we only use prefix matches.
  const found = await prisma.job.findMany({
    where: { source: "careers", sourceId: { startsWith: prefix } },
    select: {
      id: true,
      source: true,
      sourceId: true,
      sourceJobKey: true,
      dedupeHash: true,
      fingerprint: true,
      canonicalUrlKey: true,
      title: true,
      company: true,
      location: true,
      applyUrl: true,
      sourceUrl: true,
      postedAtDate: true,
      description: true,
      matchScore: true,
      matchedSkill: true,
      department: true,
      skills: true,
      isActive: true,
    },
  });
  rows.push(...found);
  void chunkSize;
  return rows;
}

function experienceString(level: string | null): string {
  if (level === "entry") return "Entry Level";
  if (level === "senior") return "Senior (5+ yrs)";
  if (level === "lead") return "Lead / Principal";
  return "Mid Level";
}

/** Prisma `type` enum from a standard jobType string. */
export function prismaTypeFor(jobType: string | null): JobType {
  if (jobType === "part-time") return JobType.part_time;
  if (jobType === "contract") return JobType.contract;
  if (jobType === "internship") return JobType.internship;
  if (jobType === "freelance") return JobType.freelance;
  return JobType.full_time;
}

function buildCreateData(write: BoardJobWrite, fetchedAt: Date): any {
  const classification = classifyEmploymentType({
    title: write.title,
    rawType: write.jobType,
    source: "careers",
  });

  return {
    title: write.title,
    company: write.company,
    normalizedCompany: write.company.toLowerCase().trim(),
    companyLogo: write.company.charAt(0),
    location: write.location || "Remote",
    locationType: write.isRemote ? "remote" : write.locationType,
    experience: experienceString(write.experienceLevel || "mid"),
    experienceLevel: write.experienceLevel || "mid",
    type: prismaTypeFor(write.jobType),
    jobType: classification.prismaJobType ?? write.jobType,
    skills: write.skills,
    // Content-neutral placeholder: board mode has no query keyword, so a true
    // candidate-suitability score is not computable. Use a MODERATE (not
    // HIGH-tier) fixed value and NEVER overwrite it on later updates.
    matchScore: 60,
    matchedSkill: write.skills?.[0] ?? null,
    postedAt: write.postedAtDate ? toRelativeTimeString(write.postedAtDate) : "Recently listed",
    postedAtDate: write.postedAtDate,
    description: write.description,
    descriptionHtml: write.descriptionHtml,
    source: "careers",
    sourceCategory: JobSourceCategory.COMPANY_CAREER,
    sourceProvider: String(write.sourceId.split("-")[0] || "GREENHOUSE").toUpperCase(),
    sourceId: write.sourceId,
    sourceUrl: write.sourceUrl,
    applyUrl: write.applyUrl,
    city: write.city,
    country: write.country,
    isRemote: write.isRemote,
    fetchedAt,
    dedupeHash: write.dedupeHash,
    fingerprint: write.fingerprint,
    sourceJobKey: write.sourceJobKey,
    canonicalUrlKey: write.canonicalUrlKey,
    department: write.department,
    category: write.category || "General",
    featured: write.featured,
    isActive: true,
  };
}

/**
 * Update payload — deliberately does NOT touch dedupeHash (global unique —
 * never overwrite a claimed identity) nor stored scoring fields (matchScore,
 * matchedSkill, department, category, featured) so a content-only refresh
 * never corrupts per-row scoring state.
 */
function buildUpdateData(write: BoardJobWrite, fetchedAt: Date): any {
  const classification = classifyEmploymentType({
    title: write.title,
    rawType: write.jobType,
    source: "careers",
  });
  const targetPostedAtDate = write.postedAtDate;

  return {
    title: write.title,
    company: write.company,
    normalizedCompany: write.company.toLowerCase().trim(),
    location: write.location || "Remote",
    locationType: write.isRemote ? "remote" : write.locationType,
    experience: experienceString(write.experienceLevel || "mid"),
    experienceLevel: write.experienceLevel || "mid",
    type: prismaTypeFor(write.jobType),
    jobType: classification.prismaJobType ?? write.jobType,
    skills: write.skills,
    postedAt: targetPostedAtDate ? toRelativeTimeString(targetPostedAtDate) : "Recently listed",
    postedAtDate: targetPostedAtDate,
    description: write.description,
    descriptionHtml: write.descriptionHtml,
    source: "careers",
    sourceCategory: JobSourceCategory.COMPANY_CAREER,
    sourceProvider: String(write.sourceId.split("-")[0] || "GREENHOUSE").toUpperCase(),
    sourceId: write.sourceId,
    sourceUrl: write.sourceUrl,
    applyUrl: write.applyUrl,
    city: write.city,
    country: write.country,
    isRemote: write.isRemote,
    fetchedAt,
    fingerprint: write.fingerprint,
    sourceJobKey: write.sourceJobKey,
    canonicalUrlKey: write.canonicalUrlKey,
    isActive: true,
  };
}

/**
 * Applies the planned batch. Creates are chunked createMany (skipDuplicates —
 * swallows only genuine races); updates are grouped updateMany (identical
 * payloads collapse → one statement per group); revives are folded in.
 */
export async function persistBoardPlan(
  board: Pick<CareerBoardRow, "provider" | "boardId">,
  plan: BatchPlan
): Promise<{ created: number; updated: number; reactivated: number }> {
  let created = 0;
  let updated = 0;
  let reactivated = 0;

  // ONE timestamp per plan run so identical payloads actually group into a
  // single updateMany statement (per-row `new Date()` would defeat grouping).
  const fetchedAt = new Date();

  for (let i = 0; i < plan.toCreate.length; i += BOARD_WRITE_CHUNK) {
    const chunk = plan.toCreate.slice(i, i + BOARD_WRITE_CHUNK).map((w) => buildCreateData(w, fetchedAt));
    if (chunk.length === 0) continue;
    const res = await prisma.job.createMany({
      data: chunk,
      skipDuplicates: true,
    });
    created += res.count;
  }

  const all = [
    ...plan.toUpdate.map((u) => ({ id: u.id, write: u.write, revive: false })),
    ...plan.toRevive.map((u) => ({ id: u.id, write: u.write, revive: true })),
  ];
  const groups = new Map<string, { data: any; ids: string[]; revive: boolean }>();
  for (const item of all) {
    const data = buildUpdateData(item.write, fetchedAt);
    const key = JSON.stringify(data);
    const group = groups.get(key);
    if (group) {
      group.ids.push(item.id);
    } else {
      groups.set(key, { data, ids: [item.id], revive: item.revive });
    }
  }

  for (const group of groups.values()) {
    for (let i = 0; i < group.ids.length; i += BOARD_WRITE_CHUNK) {
      const ids = group.ids.slice(i, i + BOARD_WRITE_CHUNK);
      const res = await prisma.job.updateMany({
        where: { id: { in: ids } },
        data: group.data,
      });
      updated += res.count;
      if (group.revive) reactivated += res.count;
    }
  }

  void board;
  return { created, updated, reactivated };
}

/** ONE closure updateMany for board-scoped reconciliation. */
export async function closeBoardRows(closeIds: string[]): Promise<number> {
  if (closeIds.length === 0) return 0;
  let closed = 0;
  for (let i = 0; i < closeIds.length; i += BOARD_WRITE_CHUNK) {
    const ids = closeIds.slice(i, i + BOARD_WRITE_CHUNK);
    const res = await prisma.job.updateMany({
      where: { id: { in: ids } },
      data: { isActive: false, expiresAt: new Date() },
    });
    closed += res.count;
  }
  return closed;
}

/** Lightweight bounded semaphore for update fan-out. */
export async function withConcurrentLimit<T>(
  items: readonly T[],
  limit: number,
  fn: (item: T, index: number) => Promise<unknown>
): Promise<void> {
  const cap = Math.max(1, limit);
  let cursor = 0;
  async function worker(): Promise<void> {
    for (;;) {
      const index = cursor++;
      if (index >= items.length) return;
      try {
        await fn(items[index], index);
      } catch {
        // callers are responsible for their own error handling
      }
    }
  }
  const workers = Array.from({ length: Math.min(cap, items.length) }, () => worker());
  await Promise.all(workers);
}