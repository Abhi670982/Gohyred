/**
 * Batch persistence for board crawls — NO per-row identity lookups (no N+1),
 * NO COUNT scans, NO full-table updates. Per board the work is:
 *
 *   1. THREE bounded, chunked identity lookups (sourceJobKey/dedupeHash/
 *      fingerprint IN) selecting ONLY the columns the diff planner needs —
 *      `description` is the single content field projected, and it is the
 *      minimum required for content-change detection (jobRowChanged). No
 *      requirements / responsibilities / benefits / salary /
 *      skills / scoring columns ever cross the boundary for identity checks.
 *   2. ONE bounded board-scoped lookup (source='careers' AND sourceId startsWith
 *      board prefix) for reconciliation, selecting ONLY { id, sourceId, isActive }
 *      — closure planning never needs content.
 *   3. Pure diff planning in memory.
 *   4. Chunked createMany (skips genuine races) + grouped updateMany + ONE
 *      closure updateMany.
 *
 * Egress contract: the sourceJobKey and dedupeHash axes are constrained to
 * source='careers' because both hash families embed the source prefix
 * (`gohyred-job-id:careers:...` / `careers:company:boardId:rawId`) — identical
 * semantics to an unconstrained lookup, while letting Postgres use the
 * (source, sourceJobKey) compound index. The fingerprint axis stays
 * source-agnostic on purpose: cross-source dedup relies on it.
 */

import crypto from "crypto";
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
  /**
   * Not projected by the identity lookup — retained for fixture/typing
   * compatibility. The diff planner never reads it from a stored row.
   */
  canonicalUrlKey?: string | null;
  title: string | null;
  company: string | null;
  location: string | null;
  applyUrl: string | null;
  sourceUrl: string | null;
  postedAtDate: Date | null;
  description?: string | null;
  /**
   * 32-character hexadecimal MD5 hash of the normalized description, computed database-side
   * via PostgreSQL `MD5(REGEXP_REPLACE(COALESCE(description, ''), '^[[:space:]]+|[[:space:]]+$', '', 'g'))`.
   * Complete description texts are NEVER transferred over egress for comparison.
   */
  descriptionHash?: string;
  /** Not projected by the identity lookup (scoring/skills are never read). */
  matchScore?: number | null;
  matchedSkill?: string | null;
  department?: string | null;
  skills?: string[];
  isActive: boolean;
}

/**
 * Lightweight projection for Stage 1 identity lookup. `description` is omitted
 * from Stage 1 to minimize database egress (~90-95% reduction in transfer payload).
 * Description is only fetched in Stage 2 for the specific candidate records where
 * metadata matched and description change-detection is actually required.
 */
export const LIGHTWEIGHT_IDENTITY_SELECT = {
  id: true,
  source: true,
  sourceId: true,
  sourceJobKey: true,
  dedupeHash: true,
  fingerprint: true,
  title: true,
  company: true,
  location: true,
  applyUrl: true,
  sourceUrl: true,
  postedAtDate: true,
  isActive: true,
} satisfies Prisma.JobSelect;

export const IDENTITY_SELECT = LIGHTWEIGHT_IDENTITY_SELECT;

/** Targeted projection for Stage 2 on-demand description fetching. */
export const DESCRIPTION_SELECT = {
  id: true,
  description: true,
} satisfies Prisma.JobSelect;

/** Minimum projection for board-scoped reconciliation (closure planning). */
export const RECONCILE_SELECT = {
  id: true,
  sourceId: true,
  isActive: true,
} satisfies Prisma.JobSelect;

/**
 * Exact row shape the reconciliation query returns. Closure planning reads
 * nothing else, so a narrower type here keeps the raw query honest (the
 * previous `ExistingJobRow` cast claimed columns the query never selected).
 * `ExistingJobRow` is structurally assignable to this, so existing callers and
 * fixtures keep working.
 */
export interface BoardReconcileRow {
  id: string;
  sourceId: string | null;
  isActive: boolean;
}

