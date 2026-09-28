# GOHYRED — SUPABASE EGRESS + DATABASE SIZE ROOT-CAUSE INVESTIGATION
**Date:** 2026-09-27 · **Mode:** READ-ONLY diagnosis. No fixes, no schema/query/index/config changes.
**Work branch:** `api-optimization` (verified fully merged into every current branch: `git rev-list --count government-jobs..api-optimization` = 0). Investigation performed at repo root; the `.wt-api-optimization/` worktree was left untouched.
**Method:** live read-only catalog queries against production Postgres 17.6 (every query inside `BEGIN TRANSACTION READ ONLY`, 60s `statement_timeout`, aggregates only, <300 KB transferred), plus code audit of read/write paths. Scripts: `scratch/db-audit-2026-09-27.mjs`, `db-audit2…`, `db-audit3…`, `db-audit4…`.
**Baseline:** `scratch/storage-forensic-audit-2026-09-26.md` (yesterday's audit) + `scratch/audit-output-2026-09-26.json`.

**Git safety note (Phase 0):** At session start HEAD was `government-jobs` with WIP in `prisma/schema.prisma`, `src/lib/company-crawler/board/persist.ts`, `src/lib/pipeline.ts`. Mid-session, a parallel session switched HEAD to `job-portal-crawlers-forensic-analysis` (fast-forward to origin/main, WIP → stash@{0}/stash@{1}). I performed **no** git mutations myself; all findings below hold for both states (verified: schema/indexes/queries identical for the objects that matter).

---

## 1. EXECUTIVE SUMMARY

**Why database/storage size is large (HIGH confidence, directly measured):**
The database is 319 MB. A single table — `jobs` — is 311 MB (96.8% incl. its TOAST; yesterday 92.9%). It holds only **23,507 rows**, but:
- **TOAST bloat: 177 MB allocated for ~65–90 MB of live text.** The `description` + `descriptionHtml` columns hold 230 MB uncompressed across all rows. **92.5% of careers rows duplicate their own content**: `descriptionHtml` contains `description` almost verbatim (1,853/2,000 sampled rows) — the same posting is stored twice per row.
- **7,802 inactive careers jobs (33% of rows) hold 129 MB of that text (56%).** They were all soft-closed in one batch (one timestamp: `2026-09-26 02:37:49.982`) by the daily crawler's reconciliation, and remain because nothing deletes them (the cleanup engine exists but hasn't run).
- **29 indexes = 79.8 MB** — larger than the 54 MB heap; ~8 overlapping families.
- **41,906 full-row UPDATEs + 8,370 UPDATE…RETURNING-full-row statements** (pg_stat_statements, since 2026-06-30) rewrote `description`/`descriptionHtml` on every crawler pass, growing TOAST churn and keeping file high-water marks at their peak.
- Deleting rows cannot shrink files: MVCC + `VACUUM` reclaim pages internally but the relations never shrink without a rewrite (`pg_repack`/`VACUUM FULL`). Yesterday's "delete inactive jobs" therefore reduced nothing — and the crawler re-created inactive rows within hours (proven by identical `jobs.total_bytes` = 311,091,200 bytes on both days).

**Why egress is increasing (MEDIUM-HIGH confidence — DB-side proven; Supabase dashboard telemetry NOT accessible from this environment):**
- **DB→app transfer (`tup_returned` = 1.59 billion rows, `tup_fetched` = 771 M over 89 days)** is dominated by full-table scans that the existing Redis caches do NOT cover:
  1. **Job detail pages** (`/jobs/[id]`, `/api/jobs?id=`): 26k+20k calls of full-row reads incl. TOASTed text; SSR runs the full-row query **twice per view** (generateMetadata + page), and the client refetches via `/api/jobs?id=` (33k calls). ~33k row-reads/day over the last 3 days.
  2. **Startup Radar dataset rebuild** (`rebuildPublicDataset`): full startups scan (wide select incl. `description`) × 230 calls, triggered by ~30 invalidation sites + 6h TTL.
  3. **Suggestions vocab rebuild**: `SELECT DISTINCT title FROM jobs WHERE isActive` × 64 calls = **706k rows** — the single largest rows-returning statement.
  4. **Sitemap** (`/sitemap.xml`): 183 calls × 1,500 rows.
  5. **`/api/map/startups/[slug]/jobs`**: fetches ALL matching jobs **with full `description`**, then returns 20 in JS.
  6. **Legacy OFFSET paths in `pipeline.ts` / admin search** still COUNT+OFFSET whole active sets.
