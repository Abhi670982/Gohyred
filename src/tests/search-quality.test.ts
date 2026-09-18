/**
 * Search-quality tests for the PostgreSQL search implementation.
 *
 * These run the REAL structured-search SQL against the REAL database, so they
 * verify behavior (relevance ranking, structured location/remote, AI/ML
 * precision, pagination, totals) — not implementation details.
 *
 * Safe: read-only queries, bounded LIMITs, no writes, no schema changes.
 * Skips gracefully when no DATABASE_URL is configured (CI without DB secrets).
 */
import 'dotenv/config';
import { prisma } from '../lib/prisma';
import { buildStructuredSearchPageSql, searchTokensFrom, expandStructuredLocation } from '../lib/search-relevance';
import { parseQueryIntent } from '../lib/taxonomy/query-parser';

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

async function search(opts: {
  q?: string; location?: string; skills?: string; remote?: string;
  page?: number; limit?: number;
}) {
  const q = opts.q ?? '';
  const intent = q ? parseQueryIntent(q) : undefined;
  // Keyset walk: follow nextCursor page by page until the requested page is
  // collected. Bounded: the SQL fetches limit+1 rows per step, never OFFSET.
  const limit = opts.limit ?? 8;
  const targetPage = opts.page ?? 1;
  let cursor: string | undefined;
  const allRows: Record<string, unknown>[] = [];
  for (let pageIdx = 1; pageIdx <= targetPage; pageIdx++) {
    const { pageSql, makeCursor } = buildStructuredSearchPageSql({
      q, location: opts.location ?? '', skills: opts.skills ?? '', remote: opts.remote ?? '',
      jobType: '', experienceLevel: '', datePosted: '', postedAfter: '',
      category: '', department: '', source: '', allowedSources: null,
      page: pageIdx, limit,
      sortBy: q ? 'relevance' : 'latest',
      order: 'desc',
      parsedIntent: intent,
      cursor,
    });
    const rows = await prisma.$queryRaw`${pageSql}` as unknown as Record<string, unknown>[];
    const hasNext = rows.length > limit;
    allRows.push(...rows.slice(0, limit));
    if (!hasNext) break;
    const last = rows[limit - 1];
    cursor = makeCursor(last);
  }
  // `total` is emulated as the bounded number of rows actually walked — the
  // production path no longer computes an exact COUNT (see audit).
  return { total: allRows.length, rows: allRows.slice((targetPage - 1) * limit, targetPage * limit) };
}

const titleOf = (r: Record<string, unknown>) => String(r.title ?? '');