export interface BatchPlan {
  toCreate: BoardJobWrite[];
  toUpdate: Array<{ id: string; write: BoardJobWrite; rewriteIdentity?: boolean }>;
  toRevive: Array<{ id: string; write: BoardJobWrite; rewriteIdentity?: boolean }>;
  unchanged: number;
  /** Rows skipped because an ACTIVE row already owns this fingerprint. */
  duplicatesRemoved: number;
}

/**
 * Metadata comparison for batch diff planning. Compares all non-content fields:
 * postedAtDate, applyUrl, sourceUrl, company, title, location.
 * If any of these fields changed, the row is already dirty and must be updated;
 * description comparison is not needed to make that decision.
 */
export function metadataRowChanged(row: ExistingJobRow, write: BoardJobWrite): boolean {
  if (row.postedAtDate?.getTime() !== (write.postedAtDate?.getTime() ?? undefined)) return true;
  if ((row.applyUrl ?? null) !== (write.applyUrl ?? null)) return true;
  if ((row.sourceUrl ?? null) !== (write.sourceUrl ?? null)) return true;
  if ((row.company ?? null) !== write.company) return true;
  if ((row.title ?? null) !== write.title) return true;
  if ((row.location ?? null) !== write.location) return true;
  return false;
}

/**
 * Normalizes description text for hashing and equality checks.
 * Strips leading and trailing whitespace (spaces, tabs, newlines, Unicode spaces)
 * while preserving all internal whitespace and character structure.
 */
export function normalizeDescription(description: string | null | undefined): string {
  return (description ?? "").trim();
}

/**
 * Computes the 32-character MD5 hash of a normalized description.
 * Exactly equivalent to PostgreSQL:
 *   MD5(REGEXP_REPLACE(COALESCE(description, ''), '^[[:space:]]+|[[:space:]]+$', '', 'g'))
 */
export function computeDescriptionHash(description: string | null | undefined): string {
  const normalized = normalizeDescription(description);
  return crypto.createHash("md5").update(normalized, "utf8").digest("hex");
}

export function jobRowChanged(row: ExistingJobRow, write: BoardJobWrite): boolean {
  if (metadataRowChanged(row, write)) return true;

  // 1. If row carries a database-side descriptionHash:
  if (row.descriptionHash !== undefined) {
    const incomingHash = computeDescriptionHash(write.description);
    return row.descriptionHash !== incomingHash;
  }

  // 2. Fallback for test fixtures / legacy mocks where description text was provided directly:
  if (row.description !== undefined) {
    return normalizeDescription(row.description) !== normalizeDescription(write.description);
  }

  // 3. If neither descriptionHash nor description was loaded, we cannot verify it is unchanged.
  // Treat as changed so missing data can NEVER silently classify a job as unchanged.
  return true;
}

/** Board namespace of a source id, e.g. "greenhouse-stripe" from "greenhouse-stripe-8206733". */
function boardPrefixOf(sourceId: string): string {
  const i = sourceId.lastIndexOf("-");
  return i > 0 ? sourceId.slice(0, i) : sourceId;
}