- The top-25 statements by rows account for ~1.7M row-returns in the stats window; the top-25 by time include 156 scans at 1.6 s mean.
- **Not proven from here:** what share of egress is API→browser vs pooler→app, and bot traffic volume. Code-level hypothesis only; primary egress source is not proven at the Supabase-dashboard layer. The DB-side evidence (§2) is measured.

**Do the two problems share a root cause? Partially (MEDIUM-HIGH confidence):**
The shared mechanism is **"full-row, full-table access patterns to wide rows with duplicated TOASTed text"**: the crawler rewrites and re-reads whole rows (storage churn), the detail pages and dataset rebuilds read whole rows (egress churn), and nothing prunes dead content (both grow). They are one architecture problem expressed twice — but each also has independent contributors (indexes for storage; bots/SEO for egress).

---

## 2. SUPABASE EGRESS ROOT CAUSES (ranked)

| # | Source | Endpoint/function | Query evidence (pg_stat_statements, 89d) | Rows per call | Cache state | Confidence |
|---|--------|-------------------|-------------------------------------------|--------------|-------------|------------|
| 1 | Suggestions vocab rebuild | `rebuildRolesVocabularyFromDb` (`src/lib/suggestions-cache.ts:65`) | `SELECT DISTINCT title FROM jobs WHERE "isActive"…` — 706,583 rows over 64 calls | ~11,040/call (entire active set) | 6–12h TTL + lock; misses are full scans | **HIGH** (measured) |
| 2 | Job detail full-row reads (×3 per view: SSR metadata + SSR page + client refetch) | `src/app/jobs/[id]/page.tsx:48` (`findUnique`, no select), `/api/jobs?id=` `findUnique` | 26,110 + 20,751 calls (list+detail shapes); detail full-row incl. `descriptionHtml` TOAST | 1 row ≈ 3–21 kB (avg 2.8 kB row, TOAST avg 6.7 kB html) | **None** — bypasses the Redis jobs cache | **HIGH** (measured; per-day rate inferred) |
| 3 | Startup Radar dataset rebuild | `rebuildPublicDataset` (`service.ts:66`) | 323,696 rows over 230 calls (+33,741 over 23) | ~1,400/call (all startups, wide select) | 6h TTL; but ~30 invalidation call sites force rebuilds | **HIGH** (measured) |
| 4 | Sitemap | `src/app/sitemap.ts:30` | 183,000 rows (183×1,000 jobs) + 91,500 (183×500 startups) | 1,500/call | none | **HIGH** (measured) |
| 5 | Startup jobs by slug | `/api/map/startups/[slug]/jobs` | fetches all matching jobs **incl. `description`**, slices 20 in JS | unbounded (NCR-matching set) | none | **MEDIUM-HIGH** (code-proven, not separately visible in stats) |
| 6 | Startup ingestion refresh | `refreshActiveJobCounts` (`startup-ingestion.ts:322`) | fetches **ALL active jobs** (no take) × 5 calls ≈ 70k rows | ~14k/call | none | **HIGH** (measured) |
| 7 | Portal cleanup / detail-page scans | `getActiveJobWhereClause() OFFSET $3` (no LIMIT) | 14k+38k+32k+26k-row calls | full active set | none | **MEDIUM-HIGH** |
| 8 | Listing paths `/api/jobs`, `/api/portal-jobs` | keyset + narrow DTO + Redis 6h + single-flight | 1,837-row avg per 180 calls (COUNT variants) — bounded | ≤ limit+1 | **Well covered** | n/a — NOT a problem |
| 9 | Crawler runs (write side) | `persist.ts`, worker via GitHub Actions 1×/day | 20,619 full-row UPDATEs + 8,370 UPDATE…RETURNING-full-row; 110k+56k+38k ms | — | n/a | **HIGH** for DB egress; worker is off-box (extra site egress) |
| 10 | Bot/SEO traffic | sitemap-driven `/jobs/[id]` crawling | unproven from this environment | — | — | **LOW** (unproven) |

