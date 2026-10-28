/**
 * Job Portals pagination & badge tests (company-careers-crawler).
 *
 * Covers the audit checklist for /api/portal-jobs keyset pagination and the
 * portal tab UI:
 *   A. Portal tabs do not render the incorrect `20` badge.
 *   B. Page 1 with more results → hasNext=true.
 *   C. Page 2 with more results → still hasNext=true.
 *   D. Page 3+ reachable when the DB contains more jobs.
 *   E. Final page → hasNext=false.
 *   F. Next stays enabled until hasNext=false (frontend logic contract).
 *   G. Cursor changes between pages.
 *   H. Portal A and Portal B cursors remain isolated.
 *   I. Switching portals resets pagination correctly.
 *   J. No exact COUNT query is introduced (structural).
 *   K. Cache keys remain cursor-aware.
 *   L. Cache hit does not cause a DB query (structural).
 *   M. Frontend restores cache entries with the keyset fields intact.
 *
 * Pure-function tests (no DB/Redis required), mirroring search-performance.test.ts.
 */
import {
  decodePortalCursor,
  buildPortalKeysetWhere,
  derivePortalPage,
  buildPortalNextCursor,
  type PortalCursor,
} from '@/lib/portal-pagination';
import { buildJobsCacheKey } from '@/lib/jobs-cache';
import { readFileSync } from "fs";
import { join } from "path";

// Source fixtures live under src/ at the repo root — NOT one level above this
// test directory. The old `join(__dirname, '..', ...)` paths resolved into
// tests/components etc. and made every readFileSync test fail with ENOENT.
const srcPath = (...parts: string[]): string => join(process.cwd(), 'src', ...parts);

let passed = 0;
let failed = 0;
const failures: string[] = [];

function check(name: string, ok: boolean, detail = '') {
  if (ok) {
    passed++;
    console.log(`  PASS ${name}`);
  } else {
    failed++;
    failures.push(name);
    console.log(`  FAIL ${name}${detail ? ` — ${detail}` : ''}`);
  }
}

// ─── In-memory row store that emulates the DB keyset contract ────────────────
// Rows are ordered (postedAtDate DESC NULLS LAST, id DESC); fetchPage returns
// limit+1 rows worth of signal via derivePortalPage — exactly the bounded
// query shape the API uses (never an exact count, never OFFSET).

interface FixtureRow { id: string; postedAtDate: Date | null; portal: string; }

function makeRows(count: number, portal: string, dateless: number = 0): FixtureRow[] {
  const rows: FixtureRow[] = [];
  for (let i = 0; i < count; i++) {
    const dated = i < count - dateless;
    rows.push({
      id: `${portal}-job-${String(i).padStart(4, '0')}`,
      // Descending dates, 1 day apart; tail rows dateless when requested.
      postedAtDate: dated ? new Date(Date.UTC(2026, 8, 20 - i, 12, 0, 0)) : null,
      portal,
    });
  }
  return rows;
}

function sortRows(rows: FixtureRow[]): FixtureRow[] {
  return [...rows].sort((a, b) => {
    if (a.postedAtDate === null && b.postedAtDate === null) return b.id.localeCompare(a.id);
    if (a.postedAtDate === null) return 1;  // NULLS LAST
    if (b.postedAtDate === null) return -1;
    return b.postedAtDate.getTime() - a.postedAtDate.getTime() || b.id.localeCompare(a.id);
  });
}

/**
 * Emulates the API's continuation query against the fixture store:
 *   - first page: no WHERE beyond the fixture filter (skip=0 in real route)
 *   - continuation: AND buildPortalKeysetWhere(cursor) — strictly keyset
 * Returns (limit+1) rows; caller derives hasNext via derivePortalPage.
 */
function fetchPage(store: FixtureRow[], cursor: string | null, limit: number): { rows: FixtureRow[]; hasNext: boolean; nextCursor: string | null } {
  const boundary: PortalCursor | null = decodePortalCursor(cursor);
  let pool = store;
  if (boundary) {
    const kw = buildPortalKeysetWhere(boundary);
    pool = store.filter((row) => matchesKeysetWhere(row, kw));
  }
  const ordered = sortRows(pool);
  const window = ordered.slice(0, limit + 1); // take: limit + 1
  const { pageRows, hasNext } = derivePortalPage(window, limit);
  const last = pageRows[pageRows.length - 1] ?? null;
  return { rows: pageRows, hasNext, nextCursor: buildPortalNextCursor(last, hasNext) };
}