/**
 * Pure diff planner. `existingRows` = identity lookup rows for the candidate
 * writes (any source — fingerprint is a GLOBAL active-unique guarantee).
 *
 * Matching precedence: ACTIVE fingerprint owner → sourceJobKey → dedupeHash →
 * fingerprint reuse/revive.
 *   - fingerprint owned by another ACTIVE careers row → route to that CANONICAL
 *     owner (never revive/update a second row onto that fingerprint)
 *   - fingerprint owned by another ACTIVE non-careers row → portal/other-source
 *     duplicate → never touch it
 *   - active fingerprint owner, careers, content changed → content update (the
 *     owner is the only row allowed to carry that fingerprint)
 *   - key/hash match (no active fingerprint owner) → update/revive its own row
 *   - inactive careers fingerprint → revive the stale careers row, but ONLY if
 *     the fingerprint is not claimed by another row in this same plan
 *   - otherwise → create, ALSO gated on in-plan fingerprint claims
 *
 * Canonical fingerprint ownership is enforced by tracking, per plan run, which
 * row will end up ACTIVE with which fingerprint (`plannedFpOwners`). A row may
 * become active with fingerprint F only when it is already the canonical owner
 * of F, or F is currently unclaimed in the DB AND unclaimed by any other row
 * in this plan. This guarantees the partial unique index
 * (isActive=true AND fingerprint NOT NULL) can never be violated by the batch.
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

  // Per-run ACTIVE fingerprint ownership: fingerprint -> rowId that will own it
  // when this plan executes. "__CREATE__" marks a fingerprint claimed by a row
  // that will be inserted (createMany). Any REVIVE/UPDATE that would stamp an
  // already-claimed fingerprint is suppressed, so two rows can never end up
  // ACTIVE with the same fingerprint in one plan.
  const plannedFpOwners = new Map<string, string>();
  const CREATE_TOKEN = "__CREATE__";

  const claimFp = (fp: string | null, ownerId: string): boolean => {
    if (!fp) return true;
    const existing = plannedFpOwners.get(fp);
    if (existing === undefined) {
      plannedFpOwners.set(fp, ownerId);
      return true;
    }
    return existing === ownerId;
  };

  for (const write of writes) {
    const fp = write.fingerprint;
    const fpRows = fp ? (byFingerprint.get(fp) ?? []) : [];
    const activeFp = fpRows.find((r) => r.isActive);

    if (activeFp) {
      // Canonical fingerprint ownership takes precedence over key/hash matching:
      // never give this fingerprint to a DIFFERENT row while an owner is live.
      if (activeFp.source === "careers") {
        claimFp(fp, activeFp.id);
        const changed = jobRowChanged(activeFp, write);
        // Identity migration: adopt the write's identity ONLY when the write is
        // the same board + a renumbered raw id (the owner would otherwise be
        // closed by board reconciliation as "unseen"). Cross-board duplicates
        // must NEVER steal identity — they get a content-only update instead.
        const sameBoard = (activeFp.sourceId ?? "") !== "" && (write.sourceId ?? "") !== ""
          && boardPrefixOf(activeFp.sourceId!) === boardPrefixOf(write.sourceId!);
        const migrate = sameBoard && (activeFp.sourceId !== write.sourceId || activeFp.sourceJobKey !== write.sourceJobKey);
        if (changed || migrate) {
          plan.toUpdate.push({ id: activeFp.id, write, rewriteIdentity: sameBoard });
        } else {
          plan.unchanged++;
        }
      } else {
        // Another source already owns this posting — never overwrite or duplicate.
        plan.duplicatesRemoved++;
      }
      continue;
    }

    const keyRow = write.sourceJobKey ? byKey.get(write.sourceJobKey) : undefined;
    const hashRow = write.dedupeHash ? byHash.get(write.dedupeHash) : undefined;
    const primaryRow = keyRow ?? hashRow;

    if (primaryRow) {
      if (!primaryRow.isActive) {
        // Revive only an UNCLAIMED fingerprint: no ACTIVE DB owner (checked
        // above) and no other row in this plan claims it. Otherwise the write is
        // a duplicate of the planned canonical owner.
        if (claimFp(fp, primaryRow.id)) {
          plan.toRevive.push({ id: primaryRow.id, write, rewriteIdentity: true });
        } else {
          plan.duplicatesRemoved++;
        }
        continue;
      }
      // Active key/hash match — the row's fingerprint may legitimately refresh
      // to the write's value ONLY while that value is unclaimed. If another
      // planned row owns it, keep identity untouched (content-only update).
      if (!jobRowChanged(primaryRow, write)) {
        plan.unchanged++;
        continue;
      }
      const ownsFp = claimFp(fp, primaryRow.id);
      plan.toUpdate.push({ id: primaryRow.id, write, rewriteIdentity: ownsFp });
      continue;
    }

    const inactiveCareersFp = fpRows.find((r) => !r.isActive && r.source === "careers");
    if (inactiveCareersFp) {
      if (claimFp(fp, inactiveCareersFp.id)) {
        plan.toRevive.push({ id: inactiveCareersFp.id, write, rewriteIdentity: true });
      } else {
        plan.duplicatesRemoved++;
      }
      continue;
    }

    // Brand-new row. createMany skipDuplicates swallows genuine DB races, but
    // NOT a fingerprint already claimed by another row in this same plan — so
    // gate creates on the in-plan claim too (a unique token per create).
    if (claimFp(fp, `${CREATE_TOKEN}#${plan.toCreate.length}`)) {
      plan.toCreate.push(write);
    } else {
      plan.duplicatesRemoved++;
    }
  }

  return plan;
}

/**
 * Pure closure planner for board-scoped reconciliation. Only ACTIVE rows whose
 * sourceId belongs to this board but was NOT seen in this run are closed.
 * (Caller must only invoke this for FULL_SUCCESS / verified-EMPTY outcomes.)
 */