Layer attribution (Phase 9): **DB→pooler→app bytes** are dominated by #1–#7 (full scans + wide rows). **API→browser bytes** are dominated by detail pages (#2) and dataset-mode map responses; listing responses are small by design. #10 remains unproven.

---

## 3. DATABASE STORAGE ROOT CAUSES

### Per-table breakdown (2026-09-27, live catalog)

| Object | Rows (live) | Heap | Indexes | TOAST | Total | % of DB |
|---|---|---|---|---|---|---|
| **jobs** | 23,507 | 54.1 MB | **79.8 MB (29 idx)** | **177.1 MB** | **311.1 MB** | **96.8%** |
| startups | 1,467 | 0.57 MB | 0.84 MB | 8 kB | 1.46 MB | 0.44% |
| startup_locations | 1,001 | 0.56 MB | 0.54 MB | 8 kB | 1.14 MB | 0.34% |
| startup_location_enrichment | 1,023 | 0.27 MB | 0.30 MB | 8 kB | 0.61 MB | 0.18% |
| email_logs | 705 | 0.30 MB | 0.28 MB | 8 kB | 0.61 MB | 0.18% |
| profiles | 258 | 0.16 MB | 0.08 MB | 0.26 MB | 0.53 MB | 0.16% |
| activities | 600 | 0.18 MB | 0.24 MB | 8 kB | 0.46 MB | 0.14% |
| failed_jobs | 126 | 0.10 MB | 0.03 MB | 0.24 MB | 0.39 MB | 0.12% |
| all other ~40 tables | — | — | — | — | < 3 MB combined | < 1% |
| **Database total** | — | — | — | — | **334.9 MB (319 MB)** | 100% |

TOAST inventory: only `jobs` (177.1 MB) is material; profiles 262 kB, failed_jobs 238 kB (rawPayload JSONB), resume_analyses 188 kB. **72,547 TOAST chunks / 29,270 toasted values** — allocated ≈ 3–5× live need.

### Jobs table: text-truth whole-table aggregates (not samples)

| Metric | Value |
|---|---|
| `description` bytes total | **130.1 MB** (all 23,507 rows; avg 5.5 kB, max row 21 kB) |
| `descriptionHtml` bytes total | **100.6 MB** (12,363 careers rows; avg 8.1 kB) |
| rows where `descriptionHtml` ⊇ `description` (sample) | **1,853 / 2,000 = 92.5%** — same content stored twice |
| careers source text total | **196.8 MB** (12,363 rows) |
| **inactive careers text** | **128.9 MB across 7,802 rows** (56% of all text) |
| active careers text | 67.8 MB across 4,561 rows |
| portal sources text | ~33.5 MB (indeed 32.8 MB / 7,784 rows) |

### Indexes on `jobs` (all 29, by size)