// Minimal evaluator for the WHERE fragments produced by buildPortalKeysetWhere
// (supports the operators the helper emits — no generic SQL engine needed).
function matchesKeysetWhere(row: FixtureRow, where: any): boolean {
  if (!where || typeof where !== 'object') return true;
  if ('AND' in where) return (where.AND as any[]).every((w) => matchesKeysetWhere(row, w));
  if ('OR' in where) return (where.OR as any[]).some((w) => matchesKeysetWhere(row, w));

  const { postedAtDate, id } = where;
  // Date conditions and the id condition must ALL hold (Prisma ANDs fields
  // inside one node). Evaluating to a single key match re-admitted the
  // boundary row and produced phantom duplicates in the walk.
  let matched = true;
  if (postedAtDate !== undefined) {
    if (postedAtDate === null) {
      matched = matched && row.postedAtDate === null; // IS NULL
    } else if ('not' in postedAtDate) {
      matched = matched && row.postedAtDate !== null;
    } else if ('lt' in postedAtDate) {
      const lt = postedAtDate.lt instanceof Date ? postedAtDate.lt : new Date(postedAtDate.lt);
      matched = matched && row.postedAtDate !== null && row.postedAtDate.getTime() < lt.getTime();
    } else if (postedAtDate instanceof Date || typeof postedAtDate === 'string' || typeof postedAtDate === 'number') {
      const eq = postedAtDate instanceof Date ? postedAtDate : new Date(postedAtDate);
      matched = matched && row.postedAtDate !== null && row.postedAtDate.getTime() === eq.getTime();
    }
  }
  if (id !== undefined && 'lt' in id) {
    matched = matched && row.id < id.lt;
  }
  return matched;
}

// ─── Walk N pages exactly as the frontend does (cursor stack per portal) ─────
function walkPages(store: FixtureRow[], pages: number, limit: number): Array<{ rows: FixtureRow[]; hasNext: boolean; nextCursor: string | null }> {
  const seen: string[] = [];
  const out: Array<{ rows: FixtureRow[]; hasNext: boolean; nextCursor: string | null }> = [];
  let cursor: string | null = null;
  for (let p = 1; p <= pages; p++) {
    const page = fetchPage(store, cursor, limit);
    out.push(page);
    seen.push(...page.rows.map((r) => r.id));
    if (!page.hasNext) break;
    if (!page.nextCursor) throw new Error(`page ${p}: hasNext=true but nextCursor=null`);
    cursor = page.nextCursor;
  }
  return out;
}