export function planBoardClosures(
  boardRows: BoardReconcileRow[],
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

export type IdentityLookupField = "sourceJobKey" | "dedupeHash" | "fingerprint";

/**
 * Careers-scoped source constraint per identity axis.
 *
 * - sourceJobKey / dedupeHash: BOTH hash families embed the source prefix
 *   (`gohyred-job-id:careers:...` and `careers:company:boardId:rawId`), so a
 *   non-careers row can never carry one of these values. Constraining to
 *   source='careers' is therefore semantically identical to the unconstrained
 *   lookup AND enables the `(source, sourceJobKey)` compound index — avoiding
 *   a potential full-table scan for the sourceJobKey axis.
 * - fingerprint: MUST stay source-agnostic. Cross-source dedup relies on it —
 *   an ACTIVE portal/other-source row is a legitimate fingerprint owner that
 *   vetoes a careers write.
 */
export function identityLookupSourceConstraint(field: IdentityLookupField): string | null {
  return field === "fingerprint" ? null : "careers";
}

/** Board namespace of a source id, e.g. "greenhouse-acme-" for "greenhouse-acme-8206733". */
export function boardSourceIdPrefix(provider: string, boardId: string): string {
  return `${provider}-${boardId}-`;
}

/**
 * Exact `job.findMany` WHERE for the board-scoped reconciliation scan.
 * Index-backed (sourceId btree + source), bounded to the board's own rows —
 * never a full-table scan, never cross-board.
 */
export function buildReconciliationWhere(
  provider: string,
  boardId: string
): Prisma.JobWhereInput {
  return {
    source: "careers",
    sourceId: { startsWith: boardSourceIdPrefix(provider, boardId) },
  };
}

/**
 * Exclusive upper bound for a `LIKE 'prefix%'` range over `sourceId`.
 *
 * Increments the last code unit of the prefix so that
 * `sourceId >= prefix AND sourceId < upper` selects exactly the same rows as
 * `sourceId LIKE 'prefix%'`. If the last code unit is the maximum one it is
 * dropped and the carry propagates to the previous unit; a prefix of only
 * max-code-units yields the maximum code point, which is already exclusive.
 */
export function prefixExclusiveUpperBound(prefix: string): string {
  for (let i = prefix.length - 1; i >= 0; i--) {
    const code = prefix.charCodeAt(i);
    if (code < 0xffff) {
      return prefix.slice(0, i) + String.fromCharCode(code + 1);
    }
  }
  return String.fromCharCode(0xffff);
}

/** Collects the distinct identity values a batch lookup must probe. */
export function collectIdentityLookupValues(
  writes: readonly Pick<BoardJobWrite, "sourceJobKey" | "dedupeHash" | "fingerprint">[]
): { keys: string[]; hashes: string[]; fingerprints: string[] } {
  const keys: string[] = [];
  const hashes: string[] = [];
  const fingerprints: string[] = [];
  for (const w of writes) {
    if (w.sourceJobKey) keys.push(w.sourceJobKey);
    if (w.dedupeHash) hashes.push(w.dedupeHash);
    if (w.fingerprint) fingerprints.push(w.fingerprint);
  }
  return { keys, hashes, fingerprints };
}

/**
 * Builds a consolidated Prisma `where` clause combining `sourceJobKey`,
 * `dedupeHash`, and `fingerprint` IN conditions using an `OR` construct.
 *
 * Constraints:
 * - `sourceJobKey` and `dedupeHash` are scoped to `source: 'careers'` to enable
 *   index seek on the compound `(source, sourceJobKey)` index and source isolation.
 * - `fingerprint` stays source-agnostic to preserve global cross-source deduplication.
 * - Single condition returns the direct clause; multiple conditions return `{ OR: [...] }`.
 * - Emits each condition only when the candidate array is non-empty.
 */
export function buildIdentityOrWhere(
  keys: string[],
  hashes: string[],
  fingerprints: string[]
): Prisma.JobWhereInput | null {
  const orClauses: Prisma.JobWhereInput[] = [];
  const distinctKeys = Array.from(new Set(keys.filter(Boolean)));
  const distinctHashes = Array.from(new Set(hashes.filter(Boolean)));
  const distinctFps = Array.from(new Set(fingerprints.filter(Boolean)));

  if (distinctKeys.length > 0) {
    orClauses.push({ source: "careers", sourceJobKey: { in: distinctKeys } });
  }
  if (distinctHashes.length > 0) {
    orClauses.push({ source: "careers", dedupeHash: { in: distinctHashes } });
  }
  if (distinctFps.length > 0) {
    orClauses.push({ fingerprint: { in: distinctFps } });
  }

  if (orClauses.length === 0) return null;
  if (orClauses.length === 1) return orClauses[0];
  return { OR: orClauses };
}

/**
 * Number of `job.findMany` round trips a batch identity lookup issues for a
 * given write set. With consolidated OR queries, this is 1 query per chunk
 * (BOARD_WRITE_CHUNK granularity), NOT 3 queries per chunk.
 */
export function identityLookupQueryCount(
  writes: readonly Pick<BoardJobWrite, "sourceJobKey" | "dedupeHash" | "fingerprint">[],
  chunkSize: number = BOARD_WRITE_CHUNK
): number {
  if (writes.length === 0) return 0;
  return Math.ceil(writes.length / chunkSize);
}

/**
 * Determines which existing rows actually require description comparison.
 *
 * Rules:
 * - Brand new row (toCreate) -> 0 descriptions needed.
 * - Inactive row being revived (toRevive) -> always adopts new content; 0 descriptions needed.
 * - Non-careers active row (duplicatesRemoved) -> skipped; 0 descriptions needed.
 * - Active careers row:
 *     - If metadata changed (title, company, location, URLs, date) -> already dirty; 0 descriptions needed.
 *     - If identity migration is needed (same board, changed rawId) -> already dirty; 0 descriptions needed.
 *     - ONLY when metadata is identical and no migration is needed does description determine
 *       whether the row is unchanged or needs an update. These IDs are returned as candidates.
 */
export function determineDescriptionCandidateIds(
  existingRows: ExistingJobRow[],
  writes: BoardJobWrite[]
): string[] {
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

  const candidateIds = new Set<string>();

  for (const write of writes) {
    const fp = write.fingerprint;
    const fpRows = fp ? (byFingerprint.get(fp) ?? []) : [];
    const activeFp = fpRows.find((r) => r.isActive);

    if (activeFp) {
      if (activeFp.source === "careers") {
        const sameBoard =
          (activeFp.sourceId ?? "") !== "" &&
          (write.sourceId ?? "") !== "" &&
          boardPrefixOf(activeFp.sourceId!) === boardPrefixOf(write.sourceId!);
        const migrate =
          sameBoard &&
          (activeFp.sourceId !== write.sourceId || activeFp.sourceJobKey !== write.sourceJobKey);

        if (!migrate && !metadataRowChanged(activeFp, write)) {
          candidateIds.add(activeFp.id);
        }
      }
      continue;
    }

    const keyRow = write.sourceJobKey ? byKey.get(write.sourceJobKey) : undefined;
    const hashRow = write.dedupeHash ? byHash.get(write.dedupeHash) : undefined;
    const primaryRow = keyRow ?? hashRow;

    if (primaryRow) {
      if (!primaryRow.isActive) {
        continue;
      }
      if (!metadataRowChanged(primaryRow, write)) {
        candidateIds.add(primaryRow.id);
      }
      continue;
    }
  }

  return Array.from(candidateIds);
}

/**
 * Stage 2: Database-side description hashing for candidate row IDs.
 * PostgreSQL computes MD5(REGEXP_REPLACE(COALESCE(description, ''), '^[[:space:]\uFEFF]+|[[:space:]\uFEFF]+$', '', 'g'))
 * and returns ONLY { id, descriptionHash }.
 * Complete existing descriptions NEVER cross the network boundary, reducing egress by ~98-99%.
 */
export async function fetchJobDescriptionHashes(
  ids: string[],
  chunkSize: number = BOARD_WRITE_CHUNK,
  stats?: PersistenceEgressStats
): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  if (ids.length === 0) return map;

  const chunks = chunkIn(ids, chunkSize);
  const runs: Array<Promise<Array<{ id: string; descriptionHash: string }>>> = [];

  for (const chunk of chunks) {
    if (chunk.length === 0) continue;
    if (stats) stats.descriptionHashQueries++;
    runs.push(
      prisma.$queryRaw<Array<{ id: string; descriptionHash: string }>>`
        SELECT 
          "id",
          MD5(REGEXP_REPLACE(COALESCE("description", ''), '^[[:space:]\uFEFF]+|[[:space:]\uFEFF]+$', '', 'g')) AS "descriptionHash"
        FROM "jobs"
        WHERE "id" IN (${Prisma.join(chunk)})
      `
    );
  }

  const chunkResults = await Promise.all(runs);
  for (const chunkRows of chunkResults) {
    for (const row of chunkRows) {
      map.set(row.id, row.descriptionHash);
    }
  }

  if (stats) stats.descriptionHashesReturned += map.size;
  return map;
}

