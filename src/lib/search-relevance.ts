/**
 * Postgres-compatible search relevance utilities (pure functions, no DB I/O).
 *
 * Fixes the audited defects of substring `contains` search while staying on
 * the existing Postgres + Redis architecture (no external search engine):
 *
 *  - Short tokens (≤3 chars: ai, ml, go, r, c, c++) match WHOLE WORDS via
 *    word-boundary regex and NEVER search arbitrary description text — only
 *    title/skills/department. This kills the "email/html/xml/daily"
 *    false-positive class for AI/ML.
 *  - Location and work-mode words found in the free-text query are routed to
 *    their structured filters and removed from the text query, so
 *    "Software Engineer Delhi" can never match "Delhi" inside a description.
 *  - Ranking (when a search query exists) is a weighted SQL expression:
 *    exact title > title phrase > title tokens > skills > department/category
 *    > company > description (very low). Browsing (no query) keeps recency.
 *  - Zero results stay zero: no page-filling fallback.
 *
 * All functions are deterministic and pure; the SQL expression is built as a
 * parameterized Prisma raw fragment (values bound, never string-interpolated
 * from user input).
 */

import { Prisma } from "@prisma/client";
import { SEARCH_INTENT_STOP_WORDS, parseQueryIntent, type ParsedQueryIntent } from "@/lib/taxonomy";
import { expandLocationTerms } from "@/lib/location-aliases";

// ─── Tokenization ────────────────────────────────────────────────────────────

/** Escape a string for literal use inside a RegExp. */
function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Remove a literal phrase from text (case-insensitive). */
function removePhrase(text: string, phrase: string): string {
  if (!phrase) return text;
  return text.replace(new RegExp(escapeRegex(phrase), "gi"), " ");
}

/**
 * Meaningful role/skill tokens from the free-text query.
 * Location and work-mode words are routed to structured filters instead.
 * Self-sufficient: derives intent when the caller did not supply it.
 */
