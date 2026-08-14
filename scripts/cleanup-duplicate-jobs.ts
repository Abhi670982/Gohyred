import "dotenv/config";
import { Pool } from "pg";

/**
 * Safe duplicate-job cleanup.
 *
 *   npx tsx scripts/cleanup-duplicate-jobs.ts                    # DRY RUN (default)
 *   npx tsx scripts/cleanup-duplicate-jobs.ts --apply            # soft-deactivate dupes
 *   npx tsx scripts/cleanup-duplicate-jobs.ts --apply --hard-delete  # delete dupes (after remapping refs)
 *
 * Strategy (per the audit spec):
 *   1. Fix mislabeled categories (source='careers' tagged JOB_PORTAL).
 *   2. Group ACTIVE rows by LEVEL-1 sourceJobKey, then LEVEL-2 canonicalUrlKey,
 *      then LEVEL-3 fingerprint — in that priority order.
 *   3. For every group, VERIFY it is a genuine duplicate cluster BEFORE touching
 *      anything: rows must not have conflicting title/company/location content.
 *      Groups where rows share a placeholder sourceId/URL but have DIFFERENT
 *      titles/companies/locations are DISTINCT JOBS and are skipped (reported,
 *      never merged). This is the guard against deleting legitimate jobs.
 *   4. Within a genuine group, select exactly ONE keeper (the most complete
 *      record — most real fields, then the isBetter ranking) and drop the rest.
 *   5. Merge missing useful fields from dropped rows into the kept row.
 *   6. Remap saved_jobs / applications / user_jobs references from dropped rows
 *      to the kept row (so no user reference breaks or dangles), then
 *      soft-deactivate dropped rows (safe, reversible) — or hard-delete with
 *      --hard-delete (refs are remapped first, so deletes are reference-safe).
 *
 * After a clean run, apply the unique indexes via scripts/add-identity-unique-indexes.ts.
 */

const pool = new Pool({ connectionString: process.env.DIRECT_URL || process.env.DATABASE_URL, max: 4 });

const APPLY = process.argv.includes("--apply");
const HARD_DELETE = process.argv.includes("--hard-delete");

interface Row {
  id: string;
  title: string | null;
  company: string | null;
  location: string | null;
  source: string | null;
  sourceId: string | null;
  applyUrl: string | null;
  sourceUrl: string | null;
  description: string | null;
  postedAtDate: Date | null;
  fetchedAt: Date | null;
  isActive: boolean;
  fingerprint: string | null;
  sourceJobKey: string | null;
  canonicalUrlKey: string | null;
  createdAt: Date | null;
  [k: string]: any;
}

