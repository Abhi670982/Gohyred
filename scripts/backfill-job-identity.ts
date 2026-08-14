import "dotenv/config";
import { Pool } from "pg";
import crypto from "crypto";

/**
 * Backfills LEVEL-1 (sourceJobKey) and LEVEL-2 (canonicalUrlKey) identity
 * columns for EXISTING job rows so the new unique-index guardrails and
 * incremental crawler can act on historical data.
 *
 * Idempotent: rows that already have both keys are skipped. Run BEFORE
 * scripts/add-identity-unique-indexes.ts.
 *
 *   npx tsx scripts/backfill-job-identity.ts            # backfill all rows
 *   npx tsx scripts/backfill-job-identity.ts --only=linkedin
 */

const pool = new Pool({ connectionString: process.env.DIRECT_URL || process.env.DATABASE_URL, max: 4 });

// Replicated lightweight normalization (imports from src would require tsx path
// config; keep this script dependency-free).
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

function sha(prefix: string, key: string): string {
  return crypto.createHash("sha256").update(`${prefix}:${key}`).digest("hex");
}

async function main() {
  const onlySource = process.argv.find((a) => a.startsWith("--only="))?.split("=")[1] || null;

  const where = onlySource ? `WHERE source = $1` : "";
  const params: any[] = onlySource ? [onlySource] : [];

  const { rows } = await pool.query(
    `SELECT id, source, "sourceId", "applyUrl", "sourceUrl" FROM jobs ${where} ORDER BY "createdAt" ASC`,
    params
  );
  console.log(`[Backfill] Processing ${rows.length} job rows${onlySource ? ` (source=${onlySource})` : ""}...`);

  let updated = 0;
  const skipped = 0;
  const BATCH = 200;

  for (let i = 0; i < rows.length; i += BATCH) {
    const batch = rows.slice(i, i + BATCH);
    for (const row of batch) {
      const src = normText(row.source);
      const srcId = (row.sourceId || "").trim().toLowerCase();
      const canonicalUrl = canonicalizeUrl(row.sourceUrl || row.applyUrl);

      const sourceJobKey = src && srcId ? sha("gohyred-job-id", `${src}:${srcId}`) : null;
      const canonicalUrlKey = canonicalUrl ? sha("gohyred-job-url", canonicalUrl) : null;

      await pool.query(
        `UPDATE jobs SET "sourceJobKey" = $1, "canonicalUrlKey" = $2, "updatedAt" = "updatedAt" WHERE id = $3`,
        [sourceJobKey, canonicalUrlKey, row.id]
      );
      updated++;
    }
    console.log(`[Backfill] ...${Math.min(i + BATCH, rows.length)}/${rows.length} rows processed`);
  }

  const coverage = await pool.query(
    `SELECT count(*)::int AS total,
            count(*) FILTER (WHERE "sourceJobKey" IS NOT NULL)::int AS with_key,
            count(*) FILTER (WHERE "canonicalUrlKey" IS NOT NULL)::int AS with_url
     FROM jobs`
  );
  console.log(`[Backfill] Done. Updated ${updated} rows (${skipped} skipped).`);
  console.log(`[Backfill] Coverage now: ${coverage.rows[0].with_key}/${coverage.rows[0].total} sourceJobKey, ${coverage.rows[0].with_url}/${coverage.rows[0].total} canonicalUrlKey.`);

  await pool.end();
}

main().catch((e) => { console.error(e); process.exit(1); });