export function searchTokensFrom(q: string, intent?: ParsedQueryIntent): string[] {
  let text = q || "";
  if (!text.trim()) return [];

  // "Delhi NCR" is a location semantic, not a text token — detect on the raw
  // query BEFORE the parser's normalized location strips the "Delhi" word.
  const ncrMentioned = /\bncr\b/i.test(text);

  const resolved = intent ?? parseQueryIntent(text);
  if (resolved?.location) {
    // The parser normalizes locations ("Delhi" → "Delhi, India"), so strip the
    // normalized phrase AND each of its words from the free-text query.
    text = removePhrase(text, resolved.location);
    for (const word of resolved.location.split(/[^a-zA-Z]+/)) {
      if (word.length > 1) text = removePhrase(text, word);
    }
  }
  if (resolved?.workMode) {
    text = text.replace(/\b(remote|hybrid|onsite|work\s+from\s+home|wfh)\b/gi, " ");
  }

  const stop = new Set<string>(SEARCH_INTENT_STOP_WORDS as unknown as Iterable<string>);
  return Array.from(
    new Set(
      text
        .split(/[^a-zA-Z0-9+#.]+/)
        .map((t) => t.toLowerCase())
        .filter((t) => t.length > 0 && !stop.has(t) && !(ncrMentioned && t === "ncr"))
    )
  );
}

// ─── Location semantics ──────────────────────────────────────────────────────

/**
 * Delhi NCR semantics (documented product definition): the NCR city set.
 * "Delhi NCR" matches these structured cities; it never becomes a free-text
 * match on the word "ncr".
 */
export const DELHI_NCR_CITIES = [
  "delhi", "new delhi", "gurgaon", "gurugram", "noida", "ghaziabad", "faridabad",
];

/** Skills commonly stored under variant spellings — expand filter terms conservatively. */
export const SKILL_FILTER_ALIASES: Record<string, string[]> = {
  js: ["javascript"],
  ts: ["typescript"],
  reactjs: ["react"],
  nodejs: ["node.js", "nodejs"],
  node: ["node.js", "nodejs"],
  golang: ["go"],
  ml: ["machine learning"],
};

/** Extract the location intent from a free-text query, if any. */
export function extractQueryLocation(q: string, intent?: ParsedQueryIntent): string | null {
  if (!q?.trim()) return null;
  const resolved = intent ?? parseQueryIntent(q);
  return resolved?.location ?? null;
}

/** Extract remote/hybrid work-mode intent from a free-text query, if any. */
export function extractQueryWorkMode(q: string, intent?: ParsedQueryIntent): string | null {
  if (!q?.trim()) return null;
  const resolved = intent ?? parseQueryIntent(q);
  return resolved?.workMode ?? null;
}

/**
 * Expand a raw location into the structured city names to match against
 * city/location fields. Includes alias expansion (Bangalore ↔ Bengaluru,
 * Gurgaon ↔ Gurugram, Delhi ↔ New Delhi, …) and Delhi-NCR semantics.
 */
export function expandStructuredLocation(rawLocation: string): { cities: string[]; includeNcr: boolean } {
  const loc = (rawLocation || "").trim();
  if (!loc) return { cities: [], includeNcr: false };
  const lower = loc.toLowerCase();

  let cities: string[];
  try {
    // Reuse the existing alias module; fall back to the raw value on failure.
    cities = expandLocationTerms(loc);
  } catch {
    cities = [loc];
  }

  const includeNcr = lower.includes("ncr");
  if (includeNcr) {
    for (const c of DELHI_NCR_CITIES) if (!cities.includes(c)) cities.push(c);
  }
  return { cities, includeNcr };
}

// ─── Relevance query builder ─────────────────────────────────────────────────

export interface RelevanceQueryInput {
  q: string;
  parsedIntent?: ParsedQueryIntent;
  /** Explicit skills filter terms (already canonicalized) — boost matching jobs. */
  skillFilterTerms?: string[];
  /** Optional SQL table prefix for column refs ("" or `"Job".`). */
  colPrefix?: string;
}

export interface RelevanceQuery {
  /** Parameterized SQL boolean expression (Prisma raw fragment). */
  candidateWhere: Prisma.Sql;
  /** Weighted scoring expression for ORDER BY (full score, includes description). */
  scoreSql: Prisma.Sql;
  /**
   * Score WITHOUT the description components.
   *
   * This is the ordering/selection key. Because it never touches the TOASTed
   * `description` column it is cheap enough to evaluate for every candidate
   * row, so it is safe to use in the inner ORDER BY that bounds the result set
   * (see buildStructuredSearchPageSql).
   */
  cheapScoreSql: Prisma.Sql;
  /**
   * Description-only contribution (1 point per long token + 1 for the full
   * query phrase). Split out from cheapScoreSql so it can be applied AFTER the
   * candidate set has been bounded, instead of once per candidate row.
   */
  descriptionBonusSql: Prisma.Sql;
  /** Tokens actually used for text matching (for logging/tests). */
  tokens: string[];
}

function sanitizeLikeTerm(t: string): string {
  return t.replace(/[%_]/g, "");
}

/**
 * Build the candidate WHERE + score expression for a free-text job search.
 *
 * Field weights (descending): exact title 60, title phrase 30, title token 8
 * (short tokens 5), skills 6 (short 4), department/category 4 (short exact 3),
 * company 2, full-query description phrase 1. Short tokens never touch
 * description; long-token description hits score only 1 so they can never
 * outrank title/skill matches.
 */
export function buildRelevanceQuery(input: RelevanceQueryInput): RelevanceQuery {
  const prefix = input.colPrefix ?? `"Job".`;
  // MUST be a raw fragment: a plain string would be bound as a *value* parameter.
  const C = (col: string) => Prisma.raw(`${prefix}"${col}"`);

  const intent = input.parsedIntent ?? (input.q?.trim() ? parseQueryIntent(input.q) : undefined);
  const tokens = searchTokensFrom(input.q, intent);
  const roleText = (input.q || "").trim();

  if (tokens.length === 0) {
    // Pure location/remote/browsing queries: no text relevance — structured
    // filters define the candidate set; ordering falls back to recency.
    return {
      candidateWhere: Prisma.empty,
      scoreSql: Prisma.empty,
      cheapScoreSql: Prisma.empty,
      descriptionBonusSql: Prisma.empty,
      tokens,
    };
  }

  const shortTokenTerms = tokens.filter((t) => t.length <= 3).map(sanitizeLikeTerm);
  const longTokenTerms = tokens.filter((t) => t.length > 3).map(sanitizeLikeTerm);

  const candidateParts: Prisma.Sql[] = [];

  // Short tokens: word-boundary regex on title/skills, exact department match.
  for (const t of shortTokenTerms) {
    candidateParts.push(
      Prisma.sql`(${C("title")} ~* ${`(\\m${t}\\M)`} OR ${C("skills")}::text ~* ${`(\\m${t}\\M)`} OR UPPER(COALESCE(${C("department")}, '')) = ${t.toUpperCase()})`
    );
  }

  // Long tokens: substring ILIKE on title/skills/company/department.
  for (const t of longTokenTerms) {
    const like = `%${t}%`;
    candidateParts.push(
      Prisma.sql`(${C("title")} ILIKE ${like} OR ${C("skills")}::text ILIKE ${like} OR ${C("company")} ILIKE ${like} OR UPPER(COALESCE(${C("department")}, '')) LIKE ${`%${t.toUpperCase()}%`})`
    );
  }

  const candidateWhere = Prisma.sql`(${Prisma.join(candidateParts, " OR ")})`;

  // ── Scoring ──
  // `cheapScoreParts` never references `description`, so evaluating it for every
  // candidate row costs nothing beyond title/skills/company/department.
  const scoreParts: Prisma.Sql[] = [];

  // Exact normalized title / title phrase containment
  scoreParts.push(Prisma.sql`(CASE WHEN LOWER(${C("title")}) = ${roleText.toLowerCase()} THEN 60 ELSE 0 END)`);
  scoreParts.push(Prisma.sql`(CASE WHEN ${C("title")} ILIKE ${`%${roleText}%`} THEN 30 ELSE 0 END)`);

  // Long tokens: title 8, skills 6, company 2 (description is scored separately)
  for (const t of longTokenTerms) {
    const like = `%${t}%`;
    scoreParts.push(Prisma.sql`(CASE WHEN ${C("title")} ILIKE ${like} THEN 8 ELSE 0 END)`);
    scoreParts.push(Prisma.sql`(CASE WHEN ${C("skills")}::text ILIKE ${like} THEN 6 ELSE 0 END)`);
    scoreParts.push(Prisma.sql`(CASE WHEN ${C("company")} ILIKE ${like} THEN 2 ELSE 0 END)`);
  }

  // Short tokens: title 5, skills 4, department exact 3 (never description)
  for (const t of shortTokenTerms) {
    const wordRx = `(\\m${t}\\M)`;
    scoreParts.push(Prisma.sql`(CASE WHEN ${C("title")} ~* ${wordRx} THEN 5 ELSE 0 END)`);
    scoreParts.push(Prisma.sql`(CASE WHEN ${C("skills")}::text ~* ${wordRx} THEN 4 ELSE 0 END)`);
    scoreParts.push(Prisma.sql`(CASE WHEN UPPER(COALESCE(${C("department")}, '')) = ${t.toUpperCase()} THEN 3 ELSE 0 END)`);
  }

  // Canonical skill boost from the taxonomy parser (e.g. "react developer" → react)
  if (intent?.skills && intent.skills.length > 0) {
    for (const s of intent.skills) {
      const v = sanitizeLikeTerm(String(s).toLowerCase());
      scoreParts.push(Prisma.sql`(CASE WHEN ${C("skills")}::text ILIKE ${`%${v}%`} THEN 4 ELSE 0 END)`);
    }
  }

  // Explicit skill-filter terms also contribute to ranking
  if (input.skillFilterTerms && input.skillFilterTerms.length > 0) {
    for (const s of input.skillFilterTerms) {
      const v = sanitizeLikeTerm(String(s).toLowerCase());
      scoreParts.push(Prisma.sql`(CASE WHEN ${C("skills")}::text ILIKE ${`%${v}%`} THEN 4 ELSE 0 END)`);
    }
  }

  const cheapScoreSql = Prisma.sql`(${Prisma.join(scoreParts, " + ")})`;

  // ── Description scoring (deliberately isolated) ──
  // `description` is a large TOASTed column: every ILIKE against it forces a
  // detoast of the full text. Long tokens score 1 each and the full-query
  // phrase another 1 — the weakest signals in the ranking, deliberately unable
  // to outrank a title/skill match. Because they are split out here they are
  // applied ONLY to the already-bounded candidate page (see
  // buildStructuredSearchPageSql) instead of once per candidate row.
  const descriptionParts: Prisma.Sql[] = [];
  for (const t of longTokenTerms) {
    descriptionParts.push(Prisma.sql`(CASE WHEN ${C("description")} ILIKE ${`%${t}%`} THEN 1 ELSE 0 END)`);
  }
  // Full-query phrase hit in description is a weak signal: enough to order
  // description-only jobs among themselves, never above title/skills matches.
  descriptionParts.push(Prisma.sql`(CASE WHEN ${C("description")} ILIKE ${`%${roleText}%`} THEN 1 ELSE 0 END)`);
  const descriptionBonusSql = Prisma.sql`(${Prisma.join(descriptionParts, " + ")})`;

  const scoreSql = Prisma.sql`(${cheapScoreSql} + ${descriptionBonusSql})`;

  return { candidateWhere, scoreSql, cheapScoreSql, descriptionBonusSql, tokens };
}

// ─── Skill filter canonicalization ───────────────────────────────────────────

/** Canonicalize a skills-filter CSV into matched terms (alias expansion). */
export function canonicalSkillFilter(skillsCsv: string): { terms: string[]; variations: string[] } {
  const list = skillsCsv.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  const terms: string[] = [];
  const variations: string[] = [];
  for (const skill of list) {
    terms.push(skill);
    variations.push(skill, skill.toLowerCase(), skill.toUpperCase());
    variations.push(skill.charAt(0).toUpperCase() + skill.slice(1).toLowerCase());
    for (const alias of SKILL_FILTER_ALIASES[skill] ?? []) {
      if (!terms.includes(alias)) terms.push(alias);
      variations.push(alias, alias.toUpperCase(), alias.charAt(0).toUpperCase() + alias.slice(1));
    }
  }
  return { terms: Array.from(new Set(terms)), variations: Array.from(new Set(variations)) };
}

// ─── Structured search SQL (filters + relevance in one query) ────────────────

export interface StructuredSearchParams {
  q: string;
  location: string;
  skills: string;
  remote: string;
  jobType: string;
  experienceLevel: string;
  datePosted: string;
  postedAfter: string;
  category: string; // COMPANY_CAREER | JOB_PORTAL | ""
  department: string;
  /** Requested sources CSV (raw). */
  source: string;
  /** Permission-clamped source list; null = unrestricted (verified Pro). */
  allowedSources: string[] | null;
  page: number;
  limit: number;
  /** "latest" | "oldest" | "relevance" */
  sortBy: string;
  order: "asc" | "desc";
  parsedIntent?: ParsedQueryIntent;
}

function inList(values: string[]): Prisma.Sql {
  return Prisma.sql`IN (${Prisma.join(values.map((v) => Prisma.sql`${v}`))})`;
}

/**
 * Build ONE parameterized SQL query pair (page + exact total) implementing the
 * full /api/jobs search semantics on Postgres:
 *  - lifecycle (active, unexpired) mirrors getActiveJobWhereClause()
 *  - permission-clamped sources as a hard filter
 *  - structured location (city/location/country + aliases + NCR set) — never
 *    description text
 *  - structured remote (isRemote/locationType/location line)
 *  - canonical skill aliases, job type, experience, department, dates
 *  - relevance ranking when a text query exists; recency otherwise
 */
export function buildStructuredSearchSql(p: StructuredSearchParams): { pageSql: Prisma.Sql } {
  return buildStructuredSearchPageSql(p);
}

/**
 * Explicit lightweight column list for job LIST results.
 *
 * PERFORMANCE CONTRACT: list/search rows must NOT transfer large text fields
 * (description, requirements, responsibilities, benefits). "descriptionHtml"
 * was dropped from the schema entirely (migration 20260927090000).
 * Full content is fetched separately by the job detail screen (/api/jobs?id=).
 * Keeps DB egress per search page small and bounded.
 */
const JOB_LIST_COLUMNS = [
  '"id"', '"title"', '"company"', '"companyLogo"', '"companyColor"',
  '"location"', '"locationType"', '"salary"', '"experience"',
  '"type"', '"skills"', '"matchScore"', '"postedAt"', '"postedAtDate"',
  '"featured"', '"source"', '"sourceCategory"', '"applyUrl"',
  // Needed by the COMPANY_CAREER keyset cursor: dateless rows order by
  // COALESCE("postedAtDate","fetchedAt"), so fetchedAt must transfer too.
  '"fetchedAt"',
] as const;

const JOB_LIST_SELECT_SQL = Prisma.raw(JOB_LIST_COLUMNS.join(", "));

/**
 * Opaque, deterministic keyset-pagination cursor.
 *
 * Encodes the last row's sort-key values so page N+1 continues exactly after
 * page N with zero OFFSET work. Every supported ordering has its own cursor
 * shape, matched to the ORDER BY of that mode (see buildCursorWhereSql).
 * Base64url-encoded; decoded values are strictly re-validated so a tampered
 * cursor can only ever narrow, never widen, the result set.
 */
export interface SearchCursor {
  /** Sort-key values of the last row on the previous page. */
  k: (string | number | null)[];
  /** Cursor schema version. */
  v: 1;
  /**
   * Optional ordering-mode marker. The WHERE clause must stay symmetric with
   * the ORDER BY that produced the cursor — this tag tells the continuation
   * builder when the cursor was issued under the COALESCE("postedAtDate",
   * "fetchedAt") ordering used for COMPANY_CAREER browse pages. Cursors
   * without it (legacy or non-careers modes) keep their original semantics.
   */
  m?: string;
}

function encodeCursor(c: SearchCursor): string {
  return Buffer.from(JSON.stringify(c), "utf8").toString("base64url");
}

function decodeCursor(raw: string | null | undefined): SearchCursor | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(Buffer.from(raw, "base64url").toString("utf8"));
    if (!parsed || parsed.v !== 1 || !Array.isArray(parsed.k)) return null;
    if (parsed.k.length === 0 || parsed.k.length > 4) return null;
    // The mode tag must be a KNOWN ordering mode. The continuation WHERE is
    // built from this tag, so an unknown/unverifiable tag must fail closed
    // (treated as a first page) — a WHERE built from a bogus mode could widen
    // (re-admit) rows the ORDER BY would never place there.
    if (parsed.m !== undefined) {
      if (typeof parsed.m !== "string" || parsed.m.length > 32) return null;
      if (parsed.m !== SEARCH_CURSOR_MODE_CAREERS_LATEST) return null;
    }
    return parsed as SearchCursor;
  } catch {
    return null;
  }
}