// ─────────────────────────────────────────────────────────────────────────────
// Normalization (replicated, dependency-free — matches src/lib/job-identity.ts)
// ─────────────────────────────────────────────────────────────────────────────
function normText(input: string | null | undefined): string {
  if (!input) return "";
  return String(input)
    .toLowerCase()
    .replace(/[\u2013\u2014\u2015\u2012\u2212-]/g, " ")
    .replace(/[|/•·–—,;:()[\]]/g, " ")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function canonicalizeUrl(rawUrl: string | null | undefined): string | null {
  if (!rawUrl || typeof rawUrl !== "string") return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    parsed.hostname = parsed.hostname.toLowerCase();
    if ((parsed.protocol === "http:" && parsed.port === "80") || (parsed.protocol === "https:" && parsed.port === "443")) {
      parsed.port = "";
    }
    parsed.hash = "";
    const TRACKING = new Set([
      "utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "utm_id",
      "ref", "refid", "ref_id", "source", "src", "trackingid", "tracking_id", "position",
      "pagenum", "page_num", "offset", "index", "trk", "trkinfo", "trk_info", "lipi",
      "originalsubdomain", "subdomain", "fbclid", "gclid", "gclsrc", "msclkid", "dclid",
      "mc_cid", "mc_eid", "igshid", "si", "feature", "_ga", "_gl", "ncid", "sc_cid",
      "campaign", "campaign_id", "wv", "al_applink_data",
    ]);
    const keep: Array<[string, string]> = [];
    parsed.searchParams.forEach((val, key) => {
      if (!TRACKING.has(key.toLowerCase())) keep.push([key, val]);
    });
    keep.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
    parsed.search = keep.length > 0 ? `?${new URLSearchParams(keep).toString()}` : "";
    let clean = parsed.toString();
    if (clean.endsWith("/") && parsed.pathname !== "/") clean = clean.slice(0, -1);
    return clean;
  } catch {
    return trimmed.replace(/#.*$/, "").replace(/\/+$/, "");
  }
}

/** dlx...dlxmid...xld... blobs are placeholder/garbage field values (mock data
 *  artifacts), NOT real titles/companies/locations. Treat them as "unknown". */
const DLX_BLOB_RE = /^dlx[0-9a-f]+dlxmid[0-9a-f]+xld[0-9a-f]+$/i;

function isPlaceholderField(v: string | null | undefined): boolean {
  if (!v) return true;
  const t = String(v).trim();
  if (!t) return true;
  if (DLX_BLOB_RE.test(t)) return true;
  if (t.toLowerCase().includes("dlxmid")) return true;
  return false;
}

/** "Actively hiring" / "Hiring" badges leak into the company field on some
 *  crawls; strip them so the same company compares equal. */
const BADGE_RE = /\b(actively hiring|activel?y hiring|hiring now|urgently hiring|immediately hiring|hiring)\b/gi;
function stripBadges(s: string | null | undefined): string {
  return (s || "").replace(BADGE_RE, " ");
}

type FieldCmp = "match" | "conflict" | "unknown";

function compareField(a: string | null | undefined, b: string | null | undefined, badgeStrip = false): FieldCmp {
  const pa = isPlaceholderField(a);
  const pb = isPlaceholderField(b);
  const na = pa ? null : normText(badgeStrip ? stripBadges(a) : a);
  const nb = pb ? null : normText(badgeStrip ? stripBadges(b) : b);
  if (!na && !nb) return "unknown";
  if (!na || !nb) return "unknown";
  return na === nb ? "match" : "conflict";
}

function descriptionsMatch(a: string | null | undefined, b: string | null | undefined): boolean {
  const da = (a || "").trim();
  const db = (b || "").trim();
  if (da.length > 20 && db.length > 20) {
    return normText(da) === normText(db);
  }
  return false;
}

/**
 * GENUINE-duplicate predicate for two rows sharing a LEVEL-1/2/3 key.
 *
 * The canonical URL is the strongest page-level identity: two ACTIVE rows with
 * the same canonical URL refer to the same job page, so they merge UNLESS their
 * titles conflict. Conflicting titles under a shared URL/ID is exactly the
 * placeholder-collision signature (e.g. the mock indeed rows that all share
 * `jk=cdef0123456789ab` but are genuinely different jobs), so those are NEVER
 * merged. Location/company noise (multi-city lists in different orders, "India"
 * vs "Hyderabad", whitespace-duplicated names, "Actively hiring" badges) never
 * blocks a same-URL merge.
 *
 * When no URL is available, fall back to strict content agreement.
 * Placeholder/garbage fields (dlx… blobs) count as "unknown" and never block.
 */
function isGenuineDupPair(a: Row, b: Row): boolean {
  const title = compareField(a.title, b.title);

  // Conflicting titles ⇒ these are DISTINCT jobs sharing a placeholder
  // key/URL (e.g. a reused mock sourceId). Never merge.
  if (title === "conflict") return false;

  const urlA = canonicalizeUrl(a.applyUrl || a.sourceUrl);
  const urlB = canonicalizeUrl(b.applyUrl || b.sourceUrl);
  const sameUrl = !!urlA && !!urlB && urlA === urlB;
  if (sameUrl) return true; // same job page + non-conflicting title ⇒ same job

  // No usable URL — fall back to content agreement.
  let company = compareField(a.company, b.company, true);
  if (company === "conflict") {
    // Company differs but only by badge noise? Then it's still the same firm.
    const ca = normText(stripBadges(a.company));
    const cb = normText(stripBadges(b.company));
    if (ca && cb && ca === cb) company = "match";
    else if (ca && cb) return false; // genuinely different companies → different jobs
    else company = "unknown";
  }
  const location = compareField(a.location, b.location);
  if (location === "conflict") return false;

  const descMatch = descriptionsMatch(a.description, b.description);
  return title === "match" || descMatch || company === "match";
}

/** Best-record ranking: prefer rows with the most REAL (non-placeholder) fields,
 *  then fall back to the existing isBetter (URL/description/freshness/source). */
function meaningfulFieldCount(r: Row): number {
  let n = 0;
  if (!isPlaceholderField(r.title) && r.title!.trim()) n++;
  if (!isPlaceholderField(r.company) && r.company!.trim()) n++;
  if (!isPlaceholderField(r.location) && r.location!.trim()) n++;
  if (r.description && r.description.trim().length > 50) n++;
  if (r.applyUrl || r.sourceUrl) n++;
  return n;
}

function isBetter(a: Row, b: Row): boolean {
  const score = (r: Row): number => {
    let s = 0;
    if (r.applyUrl || r.sourceUrl) s += 8;
    if (r.description && r.description.length > 50) s += 4;
    if (r.isActive) s += 2;
    const src = (r.source || "").toLowerCase();
    if (["careers", "company_career", "company_website", "greenhouse", "lever", "ashby", "smartrecruiters", "workday"].includes(src)) s += 3;
    if (r.postedAtDate) s += 1;
    return s;
  };
  const sa = score(a);
  const sb = score(b);
  if (sa !== sb) return sa > sb;
  const fa = a.fetchedAt ? new Date(a.fetchedAt).getTime() : 0;
  const fb = b.fetchedAt ? new Date(b.fetchedAt).getTime() : 0;
  if (fa !== fb) return fa > fb;
  const ca = a.createdAt ? new Date(a.createdAt).getTime() : 0;
  const cb = b.createdAt ? new Date(b.createdAt).getTime() : 0;
  if (ca !== cb) return ca > cb;
  return String(a.id).localeCompare(String(b.id)) < 0;
}

function pickBest(rows: Row[]): Row {
  let best = rows[0];
  for (const r of rows.slice(1)) {
    const s = meaningfulFieldCount(r);
    const sb = meaningfulFieldCount(best);
    if (s !== sb) {
      if (s > sb) best = r;
    } else if (isBetter(r, best)) {
      best = r;
    }
  }
  return best;
}

async function loadActiveRows(): Promise<Row[]> {
  const base = `SELECT id, title, company, location, source, "sourceId", "applyUrl", "sourceUrl",
            description, "postedAtDate", "fetchedAt", "isActive", fingerprint,
            "createdAt"`;
  try {
    const { rows } = await pool.query(
      `${base}, "sourceJobKey", "canonicalUrlKey" FROM jobs WHERE "isActive" = true`
    );
    return rows;
  } catch (e: any) {
    if (e.code === "42703") {
      console.log("[Cleanup] Identity columns not present yet — grouping by fingerprint only. (Apply the migration + backfill first for LEVEL-1/2 dedup.)");
      const { rows } = await pool.query(`${base} FROM jobs WHERE "isActive" = true`);
      return rows;
    }
    throw e;
  }
}

/** Count references per job id across the user-reference tables. */
async function refCountsFor(ids: string[]): Promise<Map<string, number>> {
  const map = new Map<string, number>();
  if (ids.length === 0) return map;
  for (const t of ["saved_jobs", "applications", "user_jobs"]) {
    const { rows } = await pool.query(
      `SELECT "jobId", count(*)::int AS n FROM ${t} WHERE "jobId" = ANY($1) GROUP BY "jobId"`,
      [ids]
    );
    for (const r of rows) map.set(r.jobId, (map.get(r.jobId) || 0) + r.n);
  }
  return map;
}

/** Fields that would be merged from a dropped row into the canonical row. */
function mergeCandidates(canonical: Row, dropped: Row): string[] {
  const out: string[] = [];
  const pick = (field: string, other: string | null, current: string | null) => {
    if (other && (!current || current.length < other.length)) out.push(field);
  };
  pick("description", dropped.description, canonical.description);
  pick("applyUrl", dropped.applyUrl, canonical.applyUrl);
  pick("sourceUrl", dropped.sourceUrl, canonical.sourceUrl);
  return out;
}

async function mergeIntoCanonical(canonical: Row, dropped: Row[]): Promise<number> {
  const updates: Record<string, any> = {};
  const pick = (field: string, other: string | null, current: string | null): boolean => {
    if (other && (!current || current.length < other.length)) {
      updates[field] = other;
      return true;
    }
    return false;
  };
  for (const d of dropped) {
    pick("description", d.description, canonical.description);
    pick("applyUrl", d.applyUrl, canonical.applyUrl);
    pick("sourceUrl", d.sourceUrl, canonical.sourceUrl);
  }
  if (Object.keys(updates).length === 0) return 0;
  const cols = Object.keys(updates);
  const vals = cols.map((c) => updates[c]);
  await pool.query(
    `UPDATE jobs SET ${cols.map((c, i) => `"${c}" = $${i + 2}`).join(", ")} WHERE id = $1`,
    [canonical.id, ...vals]
  );
  return cols.length;
}

/** Remap user references from dropped ids to the keeper id, deduplicating
 *  (userId, jobId) pairs so a user never ends up with two rows for one job. */
async function remapReferences(droppedIds: string[], keeperId: string): Promise<number> {
  let remapped = 0;
  for (const t of ["saved_jobs", "applications", "user_jobs"]) {
    const { rowCount } = await pool.query(
      `UPDATE ${t} SET "jobId" = $1 WHERE "jobId" = ANY($2)
         AND NOT EXISTS (
           SELECT 1 FROM ${t} x WHERE x."userId" = ${t}."userId" AND x."jobId" = $1
         )`,
      [keeperId, droppedIds]
    );
    remapped += rowCount || 0;
    await pool.query(`DELETE FROM ${t} WHERE "jobId" = ANY($1)`, [droppedIds]);
  }
  return remapped;
}

interface GroupInfo {
  level: number;
  label: string;
  key: string;
  rows: Row[];
}

function shortKey(key: string): string {
  return key.slice(0, 10) + "…";
}

async function main() {
  console.log("============================================================");
  console.log(`=== DUPLICATE JOB CLEANUP — ${APPLY ? "APPLY MODE" : "DRY RUN"} ===`);
  console.log(HARD_DELETE ? "=== Hard-delete enabled (references remapped first) ===" : "=== Soft-deactivate (safe, reversible) ===");
  console.log("============================================================\n");

  // ── 0. Fix mislabeled categories ─────────────────────────────────────────
  const mislabel = await pool.query(
    `SELECT count(*)::int AS n FROM jobs WHERE source = 'careers' AND "sourceCategory" = 'JOB_PORTAL'`
  );
  console.log(`[0] careers rows mislabeled JOB_PORTAL: ${mislabel.rows[0].n}`);
  if (APPLY && mislabel.rows[0].n > 0) {
    const fixed = await pool.query(
      `UPDATE jobs SET "sourceCategory" = 'COMPANY_CAREER'::"JobSourceCategory" WHERE source = 'careers' AND "sourceCategory" = 'JOB_PORTAL'`
    );
    console.log(`    Fixed ${fixed.rowCount} row(s) → COMPANY_CAREER`);
  }

  const rows = await loadActiveRows();
  console.log(`[0] Active job rows loaded: ${rows.length}\n`);

  // ── 1. Build groups by priority level ────────────────────────────────────
  const fpGroups = new Map<string, Row[]>();
  const keyGroups = new Map<string, Row[]>();
  const urlGroups = new Map<string, Row[]>();
  for (const r of rows) {
    if (r.fingerprint) {
      const list = fpGroups.get(r.fingerprint) || [];
      list.push(r);
      fpGroups.set(r.fingerprint, list);
    }
    if (r.sourceJobKey) {
      const list = keyGroups.get(r.sourceJobKey) || [];
      list.push(r);
      keyGroups.set(r.sourceJobKey, list);
    }
    if (r.canonicalUrlKey) {
      const list = urlGroups.get(r.canonicalUrlKey) || [];
      list.push(r);
      urlGroups.set(r.canonicalUrlKey, list);
    }
  }

  const groups: GroupInfo[] = [
    ...[...keyGroups.entries()].map(([key, g]) => ({ level: 1, label: "LEVEL-1 sourceJobKey", key, rows: g })),
    ...[...urlGroups.entries()].map(([key, g]) => ({ level: 2, label: "LEVEL-2 canonicalUrlKey", key, rows: g })),
    ...[...fpGroups.entries()].map(([key, g]) => ({ level: 3, label: "LEVEL-3 fingerprint", key, rows: g })),
  ]
    .filter((g) => g.rows.length > 1)
    .sort((a, b) => a.level - b.level);

  console.log(`Duplicate groups detected: ${groups.length} ` +
    `(${[...keyGroups.values()].filter((g) => g.length > 1).length} LEVEL-1 + ` +
    `${[...urlGroups.values()].filter((g) => g.length > 1).length} LEVEL-2 + ` +
    `${[...fpGroups.values()].filter((g) => g.length > 1).length} LEVEL-3)\n`);

  // ── 2. Decide keeper/drop per group (priority order, no conflicts) ────────
  const decided = new Map<string, "keep" | "drop">();
  /** Decisions collected per collapsed group: { keeper, drops } — reused by apply mode. */
  const decisions: Array<{ keeper: Row; drops: Row[] }> = [];
  const allDropped: Row[] = [];
  let groupsCollapsed = 0;
  let groupsSkipped = 0;
  const skipReasons: string[] = [];
  let wouldMergeFields = 0;

  for (const g of groups) {
    // Rows already dropped by a higher-priority group are out of the running.
    const candidates = g.rows.filter((r) => decided.get(r.id) !== "drop");
    if (candidates.length < 2) continue;

    const best = pickBest(candidates);
    const drops = candidates.filter(
      (r) => r.id !== best.id && decided.get(r.id) !== "keep" && isGenuineDupPair(best, r)
    );

    if (drops.length === 0) {
      groupsSkipped++;
      const sample = candidates.slice(0, 3).map((r) => `"${(r.title || "").slice(0, 30)}"`).join(" vs ");
      skipReasons.push(`${g.label} ${shortKey(g.key)} — ${candidates.length} rows with conflicting titles (${sample}) — DISTINCT JOBS sharing a placeholder key/URL. Not merged.`);
      continue;
    }

    groupsCollapsed++;
    decided.set(best.id, "keep");
    for (const d of drops) decided.set(d.id, "drop");
    decisions.push({ keeper: best, drops });
    allDropped.push(...drops);

    const title = best.title || (drops[0] && drops[0].title) || "";
    console.log(`\n  Group (${g.label}) "${title.slice(0, 48)}" @ ${best.company || "?"} (${best.source || "?"}) — ${drops.length} duplicate row(s)`);
    console.log(`    KEEP:   ${best.id} (${best.source}${best.sourceId ? "/" + best.sourceId : ""}) — ${meaningfulFieldCount(best)} real fields`);
    for (const d of drops) {
      const merges = mergeCandidates(best, d);
      wouldMergeFields += merges.length;
      console.log(`    REMOVE: ${d.id} (${d.source}${d.sourceId ? "/" + d.sourceId : ""})${merges.length ? ` — merge ${merges.join(", ")} into keeper` : ""}`);
    }
  }

  // ── 3. Dry-run report (accurate numbers, zero writes) ────────────────────
  console.log("\n============================================================");
  if (allDropped.length > 0) {
    const refs = await refCountsFor(allDropped.map((d) => d.id));
    const withRefs = allDropped.filter((d) => (refs.get(d.id) || 0) > 0);
    console.log(`=== CLEANUP PLAN — ${APPLY ? "APPLIED" : "DRY RUN (no changes) — re-run with --apply to execute"} ===`);
    console.log(`Duplicate groups detected     : ${groups.length}`);
    console.log(`Genuine groups to collapse    : ${groupsCollapsed}`);
    console.log(`Groups skipped (distinct jobs): ${groupsSkipped}`);
    console.log(`Rows to REMOVE                : ${allDropped.length}`);
    console.log(`  → rows with user references : ${withRefs.length} (references will be remapped to the kept row)`);
    console.log(`Fields to merge into keeper   : ${wouldMergeFields}`);
    for (const reason of skipReasons) console.log(`  skipped: ${reason}`);
  } else {
    console.log(`=== CLEANUP PLAN — ${APPLY ? "APPLIED" : "DRY RUN"} ===`);
    console.log(`Duplicate groups detected     : ${groups.length}`);
    console.log(`Genuine groups to collapse    : 0`);
    console.log(`Groups skipped (distinct jobs): ${groupsSkipped}`);
    console.log(`Rows to REMOVE                : 0`);
    for (const reason of skipReasons) console.log(`  skipped: ${reason}`);
  }
  console.log("============================================================");

  if (!APPLY) {
    await pool.end();
    return;
  }

  // ── 4. Apply mode: merge, remap refs, deactivate/delete ──────────────────
  let mergedFields = 0;
  let remappedRefs = 0;
  let removed = 0;
  let hardDeleted = 0;
  for (const { keeper, drops } of decisions) {
    mergedFields += await mergeIntoCanonical(keeper, drops);
    remappedRefs += await remapReferences(drops.map((d) => d.id), keeper.id);
    for (const d of drops) {
      if (HARD_DELETE) {
        await pool.query(`DELETE FROM jobs WHERE id = $1`, [d.id]);
        hardDeleted++;
      } else {
        await pool.query(`UPDATE jobs SET "isActive" = false, "expiresAt" = now() WHERE id = $1`, [d.id]);
      }
      removed++;
    }
  }

  console.log("\n=== CLEANUP SUMMARY — APPLIED ===");
  console.log(`Rows removed        : ${removed}${HARD_DELETE ? ` (${hardDeleted} hard-deleted)` : " (soft-deactivated, reversible)"}`);
  console.log(`Fields merged       : ${mergedFields}`);
  console.log(`References remapped : ${remappedRefs}`);

  // ── 5. Verification (read-only) ──────────────────────────────────────────
  const verify = await pool.query(
    `SELECT count(*)::int AS active,
            (SELECT count(*)::int FROM (SELECT fingerprint FROM jobs WHERE "isActive" GROUP BY fingerprint HAVING count(*) > 1) f) AS active_fp_dups,
            (SELECT count(*)::int FROM (SELECT "sourceJobKey" FROM jobs WHERE "isActive" AND "sourceJobKey" IS NOT NULL GROUP BY "sourceJobKey" HAVING count(*) > 1) k) AS active_key_dups,
            (SELECT count(*)::int FROM (SELECT "canonicalUrlKey" FROM jobs WHERE "isActive" AND "canonicalUrlKey" IS NOT NULL GROUP BY "canonicalUrlKey" HAVING count(*) > 1) u) AS active_url_dups
     FROM jobs WHERE "isActive"`
  );
  console.log("\nVerification after run:");
  console.log(`  Active rows: ${verify.rows[0].active}`);
  console.log(`  Active fingerprint duplicate groups: ${verify.rows[0].active_fp_dups}`);
  console.log(`  Active sourceJobKey duplicate groups: ${verify.rows[0].active_key_dups}`);
  console.log(`  Active canonicalUrlKey duplicate groups: ${verify.rows[0].active_url_dups}`);

  await pool.end();
}

main().catch((e) => { console.error(e); process.exit(1); });
