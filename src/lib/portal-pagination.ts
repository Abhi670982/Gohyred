/**
 * Keyset (cursor) pagination helpers for the Job Portals listing.
 *
 * The /api/portal-jobs route pages through `Job` rows ordered by
 * (postedAtDate DESC, id DESC). A cursor encodes the last row's
 * (postedAtDate.getTime(), id) and the next page continues strictly after it.
 *
 * Pure functions only — no Prisma, no Next.js imports — so they can be unit
 * tested without the route module (which pulls in Prisma/Clerk/Redis).
 */

// ─── Cursor codec ────────────────────────────────────────────────────────────

/** Decoded keyset cursor payload for the portals listing. */
export interface PortalCursor {
  /** postedAtDate.getTime() of the last row on the previous page. */
  t: number;
  /** id of the last row on the previous page. */
  i: string;
  /** True when the boundary row had no postedAtDate (null-date tail cursor). */
  n?: boolean;
}

/** Base64url-encode a cursor payload (URL-safe: no padding characters). */
export function encodePortalCursor(cursor: PortalCursor): string {
  return Buffer.from(JSON.stringify(cursor), "utf8").toString("base64url");
}

/**
 * Decode a keyset cursor. Returns null for absent/malformed cursors — callers
 * must treat null as "first page" (fail closed, never throw).
 */
export function decodePortalCursor(raw: string | null | undefined): PortalCursor | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(Buffer.from(raw, "base64url").toString("utf8"));
    if (
      parsed &&
      typeof parsed.t === "number" &&
      Number.isFinite(parsed.t) &&
      typeof parsed.i === "string" &&
      parsed.i.length > 0
    ) {
      return { t: parsed.t, i: parsed.i, n: parsed.n === true ? true : undefined };
    }
    return null;
  } catch {
    return null;
  }
}

// ─── Keyset WHERE clause ─────────────────────────────────────────────────────

/**
 * Build the continuation WHERE fragment for the portals keyset ordering
 * (postedAtDate DESC NULLS LAST, id DESC).
 *
 * The ordering uses `nulls: "last"`, so rows without postedAtDate sort AFTER
 * every dated row. A dated cursor admits everything strictly older PLUS the
 * NULL-date tail (it all sorts after the boundary). A boundary row without a
 * date admits ONLY the remaining NULL-date rows (id tiebreak) — dated rows
 * must never be re-admitted there or pages would repeat.
 */
export function buildPortalKeysetWhere(cursor: PortalCursor): Record<string, unknown> {
  if (cursor.n === true) {
    // Boundary row itself was dateless: continue strictly after it inside the
    // NULL-date tail (rows after the boundary in (date DESC nulls last, id DESC)).
    // All dated rows sort before this boundary and were served already.
    return {
      AND: [{ postedAtDate: null }, { id: { lt: cursor.i } }],
    };
  }
  // Dated boundary row: everything strictly older, plus the rows of the
  // NULL-date tail that sort after all dated rows.
  return {
    OR: [
      {
        AND: [
          { postedAtDate: { not: null } },
          {
            OR: [
              { postedAtDate: { lt: new Date(cursor.t) } },
              { postedAtDate: new Date(cursor.t), id: { lt: cursor.i } },
            ],
          },
        ],
      },
      { postedAtDate: null },
    ],
  };
}

// ─── hasNext derivation ──────────────────────────────────────────────────────

/**
 * Derive the keyset page from a fetch of `limit + 1` rows: at most `limit`
 * rows are exposed and the extra row only signals that another page exists.
 * No COUNT query is involved.
 */
export function derivePortalPage<T>(rows: T[], limit: number): { pageRows: T[]; hasNext: boolean } {
  const safeLimit = Math.max(1, Math.trunc(limit));
  if (rows.length > safeLimit) {
    return { pageRows: rows.slice(0, safeLimit), hasNext: true };
  }
  return { pageRows: rows, hasNext: false };
}

/**
 * Build the next-page cursor from the last row of the current page. Returns
 * null when there is no next page or the boundary row lacks an id (cannot
 * continue keyset-strictly without a tiebreaker).
 */
export function buildPortalNextCursor(
  lastRow: { id?: string | null; postedAtDate?: Date | string | null } | null | undefined,
  hasNext: boolean
): string | null {
  if (!hasNext || !lastRow || !lastRow.id) return null;
  if (!lastRow.postedAtDate) {
    return encodePortalCursor({ t: 0, i: lastRow.id, n: true });
  }
  const time = new Date(lastRow.postedAtDate).getTime();
  if (Number.isNaN(time)) {
    return encodePortalCursor({ t: 0, i: lastRow.id, n: true });
  }
  return encodePortalCursor({ t: time, i: lastRow.id });
}