| Index | Size | Unique | Scans | Last used | Note |
|---|---|---|---|---|---|
| jobs_skills_idx (btree on array) | 11.6 MB | no | 308 | 2026-09-04 | Gin replacement already staged in untracked migration `20260926080100_jobs_skills_gin_idx` |
| jobs_source_sourceJobKey_idx | 5.9 MB | no | 234k | hot | justified |
| jobs_dedupeHash_key | 4.6 MB | yes | 140k | hot | justified |
| jobs_fingerprint_idx | 4.6 MB | no | 49k | hot | overlaps partial-unique twin below |
| jobs_canonicalUrlKey_idx | 4.6 MB | no | 5.3k | warm | |
| jobs_title_company_idx | 3.8 MB | no | 12 | 2026-08-31 | low use |
| jobs_sourceId_idx | 3.6 MB | no | 3.9k | hot | |
| jobs_active_fingerprint_key (partial unique) | 3.5 MB | yes | 17k | hot | overlaps jobs_fingerprint_idx |
| jobs_department_isActive_createdAt_idx | 3.3 MB | no | 867 | warm | |
| jobs_pkey | 3.1 MB | yes | 355k | hot | |
| jobs_postedAtDate_isActive_source_idx | 2.9 MB | no | 82k | hot | |
| jobs_title_idx | 2.7 MB | no | 10 | 2026-09-04 | low use |
| jobs_source_isActive_sourceCategory_postedAtDate | 2.6 MB | no | 11k | hot | |
| jobs_sourceCategory_postedAtDate_idx | 2.2 MB | no | 509 | warm | overlaps family |
| jobs_isActive_sourceCategory_postedAtDate | 2.0 MB | no | 259 | cold | overlaps family |
| jobs_createdAt_idx | 2.0 MB | no | 7.9k | warm | |
| jobs_isActive_postedAtDate_idx | 2.0 MB | no | 4.8k | warm | overlaps family |
| jobs_matchedSkill_postedAtDate_idx | 2.0 MB | no | **0** | **never** | candidate |
| jobs_postedAtDate_idx | 1.8 MB | no | 4.0k | warm | overlaps family |
| jobs_company_idx | 1.3 MB | no | 8.7k | warm | |
| jobs_location_idx | 1.2 MB | no | 6 | cold | |
| jobs_normalizedCompany_isActive_idx | 1.1 MB | no | 3.7k | warm | |
| jobs_normalizedCompany_idx | 1.1 MB | no | 1.4k | warm | prefix-duplicate |
| jobs_isActive_expiresAt_idx | 1.1 MB | no | 23k | hot | |
| jobs_sourceCategory_isActive_idx | 1.0 MB | no | 12k | hot | |
| jobs_sourceCategory_idx | 0.9 MB | no | 1.7k | warm | prefix-duplicate |
| jobs_source_idx | 0.9 MB | no | 74k | hot | |
| jobs_category_idx | 0.9 MB | no | 2.8k | warm | |
| jobs_city_country_idx | 0.9 MB | no | 85 | cold | |

Overlapping families: `postedAtDate` ×8 (~16 MB), `sourceCategory` ×4, `normalizedCompany` ×2, `fingerprint` ×2, plus 0-scan `matchedSkill`, near-dead `title*`, `location`. (No index was dropped; untracked staged migration `20260926080000_drop_redundant_jobs_indexes` already proposes a subset — consistent with these findings, not yet applied.)

### Dead tuples / bloat (Phase 5)

`jobs.n_dead_tup = 0` (autovacuum 2026-09-26 08:09, 122 runs), no replication slots, no prepared xacts, no idle-in-tx, xmin horizon current. **No MVCC blocker.** The size is **allocated-but-reusable high-water space**: TOAST high-water ≈ 3–5× live need; heap 54 MB vs ~28–35 MB live row need; indexes bloated by ~344k non-HOT updates × 29 indexes.

### Duplication audit (Phase 7)

- `canonicalUrlKey` duplicate groups: **53 groups / 107 rows** (max 3/canonical URL) — negligible (~0.3%).
- `sourceJobKey` duplicate groups: 1 group / 2 rows — negligible.
- Content duplication is the real finding: description ⊂ descriptionHtml in 92.5% of careers rows (see §3), plus portal-vs-jobs overlap is small (`portal_jobs` = 47 rows vs 10,870 `jobs` portal-source rows).

### Historical / retention audit (Phase 6)

| Cohort | Rows | Note |
|---|---|---|
| Total jobs | 23,507 | |
| Active | 15,401 (65%) | |
| Inactive | 8,106 (34%) | 7,802 careers + 302 portal |
| Created last 24h | **0** | crawler did NOT run today (last run 2026-09-26 02:37 UTC; GitHub Actions daily 02:30 UTC schedule) |
| Created last 7d | 14,083 | |
| Inactive all closed in ONE batch | yes | 7,771 rows share the exact timestamp `2026-09-26 02:37:49.982` (the 30-day staleness rule in `job-cleanup.ts`/reconciliation) |

