/**
 * Shared-job data-access helpers used by:
 *   - app/shared-job/[shareId]/page.tsx  (legacy long-URL route)
 *   - app/j/[slug]/page.tsx              (short-URL route)
 *   - app/api/share-job/route.ts         (slug creation API)
 *
 * Centralising here eliminates the N×2 Prisma query duplication that existed
 * when generateMetadata and the page component each ran the same id→sourceId
 * fallback independently.
 */

import { prisma } from '@/lib/prisma';
import { cache } from 'react';

// ─── Lightweight field select ────────────────────────────────────────────────
// Only the fields actually rendered by SharedJobView. Keeping this trim cuts
// data transfer from the DB significantly on every share-page load.
export const SHARED_JOB_SELECT = {
  id: true,
  title: true,
  company: true,
  companyLogo: true,
  companyColor: true,
  location: true,
  locationType: true,
  experienceLevel: true,
  type: true,
  category: true,
  applyUrl: true,
  isRemote: true,
  isActive: true,
} as const;

export type SharedJobData = {
  id: string;
  title: string;
  company: string;
  companyLogo: string;
  companyColor: string;
  location: string | null;
  locationType: 'remote' | 'hybrid' | 'onsite';
  experienceLevel: 'entry' | 'mid' | 'senior' | 'lead' | 'executive';
  type: 'full_time' | 'part_time' | 'contract' | 'internship' | 'freelance';
  category: string;
  applyUrl: string | null;
  isRemote: boolean;
  isActive: boolean;
};

/**
 * Resolves a job by either its Prisma UUID primary key or its external sourceId.
 *
 * Uses React's `cache()` so that within a single RSC render pass (e.g. the
 * page component + generateMetadata both calling this with the same shareId)
 * Prisma is only hit once — not twice.
 *
 * Returns null when:
 *   - No job matches id or sourceId
 *   - The job exists but isActive = false
 */
export const getSharedJobByShareId = cache(async (
  shareId: string,
): Promise<SharedJobData | null> => {
  // 1. Try by DB primary key (fast: PK lookup)
  let job = await prisma.job.findUnique({
    where: { id: shareId },
    select: SHARED_JOB_SELECT,
  });

  // 2. Fallback: portal jobs shared via sourceId (indexed, still fast)
  if (!job) {
    job = await prisma.job.findFirst({
      where: { sourceId: shareId },
      orderBy: { createdAt: 'desc' },
      select: SHARED_JOB_SELECT,
    });
  }

  if (!job || !job.isActive) return null;
  return job as SharedJobData;
});

/**
 * Resolves a job from its short slug.
 * Looks up shared_job_links → gets jobId → fetches the job.
 * Returns null when slug doesn't exist or the linked job is inactive.
 */
export const getSharedJobBySlug = cache(async (
  slug: string,
): Promise<{ job: SharedJobData; jobId: string } | null> => {
  const link = await prisma.sharedJobLink.findUnique({
    where: { slug },
    select: { jobId: true },
  });

  if (!link) return null;

  const job = await prisma.job.findUnique({
    where: { id: link.jobId },
    select: SHARED_JOB_SELECT,
  });

  if (!job || !job.isActive) return null;
  return { job: job as SharedJobData, jobId: link.jobId };
});

// ─── URL-safe base-62 alphabet ───────────────────────────────────────────────
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
const SLUG_LENGTH = 6; // 62^6 ≈ 56 billion combinations — effectively collision-free

/**
 * Generates a cryptographically random 6-char base-62 slug.
 * Uses `crypto.getRandomValues` (available in Node 19+ / Edge runtime / browser).
 * Falls back to `Math.random` only if crypto is unavailable (never happens in prod).
 */
export function generateSlug(): string {
  const arr = new Uint8Array(SLUG_LENGTH);
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    crypto.getRandomValues(arr);
  } else {
    for (let i = 0; i < SLUG_LENGTH; i++) arr[i] = Math.floor(Math.random() * 256);
  }
  return Array.from(arr)
    .map((b) => ALPHABET[b % ALPHABET.length])
    .join('');
}

/**
 * Finds an existing slug for a jobId, or creates a new one.
 * Retries up to 5 times on the (astronomically unlikely) slug collision.
 *
 * Returns the slug string.
 */
export async function getOrCreateSlug(jobId: string): Promise<string> {
  // Return existing slug if one already exists for this job (most common path)
  const existing = await prisma.sharedJobLink.findFirst({
    where: { jobId },
    select: { slug: true },
    orderBy: { createdAt: 'asc' },
  });
  if (existing) return existing.slug;

  // Create a new slug, retrying on the rare collision
  for (let attempt = 0; attempt < 5; attempt++) {
    const slug = generateSlug();
    try {
      const created = await prisma.sharedJobLink.create({
        data: { id: crypto.randomUUID(), slug, jobId },
        select: { slug: true },
      });
      return created.slug;
    } catch (err: any) {
      // P2002 = unique constraint violation (slug collision) — retry
      if (err?.code === 'P2002') continue;
      throw err;
    }
  }
  throw new Error('Failed to generate a unique slug after 5 attempts');
}