/**
 * Careers-browse ordering tag: keyset rows on COMPANY_CAREER 'latest' pages
 * order by COALESCE("postedAtDate","fetchedAt") so dateless jobs (postedAtDate
 * NULL) stay interleaved by crawl recency instead of sinking into an
 * unreachable tail.
 */
export const SEARCH_CURSOR_MODE_CAREERS_LATEST = "careers-latest";

/** Encode a cursor from the last row's sort keys (exported for the API route). */
export function buildSearchCursor(
  sortMode: "relevance" | "latest" | "oldest",
  lastRow: Record<string, unknown>,
  mode?: string
): string {
  if (sortMode === "relevance") {
    // postedAtDate null/missing → null component; buildCursorWhereSql encodes
    // the NULLS LAST boundary for it (never silently drops those rows).
    //
    // The score component is the CHEAP score (`baseScore`) — the expression that
    // actually selected and ordered this page. `score` (which folds in the
    // description bonus) is only a within-page re-sort, so keying pagination on
    // it would let the two page queries disagree about the total order and skip
    // or repeat rows. `score` is accepted as a fallback for legacy callers that
    // only supply the full score.
    const boundaryScore = lastRow.baseScore ?? lastRow.score;
    return encodeCursor({
      k: [
        Number(boundaryScore) || 0,
        lastRow.postedAtDate == null || lastRow.postedAtDate === "" ? null : String(lastRow.postedAtDate),
        String(lastRow.id ?? ""),
      ],
      v: 1,
    });
  }
  // t === 0 encodes a NULL postedAtDate boundary (raw timestamps are always
  // > 0, so 0 is an unambiguous sentinel inside a validated cursor).
  // careers-latest uses the EFFECTIVE key COALESCE(postedAtDate, fetchedAt);
  // fetchedAt is NOT NULL in the schema, so the 0 sentinel cannot normally
  // arise for it (kept as a defensive fallback).
  const coalesce = mode === SEARCH_CURSOR_MODE_CAREERS_LATEST;
  const underlying = coalesce
    ? (lastRow.postedAtDate ?? lastRow.fetchedAt)
    : lastRow.postedAtDate;
  const ts =
    underlying == null || underlying === ""
      ? 0
      : new Date(underlying as string | Date).getTime();
  const cursor: SearchCursor = {
    k: [Number.isFinite(ts) ? ts : 0, String(lastRow.id ?? "")],
    v: 1,
  };
  if (mode) cursor.m = mode;
  return encodeCursor(cursor);
}

