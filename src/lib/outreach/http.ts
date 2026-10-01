/**
 * Shared response helper for listing endpoints.
 *
 * Kept in its own module so `/api/jobs` and `/api/portal-jobs` apply the
 * outreach flag identically — a divergence between the two card renderers is
 * exactly how an "Email" icon ends up showing on one page and not the other.
 *
 * Contract, in order of importance:
 *  1. ONE bounded query per response, over the DISTINCT company names present.
 *  2. No address ever enters a cached listing payload — only a boolean.
 *  3. Never throws. A failure degrades to `false` on every row rather than
 *     failing the listing.
 */

import { attachAvailabilityToJobs } from "./availability";

export async function withOutreachAvailability<T extends { company?: string | null }>(
  rows: Array<T | null>,
): Promise<Array<T & { hasOutreachEmail: boolean } | null>> {
  if (!Array.isArray(rows) || rows.length === 0) {
    return (rows ?? []) as Array<T & { hasOutreachEmail: boolean } | null>;
  }
  try {
    // mappers in these routes can emit null for a malformed row; the availability
    // layer handles null entries, so they pass through untouched.
    return (await attachAvailabilityToJobs(
      rows as Array<T & { company?: string | null }>,
    )) as Array<T & { hasOutreachEmail: boolean } | null>;
  } catch (err) {
    console.warn(
      `[outreach] availability attach failed: ${err instanceof Error ? err.message : String(err)}`,
    );
    return rows.map((row) => (row ? { ...row, hasOutreachEmail: false } : row));
  }
}