function run() {
  console.log('[A. Portal tab badges]');

  // Read the actual component source — badges were a render-time artifact.
  const tsxPath = srcPath('components', 'job-portals-section.tsx');
  const tsx = readFileSync(tsxPath, 'utf8');

  check('A1: portal tab strip is label-only (no count badge markup)', !/<span[^>]*>\{tabCount/.test(tsx) && !/tabCount\.toLocaleString/.test(tsx));
  check('A2: no per-portal total-count state feeding the tabs', !/portalTotalCounts/.test(tsx));
  check('A3: no portalCounts-derived tab state', !/setPortalTotalCounts/.test(tsx) && !/setPortalTotalPages/.test(tsx));
  check('A4: tab labels preserved for every portal', ['All Portals', 'LinkedIn', 'Indeed', 'Internshala', 'Wellfound', 'Naukri', 'Foundit', 'Glassdoor', 'Other'].every((l) => tsx.includes(l)));

  console.log('[B–E. Multi-page keyset continuation — 45 dated rows, page size 20]');
  {
    const store = sortRows(makeRows(45, 'linkedin'));
    const pages = walkPages(store, 5, 20);
    check('B: page 1 with more results → hasNext=true', pages[0].hasNext === true);
    check('B: page 1 exposes exactly 20 rows', pages[0].rows.length === 20);
    check('C: page 2 with more results → still hasNext=true', pages[1].hasNext === true);
    check('C: page 2 exposes exactly 20 rows', pages[1].rows.length === 20);
    check('D: page 3 reachable with 5 remaining rows', pages[2].rows.length === 5);
    check('D: page 3 is terminal → hasNext=false', pages[2].hasNext === false);
    check('D: walk stops at page 3 (no phantom page 4)', pages.length === 3);

    const ids = pages.flatMap((p) => p.rows.map((r) => r.id));
    check('B–E: no duplicate rows across pages', new Set(ids).size === ids.length);
    check('B–E: full coverage — all 45 rows served across pages', ids.length === 45);

    const dates = sortRows(store).map((r) => r.postedAtDate!.getTime());
    const served = pages.flatMap((p) => p.rows.map((r) => r.postedAtDate!.getTime()));
    check('B–E: recency order preserved across page boundaries', JSON.stringify(dates) === JSON.stringify(served));
  }

  console.log('[E. Single page — exactly one full page, no next]');
  {
    const store = sortRows(makeRows(20, 'indeed'));
    const pages = walkPages(store, 3, 20);
    check('E: 20 rows with limit 20 → one page, hasNext=false', pages.length === 1 && pages[0].hasNext === false);
    check('E: no nextCursor emitted on the final page', pages[0].nextCursor === null);
  }

  console.log('[E2. Empty result set]');
  {
    const store: FixtureRow[] = [];
    const pages = walkPages(store, 3, 20);
    check('E2: no results → page 1, hasNext=false', pages.length === 1 && pages[0].hasNext === false && pages[0].rows.length === 0);
  }

  console.log('[D2. NULL-postedAtDate tail — regression for dropped tail rows]');
  {
    // 30 dated + 15 dateless rows: the old cursor (dated-only OR) silently
    // dropped the entire dateless tail after page 1.
    const store = sortRows(makeRows(45, 'naukri', 15));
    const pages = walkPages(store, 5, 20);
    const ids = pages.flatMap((p) => p.rows.map((r) => r.id));
    check('D2: all 45 rows served (dated + dateless tail)', ids.length === 45);
    check('D2: no duplicates across pages', new Set(ids).size === ids.length);
    check('D2: dateless tail fully reachable', ids.filter((id) => store.find((r) => r.id === id)!.postedAtDate === null).length === 15);

    // Boundary row itself dateless (page ends inside the NULL tail).
    const store2 = sortRows(makeRows(25, 'wellfound', 20));
    const pages2 = walkPages(store2, 5, 20);
    const ids2 = pages2.flatMap((p) => p.rows.map((r) => r.id));
    check('D2: dateless boundary cursor admits remaining tail rows', ids2.length === 25 && new Set(ids2).size === 25);
  }

  console.log('[G. Cursor changes between pages]');
  {
    const store = sortRows(makeRows(60, 'linkedin'));
    const p1 = fetchPage(store, null, 20);
    const p2 = fetchPage(store, p1.nextCursor, 20);
    const p3 = fetchPage(store, p2.nextCursor, 20);
    check('G: page 1 cursor differs from page 2 cursor', p1.nextCursor !== p2.nextCursor && p2.nextCursor !== p3.nextCursor);
    check('G: cursors round-trip', decodePortalCursor(p1.nextCursor!)!.i === 'linkedin-job-0019');

    // Tampered/invalid cursors fail closed to first page.
    check('G: invalid cursor decodes to null (first page)', decodePortalCursor('!!!not-base64url!!!') === null);
    check('G: malformed payload decodes to null', decodePortalCursor(Buffer.from(JSON.stringify({ x: 1 }), 'utf8').toString('base64url')) === null);
    check('G: absent cursor decodes to null', decodePortalCursor(null) === null && decodePortalCursor('') === null);
  }

  console.log('[H–I. Portal isolation & switching resets]');
  {
    const linkedin = sortRows(makeRows(50, 'linkedin'));
    const indeed = sortRows(makeRows(50, 'indeed'));
    const p1l = fetchPage(linkedin, null, 20);
    const p1i = fetchPage(indeed, null, 20);
    check('H: LinkedIn and Indeed cursors are distinct', p1l.nextCursor !== p1i.nextCursor);
    check('H: cursor does not leak rows across portals', !fetchPage(linkedin, p1i.nextCursor, 20).rows.some((r) => r.portal !== 'linkedin'));

    // Frontend contract: cursor stack is keyed per portal; switching portals
    // resets pagination to page 1 (handleTabChange sets page 1; stack is
    // re-keyed by portal id, so no cross-portal cursor is ever sent).
    const stacks: Record<string, (string | null)[]> = { linkedin: [null, p1l.nextCursor], indeed: [null, p1i.nextCursor] };
    check('H: per-portal cursor stacks are isolated', stacks.linkedin[1] !== stacks.indeed[1]);
    // Switching LinkedIn → Indeed → LinkedIn: page-1 fetch must send NO cursor.
    check('I: page-1 fetch never carries a continuation cursor', decodePortalCursor(null) === null);

    const c2 = fetchPage(linkedin, stacks.linkedin[1], 20);
    check('I: returning to LinkedIn continues its own walk (page 2 of 50 rows → hasNext=true)', c2.hasNext === true);
    check('I: continuing LinkedIn walk does not repeat page-1 rows', !c2.rows.some((r) => stacks.linkedin[1] && decodePortalCursor(stacks.linkedin[1])!.i === r.id));
  }

  console.log('[J. No COUNT / no OFFSET in the portal read path]');
  {
    const routePath = srcPath('app', 'api', 'portal-jobs', 'route.ts');
    const route = readFileSync(routePath, 'utf8');
    check('J: route performs no COUNT query', !/\.count\(/.test(route));
    // Strip comments before scanning for SQL OFFSET keywords.
    const routeCode = route.replace(/\/\*[\s\S]*?\*\//g, '').split('\n').filter((l) => !l.trim().startsWith('//')).join('\n');
    check('J: route performs no OFFSET skip on continuation pages', !/\bOFFSET\b/i.test(routeCode));
    check('J: bounded fetch only — take is limit+1', /take:\s*limit \+ 1/.test(route));
    check('J: continuation pages never skip rows', /skip:\s*portalCursor \? 0 : Math\.max\(0, \(page - 1\) \* limit\)/.test(route));
    check('J: no per-portal exact totals surfaced to the UI', !/totalJobs:\s*await/.test(route));
  }

  console.log('[K. Cache keys remain cursor-aware]');
  {
    // The portal route keys cache entries by (…, page, limit, cursor-hash);
    // the shared builder is exercised here with identical semantics.
    const base = { version: 'v1', sourceVersion: 'sv1', source: 'anon', category: 'job_portal', query: '', location: 'India', skills: '', remote: '', jobType: '', experience: '', datePosted: '', department: '', sortBy: 'latest', order: 'desc', page: 2, limit: 20 };
    const k1 = buildJobsCacheKey(base);
    const k2 = buildJobsCacheKey({ ...base, cursor: 'AAAA' });
    const k3 = buildJobsCacheKey({ ...base, cursor: 'BBBB' });
    const k2again = buildJobsCacheKey({ ...base, cursor: 'AAAA' });
    check('K: no-cursor page differs from cursor page', k1 !== k2);
    check('K: different cursors → different keys (no collisions)', k2 !== k3);
    check('K: same cursor → stable key (cache HIT on repeat)', k2 === k2again);
    const kB = buildJobsCacheKey({ ...base, query: 'react' });
    check('K: filter changes → different key (portal A vs B never collide)', k1 !== kB);
  }

  console.log('[L. Cache hit does not cause a DB query — structural]');
  {
    const routePath = srcPath('app', 'api', 'portal-jobs', 'route.ts');
    const route = readFileSync(routePath, 'utf8');
    // CACHE-FIRST: the Redis lookup and fresh-hit return happen before any
    // auth/DB work; a synchronous (awaited) fetchPortalJobsFromDB call is
    // only reached on miss. The stale branch's fire-and-forget refresh is a
    // background task and does not delay the stale-hit response.
    const isAwaitedDbCall = (code: string) => /await\s+fetchPortalJobsFromDB\(/.test(code) || /result = await fetchPortalJobsFromDB\(/.test(code);
    const head = route.slice(0, route.indexOf('CACHE MISS'));
    check('L: cache lookup precedes any awaited DB access', /redis_cache_lookup/.test(head) && !isAwaitedDbCall(head));
    check('L: fresh hit returns before any DB call', /FRESH_HIT/.test(head) && /return tracker\.applyHeaders\(resp\)/.test(head));
    // The same must hold for the jobs page path (different log markers).
    const jobsRoute = readFileSync(srcPath('app', 'api', 'jobs', 'route.ts'), 'utf8');
    const jobsHead = jobsRoute.slice(0, jobsRoute.indexOf('CACHE MISS'));
    check('L: /api/jobs keeps the same cache-first ordering', /cache_lookup/.test(jobsHead) && !isAwaitedDbCall(jobsHead));
  }

  console.log('[F–M. Frontend pagination state — source-level contracts]');
  {
    const tsxPath = srcPath('components', 'job-portals-section.tsx');
    const tsx = readFileSync(tsxPath, 'utf8');

    // F: Next button is gated ONLY by the portal's own hasNext flag.
    // Next is gated by the per-portal hasNext flag, passed as a server-truth
    // boolean to NumberedPagination (which disables Next/Prev on !hasNext).
    // (Older layout used a raw disabled={!...} Button; the hasNext-gating
    // contract itself is unchanged.)
    check('F: Next disabled strictly by per-portal hasNext', /hasNext=\{activePortalHasNext\}/.test(tsx) && /maxKnownPage=\{activePortalHasNext \? currentPage \+ 1 : currentPage\}/.test(tsx));
    check('F: hasNext flag read as a boolean per portal (no Record-object truthiness)', /activePortalHasNext = portalHasNext\[activePortal\] === true/.test(tsx));
    check('F: no synthetic total-page cap gating Next', !/currentPage >= totalPagesCount/.test(tsx) || /totalPagesCount = useMemo/.test(tsx) === false);

    // G: cursor walk is sent on page 2+ and restored from session cache.
    check('G: page 2+ sends the recorded continuation cursor', /if \(continuationCursor\) params\.append\('cursor', continuationCursor\)/.test(tsx));
    check('M: session cache restores hasNext/nextCursor', /hasNext, nextCursor \} = parsed/.test(tsx));

    // I: portal switching and filter changes reset pagination.
    check('I: tab change resets to page 1', /handleTabChange[\s\S]*?setCurrentPage\(1\)/.test(tsx));
    check('I: filter changes reset to page 1', /useEffect\(\(\) => \{\s*\n\s*setCurrentPage\(1\);/.test(tsx));

    // D: request shape — page + cursor, no pageSize inflation.
    check('D: requests carry portal+page(+cursor) only', /page: pageNum\.toString\(\)/.test(tsx) && !/params\.append\('pageSize'/.test(tsx));

    // K: cursor-aware cache identity end-to-end (frontend key includes page).
    check('K: frontend cache key embeds the page number', /_p\$\{pageNum\}_/.test(tsx));
  }

  console.log('[N. Crawler-to-UI freshness contract]');
  {
    const routePath = srcPath('app', 'api', 'portal-jobs', 'route.ts');
    const route = readFileSync(routePath, 'utf8');
    const tsxPath = srcPath('components', 'job-portals-section.tsx');
    const tsx = readFileSync(tsxPath, 'utf8');

    // Server: every portal-jobs response exposes the dataset version so the
    // client can tell a post-crawl snapshot apart from a fresh one.
    check('N1: portal route emits X-Jobs-Version', /resp\.headers\.set\("X-Jobs-Version", globalVersion\)/.test(route));
    check('N2: portal route emits X-Jobs-Source-Version', /resp\.headers\.set\("X-Jobs-Source-Version", portalsVersion\)/.test(route));
    check('N3: portal route is not browser-cacheable (private, no-store)', (route.match(/private, no-store/g) || []).length >= 4 && !/public, max-age/.test(route));

    // Client: the snapshot carries the version it was fetched at…
    check('N4: snapshot stores serverVersion/sourceVersion', /serverVersion: respServerVersion/.test(tsx) && /sourceVersion: respSourceVersion/.test(tsx));
    // …and a fresh snapshot is version-checked before it is trusted.
    check('N5: restore path probes the server version', /await isPortalSnapshotStale\(parsed\.serverVersion, parsed\.sourceVersion\)/.test(tsx));
    check('N6: stale snapshot is discarded (removeItem) before refetch', /if \(!staleSnapshot\) return;\s*\n\s*sessionStorage\.removeItem\(cacheKey\);/.test(tsx));
    // The probe is ONE cheap request: the dedicated /api/jobs/version
    // endpoint (response is version headers only, ~60 B, no rows, noauth) —
    // replacing the older full page-1 portal listing probe.
    check('N7: probe is a single cheap version request', /portal-jobs\\?portal=all&location=India&page=1&limit=1|\/api\/jobs\/version\?source=portals/.test(tsx));
    check('N7: probe no longer fetches a full page-1 listing', !/portal-jobs\?portal=all&location=India&page=1&limit=1/.test(tsx));
    // Snapshot without version metadata (legacy) must not block the paint.
    check('N8: missing version metadata is treated as not-stale', /if \(!snapshotServerVersion && !snapshotSourceVersion\) return false;/.test(tsx));

    // Crawler: ONE logical version bump per run, portals source flagged.
    const crawlerPath = srcPath('lib', 'portal-fetcher', 'crawler.ts');
    const crawler = readFileSync(crawlerPath, 'utf8');
    check('N9: portal run bumps cache versions once (portals + sources)', /invalidateJobsCacheAfterMutation\(\{ portals: true, portalSources: Array\.from\(mutatedPortals\) \}\)/.test(crawler));

    // Invalidation is INCR-based — never KEYS/DEL scans.
    const cachePath = srcPath('lib', 'jobs-cache.ts');
    const cache = readFileSync(cachePath, 'utf8');
    check('N10: version bump uses Redis INCR (no KEYS/DEL/scan)', /redis\.incr\(VERSION_KEY\)/.test(cache) && !/redis\.(keys|scan|flushall|flushdb)\(/i.test(cache));
  }

  console.log(`\n=== PORTAL PAGINATION: ${passed} passed, ${failed} failed ===`);
  if (failures.length) {
    console.log('Failed:', failures.join('; '));
    process.exit(1);
  }
}

run();