/**
 * Row-value comparison tuple for keyset pagination. For a sort key (a, b) with
 * direction d per column, "row > cursor" means: a > ca OR (a = ca AND b > cb).
 * Ordering is declared NULLS LAST in every mode, so NULL-keyed rows come after
 * all non-NULL rows: a NULL boundary component admits exactly the remaining
 * NULL-keyed rows (id tiebreak). Because every page's final row is captured in
 * the cursor, NULL-keyed rows are never skipped.
 */
function buildCursorWhereSql(
  cursor: SearchCursor,
  sortMode: "relevance" | "latest" | "oldest",
  mode?: string
): Prisma.Sql {
  const parts: Prisma.Sql[] = [];

  if (sortMode === "relevance") {
    // ORDER BY score DESC, postedAtDate DESC NULLS LAST, id DESC → a row is
    // strictly after the boundary (s, p, i) when its score is LOWER, or equal
    // with an earlier postedAtDate, or equal/earlier with a smaller id. A NULL
    // postedAtDate boundary component admits the remaining NULL-postedAtDate
    // rows of the same score (id tiebreak) — NULLS LAST ordering guarantees
    // they sort after every non-null row of that score band.
    const [score, postedAt, id] = cursor.k;
    const s = Number(score);
    if (Number.isFinite(s)) {
      parts.push(Prisma.sql`(${scoreSqlRef} < ${s})`);
      if (postedAt == null) {
        // Boundary row itself had NULL postedAtDate → only NULL-postedAtDate
        // rows with a smaller id can follow.
        parts.push(Prisma.sql`(${scoreSqlRef} = ${s} AND "postedAtDate" IS NULL AND "id" < ${String(id)})`);
      } else {
        const pd = new Date(String(postedAt));
        if (!isNaN(pd.getTime())) {
          parts.push(Prisma.sql`(${scoreSqlRef} = ${s} AND ("postedAtDate" < ${pd.toISOString()}::timestamptz OR ("postedAtDate" = ${pd.toISOString()}::timestamptz AND "id" < ${String(id)})))`);
          // NULL-postedAtDate rows sort after ALL non-null rows of this score
          // band, so they are always admitted after a non-null boundary.
          parts.push(Prisma.sql`(${scoreSqlRef} = ${s} AND "postedAtDate" IS NULL)`);
        }
      }
    }
  } else {
    // ORDER BY postedAtDate DESC/ASC NULLS LAST, id DESC/ASC — except
    // careers-latest, where the sort column is COALESCE("postedAtDate",
    // "fetchedAt") so dateless rows order by crawl recency and stay reachable.
    const [ts, id] = cursor.k;
    const t = Number(ts);
    const desc = sortMode !== "oldest";
    const cmp = desc ? Prisma.raw(`<`) : Prisma.raw(`>`);
    const useCoalesce = mode === SEARCH_CURSOR_MODE_CAREERS_LATEST;
    const sortKey = useCoalesce
      ? Prisma.sql`COALESCE("postedAtDate","fetchedAt")`
      : Prisma.sql`"postedAtDate"`;
    if (Number.isFinite(t) && t > 0) {
      const iso = new Date(t).toISOString();
      parts.push(Prisma.sql`(${sortKey} ${cmp} ${iso}::timestamptz OR (${sortKey} = ${iso}::timestamptz AND "id" ${cmp} ${String(id)}))`);
    } else if (useCoalesce) {
      // Impossible under the normal COALESCE path (fetchedAt is NOT NULL).
      // Defensive fallback: never widen — narrow to the same key with id tiebreak.
      parts.push(Prisma.sql`("postedAtDate" IS NULL AND "id" ${cmp} ${String(id)})`);
    } else {
      // t === 0 encodes a NULL postedAtDate boundary row (see buildSearchCursor).
      // Under NULLS LAST ordering only NULL-postedAtDate rows can follow it.
      parts.push(Prisma.sql`("postedAtDate" IS NULL AND "id" ${cmp} ${String(id)})`);
    }
  }

  if (parts.length === 0) return Prisma.empty;
  return Prisma.sql`(${Prisma.join(parts, " OR ")})`;
}