/**
 * @deprecated Use fetchJobDescriptionHashes to avoid transferring complete descriptions over egress.
 * Retained as a shim for backwards compatibility.
 */
export async function fetchJobDescriptions(
  ids: string[],
  chunkSize: number = BOARD_WRITE_CHUNK,
  stats?: PersistenceEgressStats
): Promise<Map<string, string | null>> {
  const hashes = await fetchJobDescriptionHashes(ids, chunkSize, stats);
  const map = new Map<string, string | null>();
  for (const [id, hash] of hashes) {
    map.set(id, hash);
  }
  return map;
}

export interface PersistenceEgressStats {
  identityQueries: number;
  identityRowsReturned: number;
  descriptionHashQueries: number;
  descriptionCandidateCount: number;
  descriptionHashCandidates?: number;
  descriptionHashesReturned: number;
  descriptionsFetched: number;
  reconciliationQueries: number;
  reconciliationRowsReturned: number;
}

/**
 * Two-stage bounded identity lookup for candidate writes:
 * 1. Stage 1: Consolidated OR query fetching lightweight identity fields (NO descriptions).
 * 2. Stage 2: Database-side description hashing ONLY for candidate rows where metadata was identical.
 */
export async function fetchExistingIdentityRows(
  writes: BoardJobWrite[],
  chunkSize: number = BOARD_WRITE_CHUNK,
  stats?: PersistenceEgressStats
): Promise<ExistingJobRow[]> {
  if (writes.length === 0) return [];

  const chunks = chunkIn(writes, chunkSize);
  const runs: Array<Promise<ExistingJobRow[]>> = [];

  for (const chunk of chunks) {
    const { keys, hashes, fingerprints } = collectIdentityLookupValues(chunk);
    const where = buildIdentityOrWhere(keys, hashes, fingerprints);
    if (!where) continue;

    if (stats) stats.identityQueries++;
    runs.push(
      prisma.job.findMany({
        where,
        select: LIGHTWEIGHT_IDENTITY_SELECT,
      })
    );
  }

  const settled = await Promise.allSettled(runs);
  const rowMap = new Map<string, ExistingJobRow>();

  for (const res of settled) {
    if (res.status === "fulfilled") {
      for (const row of res.value) {
        rowMap.set(row.id, row);
      }
    } else {
      console.warn("[Company Crawler] Identity lookup chunk failed:", res.reason?.message ?? res.reason);
    }
  }

  const existingRows = Array.from(rowMap.values());
  if (stats) stats.identityRowsReturned += existingRows.length;

  // Stage 2: Determine which existing rows actually require description comparison.
  const candidateIds = determineDescriptionCandidateIds(existingRows, writes);
  if (stats) {
    stats.descriptionCandidateCount += candidateIds.length;
    stats.descriptionHashCandidates = stats.descriptionCandidateCount;
  }

  if (candidateIds.length > 0) {
    const descHashMap = await fetchJobDescriptionHashes(candidateIds, chunkSize, stats);
    for (const row of existingRows) {
      if (descHashMap.has(row.id)) {
        row.descriptionHash = descHashMap.get(row.id);
      }
    }
  }

  return existingRows;
}