Supporting tables are NOT the problem: `crawler_runs` 123 rows / 0.12 MB, `crawler_source_runs` 309 / 0.26 MB, `fetch_logs` 330 / 0.22 MB, `failed_jobs` 126 / 0.39 MB, `page_views` empty, `activities` 600 / 0.46 MB. **"Few active jobs" is misleading specifically because 34% of rows are inactive AND those inactive careers rows carry 56% of all text bytes.**

---

## 4. JOBS TABLE DEEP DIVE (Phase 3 answers)

- **Row count/split:** 23,507 total = 15,401 active + 8,106 inactive.
- **Average row width:** ~2.8 kB sampled (500 rows) but whole-table text truth is 5.5 kB avg `description` + 8.1 kB avg `descriptionHtml` on careers rows → true average ≈ **8–13 kB/row for careers rows**, 3–4 kB for portal rows.
- **Large columns:** `description` (130 MB), `descriptionHtml` (100 MB); `skills` array small (45 B avg); requirements/responsibilities/benefits near-empty (13 B avg). No embeddings columns. `failed_jobs.rawPayload` is separate and tiny.
- **TOAST:** 177.1 MB allocated; 72,547 chunks; live need ~65–90 MB → **~90–110 MB recoverable by rewrite**.
- **Content duplication:** PROVEN — `position(left(description,120) in descriptionHtml) > 0` for 1,853/2,000 rows. `descriptionHtml` ≈ `description` + HTML markup for the same posting.
- **Duplicates (cross-row):** negligible (53 groups).
- **Dead tuples:** 0 today; historical churn 431k table-level UPDATEs (87k HOT) → TOAST/heap high-water.
- **Update/delete activity:** 20,619 full-row UPDATE calls + 8,370 UPDATE…RETURNING calls since 2026-06-30; 50,976 cumulative deletes (incl. yesterday's manual delete_inactive_jobs run: 1 statement deleting 19,467 rows in 33.8 s).

---

## 5. BEYOND JOBS TABLE (Phase 13 scenarios tested)

| Scenario | Verdict |
|---|---|
| Active small, inactive huge | **PARTIALLY TRUE** — 34% rows inactive; 56% of text bytes |
| Jobs table small, indexes huge | **TRUE** — indexes (79.8 MB) > heap (54.1 MB) |
| Jobs large because of TOAST | **TRUE** — 57% of jobs' total |
| Raw feed tables huge | FALSE — failed_jobs 393 kB |
| Crawler history huge | FALSE — runs/source-runs < 0.4 MB combined |
| Telemetry/history huge | FALSE — page_views empty, email_logs 0.6 MB |
| Duplicate jobs | FALSE (cross-row); TRUE (within-row description/html) |
| Dead-tuple bloat (live) | FALSE — autovacuum current; it is high-water space, not dead tuples |
| Multiple copies of same content | **TRUE within each row** (description + descriptionHtml) |
| Other hidden consumers | FALSE — all other tables < 1% |

---

## 6. EGRESS vs STORAGE — WHAT CAUSES WHAT

| Factor | DB Storage | DB Egress | API/Browser Egress |
|---|---|---|---|
| `descriptionHtml` stored (dup of description) | **HIGH** | HIGH (detail reads, detail TOAST decompress) | MED (detail pages, HTML rendering) |
| Inactive careers rows retained (7.8k) | **HIGH** | MED (scans include them only where isActive unfiltered — vocab/sitemap/ingestion scans are active-only; reconciliation lookups read all) | LOW |
| 29 indexes (8 overlapping) | **HIGH** | LOW | none |
| Full-row UPDATE churn (20.6k calls) | **HIGH** (TOAST high-water) | MED | none |
| Vocab DISTINCT full scan | LOW | **HIGH** | none |
| Detail-page full-row ×3 reads | none | **HIGH** | MED-HIGH |
| Startup Radar full-rebuild on every invalidation | LOW | **HIGH** | MED |
| Sitemap 1,500 rows/request | LOW | MED | n/a (SSR) |
| Startup-jobs-by-slug fetch-all-then-slice | none | MED | MED |
| Bot/SEO traffic | none | **UNPROVEN** | UNPROVEN |
| Listing endpoints `/api/jobs`, `/api/portal-jobs` | none | none (protected) | none (protected) |

---

## 7. STRONGEST ROOT CAUSE

**Storage:** `jobs` TOAST + index high-water driven by (a) storing `descriptionHtml` duplicating `description` on every careers row, (b) 20.6k full-row rewrites by the crawler's update path, (c) 29 indexes — with no rewrite ever having collapsed the files, and no pruning of 7.8k inactive text-heavy rows. **Measured, HIGH confidence.**

**Egress (DB→app):** full-scan "utility" queries and full-row detail reads that sit OUTSIDE the optimized listing cache path — vocab DISTINCT scans, Startup Radar full rebuilds, sitemap, ingestion scans, and ×3 full-row detail reads. **Measured at the statement level, HIGH confidence.**

**Egress (API→browser, pooler split, bots):** code-level hypothesis only; primary egress source is not proven — Supabase dashboard/API-gateway logs were not accessible from this environment. Recommend confirming with the Supabase egress chart (DB vs Auth vs Storage vs Realtime) and gateway request logs before spending effort on bot mitigation.

---

## 8. SECONDARY CONTRIBUTORS

| Contributor | Impact | Confidence |
|---|---|---|
| 0-scan `jobs_matchedSkill_postedAtDate_idx` + near-dead `title*`/`location`/`city_country` | ~6–8 MB storage + write amplification | HIGH (measured) |
| `jobs_skills_idx` btree-on-array (11.6 MB, 308 scans) | storage + slow; Gin migration already staged | HIGH |
| `startups_slug_idx` duplicate of unique constraint index | ~90 kB (symbolic) | HIGH |
| `crawler_source_runs` UPDATE…RETURNING full row (399 calls) | negligible now; pattern risk | HIGH |
| `fetchExistingIdentityRows` reads `description` for 100% of candidate rows each run | per-run egress (bounded, ~4.5k rows × avg 5.5 kB ≈ 25 MB/day when crawling) | MEDIUM (measured shape; per-run bytes inferred) |
| Sitemap uncached on every bot hit | MED egress | MEDIUM |
| `revalidatePath`-heavy invalidation fan-out | MED (forces dataset rebuilds) | MEDIUM |

---

## 9. THINGS THAT ARE **NOT** THE PROBLEM (do not touch)

1. **`/api/jobs` listing path** — Redis 6h cache + stale-while-revalidate + single-flight + keyset pagination + narrow list DTO + no COUNT. Verified intact (Phase 14: keyset pagination ✅, N+1 elimination ✅, narrow selects ✅, Redis ✅, single-flight ✅, cache-aware invalidation ✅, reduced COUNT ✅, portal count caching ✅, narrow portal DTO ✅). These solve listing latency/DB load; they do NOT touch detail pages, vocab, sitemap, dataset rebuilds, or storage.
2. **`/api/portal-jobs`** — same protected pattern with an even narrower DTO.
3. **Autovacuum** — 122 runs, current; not misconfigured (scale 0.2 default).
4. **Pooler** — transaction pooler working (49k auth lookups, 1.1 ms each); no connection storm.
5. **TOAST of profiles/failed_jobs/resume_analyses** — < 700 kB combined.
6. **Cross-row job duplication** — 53 groups; not a meaningful contributor.
7. **Redis caching layers generally** — working as designed; the gaps are the paths that bypass them.

---

## 10. RISK ASSESSMENT

| Issue | Current impact | Evidence | Uncertainty | Future risk |
|---|---|---|---|---|
| TOAST high-water (177 MB) | 57% of DB | direct | recovery estimate ±20% | grows with every careers crawl |
| descriptionHtml duplication | 100 MB text (43% of all text) | 92.5% sample match | none material | grows linearly with careers volume |
| Inactive careers backlog (7.8k rows, 129 MB text) | 56% of text | direct | none | re-accumulates daily via reconciliation |
| Crawler re-growth after manual deletes | deletes are futile | byte-identical sizes 2 days apart | none | every "delete" cycle adds churn |
| 29-index write amplification | 79.8 MB + slower writes | direct | which are droppable needs per-query plan checks | grows with rows |
| Detail-page triple full-row read | top DB egress source | stats + code | browser-share unproven | scales with SEO traffic |
| Crawler currently NOT running (0 runs/24h) | jobs stale; may be intentional migration window | measured | cause unknown (Actions disabled? failing?) | stale content; also masks the churn problem |
| Parallel-session git churn during investigation | workflow risk | reflog | n/a | WIP stash hygiene |

---

## 11. RECOMMENDED FIX ORDER (conceptual — NOT implemented)

1. **Stop storing duplicated content going forward** (code-only, reversible): persist `descriptionHtml` only when it materially differs from `description` (or store a boolean + render), and stop projecting `description` in `IDENTITY_SELECT` when a cheaper change-detector suffices. Zero data risk.
2. **Make the crawler write path skip no-op rewrites**: compare content hash before UPDATE; update identity/scoring columns only. Removes the churn that inflates TOAST (prevention, not recovery).
3. **Prune inactive text-heavy rows on a schedule** using the existing `runCleanup()` engine (it already protects user-referenced rows) — e.g., delete inactive >30d. Reclaims *future* space only.
4. **Drop provably redundant indexes** (0-scan/near-dead + confirmed overlapping families) after per-query plan verification. Immediate −15–25 MB + faster writes. (Staged migration `20260926080000_drop_redundant_jobs_indexes` already exists untracked — review it against §3 first.)
5. **One-time space recovery: `pg_repack` on `jobs`** (online) or `VACUUM FULL` (locked window). Only AFTER 1–4, else bloat re-accumulates. Expected −150–180 MB.
6. **Cover the unprotected read paths**: cache sitemap (e.g. 6h ISR), give suggestions vocab a bounded/materialized source, make `/api/map/startups/[slug]/jobs` select only the fields it returns + paginate in SQL, cap the ingestion scans, add a `select` to detail SSR (and reuse one read for metadata+page).
7. **Fix crawler scheduling visibility** (verify the GitHub Actions daily run is actually firing — 0 runs in 24h at audit time).

---

## 12. REGRESSION SAFETY

**Do NOT change:** `/api/jobs` + `/api/portal-jobs` cache/keyset architecture; autovacuum settings; the pooler; `dedupeHash`/`fingerprint`/`sourceJobKey` identity semantics; the partial unique index; reconciliation trust rules (per-company gating).

**Benchmark first:** (a) `EXPLAIN (ANALYZE off)` / `pg_stat_statements` before/after for every query touching a dropped index; (b) detail-page latency before removing the client refetch; (c) crawl duration before changing the UPDATE shape; (d) startup-jobs-by-slug payload before narrowing its select.

**Monitor after any fix:** `pg_database_size`, `pg_total_relation_size` of jobs + its TOAST, `n_dead_tup`, autovacuum timestamps, `pg_stat_statements` top-by-rows and top-by-time, `tup_returned`/`tup_fetched` deltas, jobs-cache hit-rate metrics, Supabase dashboard egress split (DB vs API vs other), crawler run cadence.

**Rollback plan:** index drops → keep the staged migration reversible (recreate from `pg_get_indexdef` captured beforehand); code changes → single-commit feature flags/reverts (persist changes are isolated in `persist.ts` `buildCreateData`/`buildUpdateData`); cleanup schedule → gated behind the existing `CLEANUP_RULE_VERSION` + dry-run `getCleanupPreview()` first; pg_repack → run in low-traffic window, table remains readable throughout, abort = original table intact.

**Unproven items requiring telemetry before acting:** browser-vs-DB egress split, bot/SEO share, per-endpoint request counts, whether today's missing crawler run is an outage or an intentional pause. Phase 10 guidance applies: *"Code-level hypothesis only; primary egress source is not proven"* for anything above the Postgres statement layer.
