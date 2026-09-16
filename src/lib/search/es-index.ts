/**
 * Elasticsearch indexing: controlled bootstrap + narrow sync hooks.
 *
 * - `ensureJobsIndex()` creates the index with the production mapping if absent.
 * - `indexAllJobs()` bulk-indexes in bounded batches (cursor-based; never loads
 *   the whole table into memory) — for one-off/scripted bootstrap only.
 * - `syncJobsToIndex()` is the minimal write-path hook called at existing
 *   job-write boundaries (admin create/update). Fire-and-forget, never throws,
 *   no-ops when ES is disabled. Crawler architecture is untouched.
 *
 * Supabase remains the source of truth; this index is a derived search view.
 */

import { prisma } from "@/lib/prisma";
import { getEsClient, ES_INDEX, ES_ENABLED, trackedEsCall } from "./es-client";
import { JOBS_INDEX_MAPPING, jobToEsDoc } from "./es-mapping";

const BULK_BATCH_SIZE = 250; // bounded memory + bounded request size

/** Create the jobs index with the production mapping if it does not exist. */
export async function ensureJobsIndex(): Promise<{ created: boolean; exists: boolean }> {
  const client = getEsClient();
  if (!client) throw new Error("Elasticsearch not configured");

  const exists = await trackedEsCall("indices.exists", () =>
    client.indices.exists({ index: ES_INDEX })
  ) as unknown as boolean;

  if (exists) return { created: false, exists: true };

  await trackedEsCall("indices.create", () =>
    client.indices.create({
      index: ES_INDEX,
      settings: JOBS_INDEX_MAPPING.settings as never,
      mappings: JOBS_INDEX_MAPPING.mappings as never,
    })
  );
  return { created: true, exists: true };
}

/**
 * Bulk-index jobs in bounded batches using a cursor (id-keyed pagination).
 * Idempotent: re-indexing overwrites documents by id. Safe to re-run/resume.
 * Returns counts; stops safely on unexpected failure after reporting progress.
 */
export async function indexAllJobs(options?: {
  batchSize?: number;
  maxJobs?: number;
  onProgress?: (indexed: number, totalProcessed: number) => void;
}): Promise<{ indexed: number; failed: number; batches: number }> {
  const client = getEsClient();
  if (!client) throw new Error("Elasticsearch not configured");
  await ensureJobsIndex();

  const batchSize = Math.min(options?.batchSize ?? BULK_BATCH_SIZE, 500);
  const maxJobs = options?.maxJobs ?? Infinity;
  const onProgress = options?.onProgress;

  let cursor: { id: string } | undefined;
  let indexed = 0;
  let failed = 0;
  let batches = 0;

  while (indexed + failed < maxJobs) {
    const jobs = await prisma.job.findMany({
      select: {
        id: true, title: true, company: true, description: true, skills: true,
        location: true, city: true, country: true, locationType: true, isRemote: true,
        type: true, jobType: true, experienceLevel: true, department: true,
        category: true, source: true, sourceId: true, sourceCategory: true,
        postedAt: true, postedAtDate: true, expiresAt: true, isActive: true,
        salary: true, experience: true, featured: true, applyUrl: true,
        companyLogo: true, companyColor: true, matchScore: true,
      },
      where: cursor ? { id: { gt: cursor.id } } : undefined,
      orderBy: { id: "asc" },
      take: batchSize,
    });
    if (jobs.length === 0) break;
    cursor = { id: jobs[jobs.length - 1].id };

    const operations: unknown[] = [];
    for (const job of jobs) {
      operations.push({ index: { _index: ES_INDEX, _id: job.id } });
      operations.push(jobToEsDoc(job as unknown as Record<string, unknown>));
    }

    const resp = await trackedEsCall("bulk", () =>
      client.bulk({ operations: operations as never, refresh: false })
    ) as { errors: boolean; items: { index: { error?: unknown } }[] };

    if (resp.errors) {
      for (const item of resp.items) {
        if (item.index?.error) failed++;
        else indexed++;
      }
    } else {
      indexed += jobs.length;
    }
    batches++;
    onProgress?.(indexed, indexed + failed);
  }

  // One refresh at the end makes the whole bootstrap searchable in one shot.
  await trackedEsCall("indices.refresh", () => client.indices.refresh({ index: ES_INDEX }));
  return { indexed, failed, batches };
}

/**
 * Sync one or a few jobs (admin create/update/deactivate, manual corrections).
 * Fire-and-forget at call sites; awaits internally for testability.
 */
export async function syncJobsToIndex(jobIds: string[]): Promise<{ synced: number; deleted: number }> {
  if (!ES_ENABLED || jobIds.length === 0) return { synced: 0, deleted: 0 };
  const client = getEsClient();
  if (!client) return { synced: 0, deleted: 0 };

  const jobs = await prisma.job.findMany({
    where: { id: { in: jobIds } },
    select: {
      id: true, title: true, company: true, description: true, skills: true,
      location: true, city: true, country: true, locationType: true, isRemote: true,
      type: true, jobType: true, experienceLevel: true, department: true,
      category: true, source: true, sourceId: true, sourceCategory: true,
      postedAt: true, postedAtDate: true, expiresAt: true, isActive: true,
      salary: true, experience: true, featured: true, applyUrl: true,
      companyLogo: true, companyColor: true, matchScore: true,
    },
  });

  const found = new Set(jobs.map((j) => j.id));
  const operations: unknown[] = [];
  for (const job of jobs) {
    operations.push({ index: { _index: ES_INDEX, _id: job.id } });
    operations.push(jobToEsDoc(job as unknown as Record<string, unknown>));
  }
  // Jobs removed from the DB since the caller loaded them → delete from index.
  for (const id of jobIds) {
    if (!found.has(id)) operations.push({ delete: { _index: ES_INDEX, _id: id } });
  }
  if (operations.length === 0) return { synced: 0, deleted: 0 };

  try {
    const resp = await trackedEsCall("bulk.sync", () =>
      client.bulk({ operations: operations as never, refresh: false })
    ) as { errors: boolean; items: { index?: { error?: unknown }; delete?: { error?: unknown } }[] };

    let synced = 0;
    let deleted = 0;
    for (const item of resp.items) {
      if (item.index && !item.index.error) synced++;
      if (item.delete && !item.delete.error) deleted++;
    }
    return { synced, deleted };
  } catch {
    return { synced: 0, deleted: 0 }; // never break the write path on sync failure
  }
}

/** Deactivate a job document's searchability immediately (hard delete from index). */
export async function removeJobsFromIndex(jobIds: string[]): Promise<void> {
  if (!ES_ENABLED || jobIds.length === 0) return;
  const client = getEsClient();
  if (!client) return;
  try {
    await trackedEsCall("bulk.delete", () =>
      client.bulk({
        operations: jobIds.map((id) => ({ delete: { _index: ES_INDEX, _id: id } })) as never,
        refresh: false,
      })
    );
  } catch {
    // Index may briefly serve a deleted job until the next bootstrap/sync —
    // acceptable for a derived index; Supabase remains authoritative.
  }
}

/** Fire-and-forget wrapper for write-path hooks (never blocks/throws). */
export function syncJobsToIndexAsync(jobIds: string[]): void {
  void syncJobsToIndex(jobIds).catch(() => {});
}