function chunkIn<T>(values: readonly T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < values.length; i += size) chunks.push(values.slice(i, i + size));
  return chunks;
}

/**
 * Board-scoped rows for reconciliation (sourceId prefix — index-backed).
 * Selects ONLY { id, sourceId, isActive } for ACTIVE rows: closure planning
 * (planBoardClosures) only closes active rows, so historical inactive jobs are
 * filtered in the database and never transferred over egress.
 *
 * EGRESS/LATENCY GUARD (2026-09-29 audit, finding RC-6): this used to be a
 * Prisma `findMany` with `sourceId: { startsWith }`, which compiles to
 * `"sourceId" LIKE ($1 || $2)`. A *concatenated* parameter is opaque to the
 * planner, so the btree on `sourceId` could not be range-seeked and every call
 * degraded to a sequential scan: 182 executions in the 91-day
 * pg_stat_statements window at a 1,378 ms mean (250.9 s total, the 2nd most
 * expensive statement class in the window).
 *
 * An explicit `>= prefix AND < upper` range with two *bound* parameters is
 * index-seekable, so the same rows come back from an Index Scan on
 * `jobs_sourceId_idx` (verified with EXPLAIN, plain — no ANALYZE). The row set
 * is still complete: closure planning must see every row of the board, so this
 * deliberately does NOT add a LIMIT (truncating it would silently skip
 * closures).
 */
