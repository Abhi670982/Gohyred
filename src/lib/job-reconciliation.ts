import { prisma } from "./prisma";

/**
 * Source reconciliation — detects jobs the source no longer lists.
 *
 * After a successful crawl that covered postings down to `crawlWindowStart`,
 * any ACTIVE job from that source with a STABLE identity (sourceJobKey) that
 * was posted inside the covered window but was NOT re-discovered in this run
 * is very likely closed/removed at the source. It is soft-deactivated
 * (isActive = false + expiresAt), so it disappears from all public listings
 * while the row stays for analytics.
 *
 * Guards against false closes:
 *   - Only runs when the run actually saw stable source job IDs.
 *   - Only touches jobs with a sourceJobKey (never hash/URL-only rows).
 *   - Only touches jobs posted inside the window the run actually covered.
 *   - Self-healing: if a job was closed by mistake and the source still has
 *     it, the next crawl that re-discovers it revives it (persist sets
 *     isActive = true).
 */
export async function reconcileSourceJobs(
  source: string,
  seenSourceJobKeys: Set<string>,
  crawlWindowStart: Date,
  runStartedAt?: Date
): Promise<number> {
  if (!seenSourceJobKeys || seenSourceJobKeys.size === 0) return 0;

  try {
    const now = new Date();

    const candidates = await prisma.job.findMany({
      where: {
        source,
        isActive: true,
        sourceJobKey: { not: null },
        postedAtDate: { gte: crawlWindowStart, lte: now },
      },
      select: { id: true, sourceJobKey: true },
    });

    const toClose = candidates.filter((j) => !seenSourceJobKeys.has(j.sourceJobKey as string));

    if (toClose.length === 0) return 0;

    const closed = await prisma.job.updateMany({
      where: { id: { in: toClose.map((j) => j.id) } },
      data: { isActive: false, expiresAt: new Date() },
    });

    if (closed.count > 0) {
      console.log(
        `[Reconciliation] ${source}: marked ${closed.count} job(s) inactive (no longer listed by source within crawled window).`
      );
    }
    return closed.count;
  } catch (err: any) {
    console.warn(`[Reconciliation] Failed for ${source}:`, err.message);
    return 0;
  } finally {
    void runStartedAt;
  }
}