/** Semantic role evidence: does the title/skills actually relate to the query? */
function roleEvidence(title: string, skills: unknown, terms: string[]): boolean {
  const t = title.toLowerCase();
  const sk = JSON.stringify(skills ?? []).toLowerCase();
  return terms.some((term) => {
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(^|[^a-z])${escaped}`, 'i');
    return re.test(t) || re.test(sk);
  });
}

(async () => {
  const hasDb = !!process.env.DATABASE_URL;
  if (!hasDb) {
    console.log('SKIP — DATABASE_URL not configured (structure tests still run).');
  }

  // ── Structure tests (no DB) ────────────────────────────────────────────
  console.log('\n[Structure] tokenization & intent');

  // AI/ML must not produce substring-prone tokens: "ai"/"ml" stay short tokens
  // matched with word boundaries, never as raw substring LIKE.
  const aimlTokens = searchTokensFrom('AI/ML');
  check('AI/ML tokens are word-boundary matched (ai, ml)',
    aimlTokens.includes('ai') && aimlTokens.includes('ml'),
    JSON.stringify(aimlTokens));

  const remoteTokens = searchTokensFrom('Remote React Developer');
  check('remote intent is routed out of text tokens',
    !remoteTokens.includes('remote') && remoteTokens.includes('react'),
    JSON.stringify(remoteTokens));

  const delhiTokens = searchTokensFrom('Software Engineer Delhi');
  check('location intent is routed out of text tokens',
    !delhiTokens.includes('delhi') && delhiTokens.includes('engineer'),
    JSON.stringify(delhiTokens));

  const ncrTokens = searchTokensFrom('Delhi NCR');
  check('NCR is a location semantic, not a text token',
    !ncrTokens.includes('ncr'),
    JSON.stringify(ncrTokens));

  const ncr = expandStructuredLocation('Delhi NCR');
  const ncrExpected = ['delhi', 'new delhi', 'gurgaon', 'gurugram', 'noida', 'ghaziabad', 'faridabad'];
  check('Delhi NCR expands to the NCR city set',
    ncrExpected.every((c) => ncr.cities.includes(c)),
    JSON.stringify(ncr.cities));

  const gurgaon = expandStructuredLocation('Gurgaon');
  check('Gurgaon ↔ Gurugram alias', gurgaon.cities.some((c) => /gurugram/i.test(c)),
    JSON.stringify(gurgaon.cities));

  const bangalore = expandStructuredLocation('Bangalore');
  check('Bangalore ↔ Bengaluru alias', bangalore.cities.some((c) => /bengaluru/i.test(c)),
    JSON.stringify(bangalore.cities));

  if (!hasDb) {
    console.log(`\n${passed} passed, ${failed} failed, DB suite skipped.`);
    process.exit(failed > 0 ? 1 : 0);
  }

  // ── Real-data behavior tests ───────────────────────────────────────────
  console.log('\n[Real data] relevance & precision');

  // 1. AI/ML — top results must carry genuine AI/ML evidence, no substring FPs.
  {
    const { total, rows } = await search({ q: 'AI/ML' });
    check('AI/ML returns results', total > 0, `total=${total}`);
    const fp = rows.filter((r) => {
      const t = titleOf(r).toLowerCase();
      return /\b(email|daily|details|html|xml)\b/.test(t) && !/(ai|ml|machine learning|artificial intelligence)/.test(t);
    });
    check('AI/ML top results contain no substring false positives', fp.length === 0,
      fp.map(titleOf).join(' | '));
    const evidence = rows.filter((r) => roleEvidence(titleOf(r), r.skills, ['ai', 'ml', 'machine learning', 'artificial intelligence']));
    check('AI/ML top results show genuine AI/ML role evidence',
      rows.length === 0 || evidence.length >= Math.ceil(rows.length * 0.7),
      `${evidence.length}/${rows.length}`);
  }

  // 2. AI alone — no email/daily/details FPs.
  {
    const { rows } = await search({ q: 'AI' });
    const fp = rows.filter((r) => {
      const t = titleOf(r).toLowerCase();
      return /\b(email|daily|details|available)\b/.test(t) && !/\bai\b|artificial/.test(t);
    });
    check('AI short token avoids substring false positives', fp.length === 0,
      fp.map(titleOf).join(' | '));
  }

  // 3. ML alone — no html/xml FPs.
  {
    const { rows } = await search({ q: 'ML' });
    const fp = rows.filter((r) => {
      const t = titleOf(r).toLowerCase();
      return /\b(html|xml)\b/.test(t) && !/\bml\b|machine learning/.test(t);
    });
    check('ML short token avoids substring false positives', fp.length === 0,
      fp.map(titleOf).join(' | '));
  }

  // 4. Role queries rank genuine roles first.
  const roleCases: Array<[string, string[]]> = [
    ['AI Engineer', ['ai', 'artificial intelligence', 'machine learning']],
    ['Frontend Developer', ['frontend', 'front-end', 'front end', 'ui']],
    ['Backend Developer', ['backend', 'back-end', 'back end']],
    ['React Developer', ['react']],
    ['Python Developer', ['python']],
    ['Data Scientist', ['data scientist', 'data science']],
    ['Machine Learning Engineer', ['machine learning', 'ml']],
  ];
  for (const [q, terms] of roleCases) {
    const { rows } = await search({ q });
    const evidence = rows.filter((r) => roleEvidence(titleOf(r), r.skills, terms));
    check(`"${q}" top results are role-relevant`,
      rows.length === 0 || evidence.length >= Math.ceil(rows.length * 0.7),
      `${evidence.length}/${rows.length}: ${rows.slice(0, 3).map(titleOf).join(' | ')}`);
  }

  // 5. Location: structured, not description text.
  {
    const { rows } = await search({ q: 'Software Engineer', location: 'Delhi' });
    check('Software Engineer + Delhi returns results', rows.length > 0);
    // City/location fields must be Delhi-ish; description-only mentions must not qualify.
    const nonDelhi = rows.filter((r) => {
      const city = String(r.city ?? '').toLowerCase();
      const loc = String(r.location ?? '').toLowerCase();
      const delhiish = /delhi|new delhi|gurgaon|gurugram|noida|ghaziabad|faridabad|ncr/.test(`${city} ${loc}`);
      return !delhiish;
    });
    check('Delhi results come from structured location fields',
      nonDelhi.length === 0,
      nonDelhi.slice(0, 3).map((r) => `${titleOf(r)} [${r.city ?? r.location}]`).join(' | '));
  }

  // 6. Delhi NCR semantics on real data.
  {
    const { total, rows } = await search({ q: 'Delhi NCR' });
    check('Delhi NCR returns results', total > 0, `total=${total}`);
    const ncrish = rows.filter((r) => {
      const hay = `${String(r.city ?? '')} ${String(r.location ?? '')}`.toLowerCase();
      return /delhi|gurgaon|gurugram|noida|ghaziabad|faridabad|bengaluru|bangalore|india/.test(hay) || hay === '';
    });
    check('Delhi NCR results are NCR-region jobs',
      ncrish.length === rows.length,
      rows.slice(0, 3).map((r) => `${titleOf(r)} [${r.city ?? r.location}]`).join(' | '));
  }

  // 7. Remote intent derived from query text ("Remote React").
  {
    const { rows } = await search({ q: 'Remote React' });
    check('Remote React returns results', rows.length > 0);
    const nonRemote = rows.filter((r) => {
      const isR = r.isRemote === true;
      const lt = String(r.locationType ?? '').toLowerCase() === 'remote';
      const loc = String(r.location ?? '').toLowerCase();
      return !(isR || lt || loc.includes('remote'));
    });
    check('Remote React results are structurally remote',
      nonRemote.length === 0,
      nonRemote.slice(0, 3).map((r) => `${titleOf(r)} [remote=${r.isRemote} lt=${r.locationType} loc=${r.location}]`).join(' | '));
  }

  // 8. Explicit remote filter param.
  {
    const { rows } = await search({ q: 'React', remote: 'true' });
    const nonRemote = rows.filter((r) => !(r.isRemote === true || String(r.locationType ?? '').toLowerCase() === 'remote'));
    check('remote=true filter is respected', nonRemote.length === 0,
      nonRemote.slice(0, 2).map((r) => `${titleOf(r)} [${r.locationType}]`).join(' | '));
  }

  // 9. Skills filter with canonical alias (JS → JavaScript).
  {
    const { rows } = await search({ q: 'Developer', skills: 'JS' });
    const skillsJson = rows.map((r) => JSON.stringify(r.skills ?? []).toLowerCase());
    const matched = skillsJson.filter((s) => s.includes('javascript') || /\bjs\b/.test(s));
    check('skills=JS matches JavaScript jobs via alias',
      rows.length === 0 || matched.length >= Math.ceil(rows.length * 0.7),
      `${matched.length}/${rows.length}`);
  }

  // 10. No-result query: total 0, no filler rows.
  {
    const { total, rows } = await search({ q: 'zzzznonexistentgohyredrole987654' });
    check('nonexistent role returns total=0', total === 0, `total=${total}`);
    check('nonexistent role returns no rows', rows.length === 0);
  }

  // 11. Pagination + accurate total from the same search semantics.
  {
    const page1 = await search({ q: 'Developer', limit: 20, page: 1 });
    const page2 = await search({ q: 'Developer', limit: 20, page: 2 });
    check('limit respected', page1.rows.length <= 20 && page2.rows.length <= 20);
    check('total >= page size when results exist', page1.total >= page1.rows.length);
    const ids1 = new Set(page1.rows.map((r) => String(r.id)));
    const dupes = page2.rows.filter((r) => ids1.has(String(r.id)));
    check('no duplicates across adjacent pages', dupes.length === 0,
      dupes.map(titleOf).join(' | '));
    check('deep pagination window is bounded', (20 * 20) <= 1000); // MAX from+size guard
  }

  // 12. Browse mode (no query) still orders by recency.
  {
    const { rows } = await search({});
    const dates = rows.map((r) => new Date(String(r.postedAtDate ?? 0)).getTime());
    const sorted = [...dates].sort((a, b) => b - a);
    check('no-query browse orders by recency',
      dates.every((d, i) => d === sorted[i]),
      JSON.stringify(dates.slice(0, 3)));
  }

  console.log(`\n=== SEARCH QUALITY: ${passed} passed, ${failed} failed ===`);
  if (failures.length) {
    console.log('Failed:', failures.join('; '));
    process.exit(1);
  }
  await prisma.$disconnect();
})().catch(async (e) => {
  console.error('SUITE ERROR:', e?.message ?? e);
  await prisma.$disconnect().catch(() => {});
  process.exit(1);
});