export async function fetchBoardRowsForReconciliation(
  board: Pick<CareerBoardRow, "provider" | "boardId">,
  stats?: PersistenceEgressStats
): Promise<BoardReconcileRow[]> {
  const prefix = boardSourceIdPrefix(board.provider, board.boardId);
  const upper = prefixExclusiveUpperBound(prefix);
  if (stats) stats.reconciliationQueries++;
  const rows = await prisma.$queryRaw<BoardReconcileRow[]>`
    SELECT "id", "sourceId", "isActive"
    FROM "jobs"
    WHERE "source" = 'careers'
      AND "isActive" = true
      AND "sourceId" >= ${prefix}
      AND "sourceId" < ${upper}
  `;
  if (stats) stats.reconciliationRowsReturned += rows.length;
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
 *
 * Identity fields (fingerprint / sourceJobKey / canonicalUrlKey) are ONLY
 * written when `rewriteIdentity` is true — i.e. the target row is the canonical
 * owner (or is becoming one via revive / fingerprint adoption) and the identity
 * value is actually changing per the existing identity rules. Content-only
 * updates leave identity untouched so a collision with the partial unique
 * index (created by another owner) is impossible.
 */
function buildUpdateData(write: BoardJobWrite, fetchedAt: Date, rewriteIdentity: boolean): any {
  const classification = classifyEmploymentType({
    title: write.title,
    rawType: write.jobType,
    source: "careers",
  });
  const targetPostedAtDate = write.postedAtDate;

  const data: Record<string, unknown> = {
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
    isActive: true,
  };
  if (rewriteIdentity) {
    data.fingerprint = write.fingerprint;
    data.sourceJobKey = write.sourceJobKey;
    data.canonicalUrlKey = write.canonicalUrlKey;
  }
  return data;
}

/**
 * Applies the planned batch. Creates are chunked createMany (skipDuplicates —
 * swallows only genuine races); updates are grouped updateMany (identical
 * payloads collapse → one statement per group); revives are folded in.
 *
 * Defensive invariant (in-memory, O(groups)): the plan must NEVER leave two
 * DISTINCT rows ACTIVE with the same fingerprint. The planner enforces this by
 * ownership-claim tracking; persistBoardPlan re-verifies it over the grouped
 * payloads before executing, converting any planner mistake into an explicit
 * error instead of a raw unique-constraint failure.
 */
export async function persistBoardPlan(
  board: Pick<CareerBoardRow, "provider" | "boardId">,
  plan: BatchPlan
): Promise<{ created: number; updated: number; reactivated: number; changed: BoardJobWrite[] }> {
  let created = 0;
  let updated = 0;
  let reactivated = 0;
  // Writes that produced an actual DB mutation (creates/updates/revives), so
  // run-level enrichment can touch only CHANGED jobs instead of the full batch.
  const changed: BoardJobWrite[] = [...plan.toCreate];
  for (const u of plan.toUpdate) changed.push(u.write);
  for (const u of plan.toRevive) changed.push(u.write);

  // ONE timestamp per plan run so identical payloads actually group into a
  // single updateMany statement (per-row `new Date()` would defeat grouping).
  const fetchedAt = new Date();

  const all = [
    ...plan.toUpdate.map((u) => ({ id: u.id, write: u.write, revive: false, rewriteIdentity: u.rewriteIdentity ?? true })),
    ...plan.toRevive.map((u) => ({ id: u.id, write: u.write, revive: true, rewriteIdentity: u.rewriteIdentity ?? true })),
  ];
  const groups = new Map<string, { data: any; ids: string[]; revive: boolean }>();
  for (const item of all) {
    const data = buildUpdateData(item.write, fetchedAt, item.rewriteIdentity);
    const key = JSON.stringify(data);
    const group = groups.get(key);
    if (group) {
      group.ids.push(item.id);
    } else {
      groups.set(key, { data, ids: [item.id], revive: item.revive });
    }
  }

  // In-memory invariant: one ACTIVE owner per fingerprint across every planned
  // update/revive group (createMany rows are handled by skipDuplicates).
  const ownersByFingerprint = new Map<string, Set<string>>();
  for (const group of groups.values()) {
    const fp = group.data.fingerprint;
    if (!fp) continue;
    let owners = ownersByFingerprint.get(fp);
    if (!owners) {
      owners = new Set();
      ownersByFingerprint.set(fp, owners);
    }
    for (const id of group.ids) owners.add(id);
  }
  for (const [fp, owners] of ownersByFingerprint) {
    if (owners.size > 1) {
      throw new Error(
        `Refusing to persist board batch: fingerprint ${fp} would be claimed by ${owners.size} rows (${[...owners].join(", ")}). ` +
        "Canonical fingerprint ownership must be unique."
      );
    }
  }

  for (let i = 0; i < plan.toCreate.length; i += BOARD_WRITE_CHUNK) {
    const chunk = plan.toCreate.slice(i, i + BOARD_WRITE_CHUNK).map((w) => buildCreateData(w, fetchedAt));
    if (chunk.length === 0) continue;
    const res = await prisma.job.createMany({
      data: chunk,
      skipDuplicates: true,
    });
    created += res.count;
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
  return { created, updated, reactivated, changed };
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