// Forward declaration — assigned by buildStructuredSearchPageSql before the
// cursor WHERE builder runs (single-threaded JS, safe for the duration of one build).
let scoreSqlRef: Prisma.Sql = Prisma.empty;

/**
 * Build the page query for cursor/keyset pagination — NO COUNT query, NO OFFSET.
 *
 * Returns:
 *  - pageSql: LIMIT limit+1 (the extra row only signals hasNext; the caller
 *    strips it before mapping/mapping responses)
 *  - cursorColumns: extra computed columns (e.g. relevance score) that the
 *    caller must read from each raw row to build the next cursor
 *  - makeCursor: given the last raw row, encodes the continuation cursor
 *
 * The caller response exposes { jobs, hasNext, nextCursor, pageSize } — never
 * an exact total. Deep pages cost the same as page 1 (index seek + LIMIT).
 */
export function buildStructuredSearchPageSql(p: StructuredSearchParams & { cursor?: string }): {
  pageSql: Prisma.Sql;
  cursorColumns: string[];
  makeCursor: (lastRawRow: Record<string, unknown>) => string;
} {
  const where: Prisma.Sql[] = [
    Prisma.sql`"isActive" = true`,
    Prisma.sql`("expiresAt" IS NULL OR "expiresAt" > NOW())`,
  ];

  // Permission-clamped sources (hard filter)
  const requested = p.source
    ? p.source.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean)
    : [];
  if (requested.length > 0) {
    const valid = p.allowedSources ? requested.filter((s) => p.allowedSources!.includes(s)) : requested;
    const finalList = valid.length > 0 ? valid : (p.allowedSources ?? requested);
    where.push(Prisma.sql`"source" ${inList(finalList)}`);
  } else if (p.allowedSources) {
    where.push(Prisma.sql`"source" ${inList(p.allowedSources)}`);
  }

  // Source category (mirrors legacy null-sourceCategory handling)
  const cat = (p.category || "").toUpperCase();
  if (cat === "COMPANY_CAREER" || cat === "CAREERS") {
    where.push(Prisma.sql`("sourceCategory" = 'COMPANY_CAREER' OR ("source" = 'careers' AND "sourceCategory" IS NULL))`);
  } else if (cat === "JOB_PORTAL" || cat === "PORTAL") {
    where.push(Prisma.sql`("sourceCategory" = 'JOB_PORTAL' OR ("source" IN ('linkedin','indeed','naukri','wellfound','internshala','foundit','glassdoor') AND "sourceCategory" IS NULL))`);
  }

  // Job type
  if (p.jobType) {
    const types = p.jobType.split(",").map((t) => t.trim().toLowerCase()).filter(Boolean);
    const mapped = types.map((t) => (t === "full-time" ? "full_time" : t === "part-time" ? "part_time" : t));
    const all = Array.from(new Set([...types, ...mapped]));
    where.push(Prisma.sql`(LOWER("type"::text) ${inList(all)} OR LOWER(COALESCE("jobType", '')) ${inList(types)})`);
  }

  // Experience
  if (p.experienceLevel) {
    const levels = p.experienceLevel.split(",").map((l) => l.trim().toLowerCase()).filter(Boolean);
    if (levels.length > 0) {
      where.push(Prisma.sql`LOWER(COALESCE("experienceLevel"::text, '')) ${inList(levels)}`);
    }
  }

  // Department
  if (p.department) {
    const departments = p.department.split(",").map((d) => d.trim().toUpperCase()).filter(Boolean);
    if (departments.length === 1) where.push(Prisma.sql`UPPER(COALESCE("department", '')) = ${departments[0]}`);
    else if (departments.length > 1) where.push(Prisma.sql`UPPER(COALESCE("department", '')) ${inList(departments)}`);
  }

  // Query intent (resolved once; used for location/work-mode routing + relevance)
  const intent = p.parsedIntent ?? (p.q?.trim() ? parseQueryIntent(p.q) : undefined);

  // Remote — structured work mode (explicit filter OR intent-derived)
  const wantsRemote = p.remote === "true" || intent?.workMode === "remote";
  if (wantsRemote) {
    where.push(Prisma.sql`("isRemote" = true OR LOWER("locationType"::text) = 'remote' OR "location" ILIKE '%remote%')`);
  }

  // Location — structured fields + aliases + NCR; never description
  const locRaw = (p.location || intent?.location || "").trim();
  if (locRaw) {
    const lower = locRaw.toLowerCase();
    if (lower === "remote") {
      where.push(Prisma.sql`("isRemote" = true OR LOWER("locationType"::text) = 'remote' OR LOWER(COALESCE("city", '')) = 'remote')`);
    } else {
      const { cities, includeNcr } = expandStructuredLocation(locRaw);
      // Parser normalizes ("Delhi NCR" → "Delhi, India"), losing the NCR
      // marker — recover NCR semantics from the raw query.
      const ncrInQuery = /\bncr\b/i.test(p.q || "");
      const allCities = ncrInQuery && !includeNcr ? Array.from(new Set([...cities, ...DELHI_NCR_CITIES])) : cities;
      const terms = Array.from(new Set([locRaw, ...allCities]));
      const cityOr = Prisma.join(
        terms.map((c) => {
          const like = `%${c}%`;
          return Prisma.sql`("city" ILIKE ${like} OR "location" ILIKE ${like} OR "country" ILIKE ${like})`;
        }),
        " OR "
      );
      where.push(Prisma.sql`(${cityOr})`);
    }
  }

  // Skills filter — canonical aliases, OR semantics (mirrors legacy hasSome)
  let skillTerms: string[] = [];
  if (p.skills) {
    const canon = canonicalSkillFilter(p.skills);
    skillTerms = canon.terms;
    const likeList = canon.variations.map((v) => `%${v}%`);
    const likeArray = Prisma.sql`ARRAY[${Prisma.join(likeList.map((lv) => Prisma.sql`${lv}`), ", ")}]::text[]`;
    where.push(Prisma.sql`"skills"::text ILIKE ANY(${likeArray})`);
  }

  // Dates
  let dateGte: string | null = null;
  if (p.datePosted) {
    const hours = p.datePosted === "24h" ? 24 : p.datePosted === "3d" ? 72 : p.datePosted === "7d" ? 168 : p.datePosted === "30d" ? 720 : null;
    if (hours !== null) dateGte = new Date(Date.now() - hours * 3600 * 1000).toISOString();
  } else if (p.postedAfter) {
    const parsed = new Date(p.postedAfter);
    if (!isNaN(parsed.getTime())) dateGte = parsed.toISOString();
  }
  if (dateGte) where.push(Prisma.sql`"postedAtDate" >= ${dateGte}::timestamptz`);

  // Category (free-text category field, only when not a source-category token)
  if (p.category && !["COMPANY_CAREER", "CAREERS", "JOB_PORTAL", "PORTAL"].includes(cat)) {
    where.push(Prisma.sql`"category" ILIKE ${`%${p.category}%`}`);
  }

  // Text relevance
  const relevance = buildRelevanceQuery({ q: p.q, parsedIntent: intent, skillFilterTerms: skillTerms, colPrefix: "" });
  const hasTextQuery = relevance.candidateWhere !== Prisma.empty;
  if (hasTextQuery) {
    where.push(relevance.candidateWhere);
  }

  // Keyset continuation: WHERE on the sort key of the last returned row.
  // A cursor is only valid for the ordering mode it was issued under.
  const sortMode: "relevance" | "latest" | "oldest" = hasTextQuery
    ? "relevance"
    : p.sortBy === "oldest" || p.order === "asc" ? "oldest" : "latest";

  // COMPANY_CAREER browse (no text query) orders by the effective key
  // COALESCE("postedAtDate","fetchedAt") so freshly-crawled dateless jobs are
  // interleaved instead of sinking into an unreachable NULLS LAST tail.
  const isCareersLatest =
    !hasTextQuery &&
    sortMode === "latest" &&
    (cat === "COMPANY_CAREER" || cat === "CAREERS");

  const cursor = decodeCursor(p.cursor);
  if (cursor && cursor.k.length > 0) {
    // Continuation is keyed on the CHEAP score: that is the expression that
    // selected/bounded this page, so page N+1 resumes the same total order the
    // page query actually used. The description bonus only reorders rows
    // *within* an already-selected page and therefore never moves a row across
    // a page boundary.
    scoreSqlRef = hasTextQuery ? relevance.cheapScoreSql : Prisma.empty;
    // The WHERE must mirror the ORDER BY that ISSUED this cursor (encoded in
    // the cursor itself), not just the current request — a continuation of a
    // careers-latest page keeps COALESCE semantics even if request params drift.
    const cursorWhere = buildCursorWhereSql(cursor, sortMode, cursor.m);
    if (cursorWhere !== Prisma.empty) {
      where.push(cursorWhere);
    }
  }

  const finalWhereSql = Prisma.sql`${Prisma.join(where, " AND ")}`;

  // NO OFFSET. NO COUNT. LIMIT limit+1: the extra row only detects hasNext and
  // is stripped by the caller before it reaches any response.
  const effectiveLimit = Math.max(1, Math.min(p.limit, 50)) + 1;

  let pageSql: Prisma.Sql;
  let cursorColumns: string[];

  if (hasTextQuery) {
    // TWO-PHASE bounded relevance ranking.
    //
    // Phase 1 (inner): select and order the candidate page using ONLY the cheap
    // score. No `description` reference appears in the inner ORDER BY, so the
    // TOASTed description column is never detoasted while ranking candidates.
    //
    // Phase 2 (outer): the description bonus — the weakest signal in the whole
    // ranking — is applied to the <=limit+1 rows that survived phase 1. Postgres
    // evaluates a sub-select's target list ABOVE its LIMIT node, so the
    // description ILIKEs run at most limit+1 times instead of once per
    // candidate row (previously once per candidate row per long token plus once
    // for the full phrase).
    //
    // Why the outer ORDER BY repeats the inner key instead of re-sorting by the
    // folded-in `score`:
    //  - The relevance cursor can only ever reference CHEAP expressions in its
    //    continuation WHERE (buildCursorWhereSql). If the continuation key
    //    included the description bonus, evaluating that bonus would detoast
    //    `description` for every candidate row again — reinstating exactly the
    //    cost this restructure removes.
    //  - Keyset pagination is only sound while the page boundary is the true
    //    last row of the total order. Ordering the output differently from the
    //    selection makes the final output row a different row than the
    //    continuation boundary, which silently re-admits already-seen rows.
    //  - So `score` (cheap + description) is returned for callers/observability
    //    but is deliberately NOT an ordering key. It is worth 1 point per long
    //    token plus 1 for the full phrase, i.e. strictly weaker than a single
    //    title token (8) or skills hit (6); it could only ever reorder rows that
    //    already tie on every stronger signal, so result quality is unchanged
    //    while pagination stays a strict partition of one total order.
    pageSql = Prisma.sql`WITH bounded AS (SELECT ${JOB_LIST_SELECT_SQL}, ${relevance.cheapScoreSql} AS "baseScore", (${relevance.cheapScoreSql} + ${relevance.descriptionBonusSql}) AS score FROM "jobs" WHERE ${finalWhereSql} ORDER BY ${relevance.cheapScoreSql} DESC, "postedAtDate" DESC NULLS LAST, "id" DESC LIMIT ${effectiveLimit}) SELECT ${JOB_LIST_SELECT_SQL}, "baseScore", score FROM bounded ORDER BY "baseScore" DESC, "postedAtDate" DESC NULLS LAST, "id" DESC`;
    cursorColumns = ["baseScore", "score"];
  } else {
    const orderBy = sortMode === "oldest"
      ? Prisma.sql`ORDER BY "postedAtDate" ASC NULLS LAST, "id" ASC`
      : isCareersLatest
        ? Prisma.sql`ORDER BY COALESCE("postedAtDate","fetchedAt") DESC NULLS LAST, "id" DESC`
        : Prisma.sql`ORDER BY "postedAtDate" DESC NULLS LAST, "id" DESC`;
    pageSql = Prisma.sql`SELECT ${JOB_LIST_SELECT_SQL} FROM "jobs" WHERE ${finalWhereSql} ${orderBy} LIMIT ${effectiveLimit}`;
    cursorColumns = [];
  }

  return {
    pageSql,
    cursorColumns,
    makeCursor: (lastRawRow: Record<string, unknown>) =>
      buildSearchCursor(sortMode, lastRawRow, isCareersLatest ? SEARCH_CURSOR_MODE_CAREERS_LATEST : undefined),
  };
}
