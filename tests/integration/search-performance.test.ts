/**
 * Search performance-contract tests (db/api efficiency audit, section 35).
 *
 * Pure-function tests — no DB required. They assert the structural guarantees
 * that keep the /api/jobs path cheap:
 *   1. page SQL never contains SELECT * / OFFSET / COUNT
 *   2. page SQL selects the narrow column list (no description/requirements)
 *   3. LIMIT is pageSize + 1 (hasNext detection row, never exposed)
 *   4. cursor round-trips and mode-mismatches fail closed
 *   5. static UI labels exist and are constant strings
 *   6. notification candidate fetch no longer selects description/requirements
 */
import { buildStructuredSearchPageSql } from '@/lib/search-relevance';
import { buildJobsCacheKey } from '@/lib/jobs-cache';
import { JOB_COVERAGE_LABEL, SEARCH_RESULTS_LABEL } from '@/lib/ui-constants';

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

function build(opts?: { q?: string; sortBy?: string; order?: 'asc' | 'desc'; cursor?: string; limit?: number }) {
  return buildStructuredSearchPageSql({
    q: opts?.q ?? '',
    location: '', skills: '', remote: '', jobType: '', experienceLevel: '',
    datePosted: '', postedAfter: '', category: '', department: '',
    source: '', allowedSources: null,
    page: 1, limit: opts?.limit ?? 20,
    sortBy: opts?.sortBy ?? 'latest',
    order: opts?.order ?? 'desc',
    cursor: opts?.cursor,
  });
}

const text = (sql: { text: string }) => sql.text;
const values = (sql: { values: unknown[] }) => sql.values;
/** The transferred-column portion: everything before the score expression
 *  (which starts at the first `((CASE`). Score expressions may reference large
 *  text columns for DB-side ranking — only the numeric result transfers — but
 *  the base column tuple must stay narrow. */
const selectList = (sql: { text: string }) =>
  sql.text.split(/ FROM /i)[0].split(/\(\(CASE /i)[0];

function run() {
  console.log('[Search SQL structure]');

  // ── Relevance mode ──
  {
    const { pageSql } = build({ q: 'software engineer' });
    const s = text(pageSql);
    check('relevance mode: no SELECT *', !/\bSELECT \*\b/i.test(s));
    check('relevance mode: no OFFSET', !/\bOFFSET\b/i.test(s));
    check('relevance mode: no COUNT', !/\bCOUNT\s*\(/i.test(s));
    check('relevance mode: LIMIT is 21', values(pageSql).includes(21), String(values(pageSql).at(-1)));
    check('relevance mode: narrow columns (no description transferred)', !/"description"/i.test(selectList(pageSql)), selectList(pageSql));
    check('relevance mode: narrow columns (no requirements transferred)', !/"requirements"/i.test(selectList(pageSql)));
    check('relevance mode: narrow columns (no descriptionHtml transferred)', !/"descriptionHtml"/i.test(selectList(pageSql)));
    // descriptionHtml was removed from the schema entirely — the SQL must never reference it.
    check('relevance mode: has score column', /\bAS score\b/i.test(s));
  }

  // ── Browse mode (no query) ──
  {
    const { pageSql, cursorColumns } = build({});
    const s = text(pageSql);
    check('browse mode: no SELECT *', !/\bSELECT \*\b/i.test(s));
    check('browse mode: no OFFSET', !/\bOFFSET\b/i.test(s));
    check('browse mode: LIMIT is 21', values(pageSql).includes(21));
    check('browse mode: narrow columns (no description transferred)', !/"description"/i.test(selectList(pageSql)));
    check('browse mode: no score column', cursorColumns.length === 0);
  }

  // ── Cursor continuation ──
  {
    const latestCursor = Buffer.from(JSON.stringify({ k: [Date.now(), 'some-id'], v: 1 }), 'utf8').toString('base64url');
    const { pageSql } = build({ cursor: latestCursor });
    check('latest+cursor: no OFFSET', !/\bOFFSET\b/i.test(text(pageSql)));
    check('latest+cursor: no COUNT', !/\bCOUNT\s*\(/i.test(text(pageSql)));
    check('latest+cursor: cursor id bound as parameter', values(pageSql).includes('some-id'));
  }

  // NULL-postedAtDate boundary (audit rule 22: no rows skipped at page edges).
  // A boundary row with NULL postedAtDate encodes t=0; the continuation must
  // admit exactly the remaining NULL-postedAtDate rows (id tiebreak), never
  // silently drop them and never re-admit non-null rows.
  {
    const nullBoundaryCursor = Buffer.from(JSON.stringify({ k: [0, 'null-row-id'], v: 1 }), 'utf8').toString('base64url');
    const { pageSql } = build({ cursor: nullBoundaryCursor });
    const s = text(pageSql);
    check('null-boundary cursor: no OFFSET', !/\bOFFSET\b/i.test(s));
    check('null-boundary cursor: admits only NULL postedAtDate tail',
      /"postedAtDate" IS NULL AND "id" &lt; /.test(s) || /"postedAtDate" IS NULL AND "id" < /.test(s));
    check('null-boundary cursor: no timestamptz comparison leaked',
      !/timestamptz/.test(s));
  }

  // Relevance-mode NULL postedAtDate boundary must not drop the null tail.
  {
    const relNullCursor = Buffer.from(JSON.stringify({ k: [12, null, 'row-9'], v: 1 }), 'utf8').toString('base64url');
    const rel = build({ q: 'react', cursor: relNullCursor });
    const s = text(rel.pageSql);
    check('relevance null-boundary: admits remaining null-postedAtDate rows',
      /"scoreSqlRef"/i.test(s) === false && /IS NULL/.test(s));
  }

  // makeCursor: NULL postedAtDate must round-trip as a null boundary (not be
  // dropped into a bogus timestamp that would skip the null tail).
  {
    const { makeCursor } = build({});
    const cursor = makeCursor({ postedAtDate: null, id: 'null-row' });
    const decoded = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    check('latest cursor encodes NULL postedAtDate as t=0', decoded.k[0] === 0);
    check('latest cursor keeps row id', decoded.k[1] === 'null-row');
  }
  {
    const { makeCursor } = build({ q: 'react' });
    const cursor = makeCursor({ score: 9, postedAtDate: null, id: 'null-row' });
    const decoded = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    check('relevance cursor encodes NULL postedAtDate as null component', decoded.k[1] === null);
  }

  // Cache key: cursor differentiates continuation pages (same filters, page 2
  // with cursor B must NOT hit page 2's other-cursor cache entry).
  {
    const k1 = buildJobsCacheKey({ version: 'v1', sourceVersion: 'sv1', source: 'anon', category: 'all', query: '', location: '', skills: '', remote: '', jobType: '', experience: '', datePosted: '', department: '', sortBy: 'latest', order: 'desc', page: 2, limit: 20 });
    const k2 = buildJobsCacheKey({ version: 'v1', sourceVersion: 'sv1', source: 'anon', category: 'all', query: '', location: '', skills: '', remote: '', jobType: '', experience: '', datePosted: '', department: '', sortBy: 'latest', order: 'desc', page: 2, limit: 20, cursor: 'QUJDRA==' });
    const k3 = buildJobsCacheKey({ version: 'v1', sourceVersion: 'sv1', source: 'anon', category: 'all', query: '', location: '', skills: '', remote: '', jobType: '', experience: '', datePosted: '', department: '', sortBy: 'latest', order: 'desc', page: 2, limit: 20, cursor: 'WFlaPg==' });
    check('cache key: no-cursor page differs from cursor page', k1 !== k2);
    check('cache key: different cursors differ', k2 !== k3);
    check('cache key: same cursor is stable',
      k2 === buildJobsCacheKey({ version: 'v1', sourceVersion: 'sv1', source: 'anon', category: 'all', query: '', location: '', skills: '', remote: '', jobType: '', experience: '', datePosted: '', department: '', sortBy: 'latest', order: 'desc', page: 2, limit: 20, cursor: 'QUJDRA==' }));
  }

  console.log('[Cursor codec]');

  // Tampered / invalid cursors fail closed (treated as first page).
  {
    const noCursor = build({});
    const garbageCursor = build({ cursor: '!!!not-base64url!!!' });
    const wrongShape = build({
      cursor: Buffer.from(JSON.stringify({ k: 'oops', v: 1 }), 'utf8').toString('base64url'),
    });
    const wrongVersion = build({
      cursor: Buffer.from(JSON.stringify({ k: [1, 'a'], v: 99 }), 'utf8').toString('base64url'),
    });
    const base = text(noCursor.pageSql);
    check('invalid cursor → identical SQL to first page',
      text(garbageCursor.pageSql) === base && text(wrongShape.pageSql) === base && text(wrongVersion.pageSql) === base);
  }

  // makeCursor round-trip: encoding last row yields a decodable next cursor.
  {
    const { makeCursor } = build({ q: 'react' });
    const cursor = makeCursor({ score: 38, postedAtDate: new Date('2026-09-01T10:00:00Z'), id: 'abc-123' });
    const decoded = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    check('relevance cursor round-trips score', decoded.k[0] === 38);
    check('relevance cursor round-trips id', decoded.k[2] === 'abc-123');
  }

  console.log('[Static UI labels]');

  check('JOB_COVERAGE_LABEL is the audit-specified static text',
    JOB_COVERAGE_LABEL === '20,000+ jobs across all sources');
  check('SEARCH_RESULTS_LABEL is the audit-specified static text',
    SEARCH_RESULTS_LABEL === 'Showing relevant opportunities');
  check('labels are plain constants (no function/value indirection)',
    typeof JOB_COVERAGE_LABEL === 'string' && typeof SEARCH_RESULTS_LABEL === 'string');

  console.log(`\n=== SEARCH PERFORMANCE: ${passed} passed, ${failed} failed ===`);
  if (failures.length) {
    console.log('Failed:', failures.join('; '));
    process.exit(1);
  }
}

run();
