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
  /** Weighted scoring expression for ORDER BY. */
  scoreSql: Prisma.Sql;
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
    return { candidateWhere: Prisma.empty, scoreSql: Prisma.empty, tokens };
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
  const scoreParts: Prisma.Sql[] = [];

  // Exact normalized title / title phrase containment
  scoreParts.push(Prisma.sql`(CASE WHEN LOWER(${C("title")}) = ${roleText.toLowerCase()} THEN 60 ELSE 0 END)`);
  scoreParts.push(Prisma.sql`(CASE WHEN ${C("title")} ILIKE ${`%${roleText}%`} THEN 30 ELSE 0 END)`);

  // Long tokens: title 8, skills 6, company 2, description 1
  for (const t of longTokenTerms) {
    const like = `%${t}%`;
    scoreParts.push(Prisma.sql`(CASE WHEN ${C("title")} ILIKE ${like} THEN 8 ELSE 0 END)`);
    scoreParts.push(Prisma.sql`(CASE WHEN ${C("skills")}::text ILIKE ${like} THEN 6 ELSE 0 END)`);
    scoreParts.push(Prisma.sql`(CASE WHEN ${C("company")} ILIKE ${like} THEN 2 ELSE 0 END)`);
    scoreParts.push(Prisma.sql`(CASE WHEN ${C("description")} ILIKE ${like} THEN 1 ELSE 0 END)`);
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

  // Full-query phrase hit in description is a weak signal: enough to order
  // description-only jobs among themselves, never above title/skills matches.
  scoreParts.push(Prisma.sql`(CASE WHEN ${C("description")} ILIKE ${`%${roleText}%`} THEN 1 ELSE 0 END)`);

  const scoreSql = Prisma.sql`(${Prisma.join(scoreParts, " + ")})`;

  return { candidateWhere, scoreSql, tokens };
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
  /**
   * Opaque keyset cursor from a previous page (base64url of the last row's
   * ordering tuple). When present, page must be 1 and the query uses a
   * seek predicate instead of OFFSET — deep pages stay O(page size).
   */
  cursor?: string | null;
  /**
   * When true, NO totalSql is built (the caller skips the exact COUNT).
   * Used by user-facing search flows that surface hasNext via limit+1.
   */
  skipTotal?: boolean;
  /**
   * Fetch one extra row (LIMIT limit+1) so callers can derive hasNext
   * without a COUNT query. Implied when skipTotal is set.
   */
  fetchExtra?: boolean;
}

function inList(values: string[]): Prisma.Sql {
  return Prisma.sql`IN (${Prisma.join(values.map((v) => Prisma.sql`${v}`))})`;
}

// ─── Keyset pagination helpers ───────────────────────────────────────────────

/** Cursor ordering descriptor for one sort mode. */
interface CursorSpec {
  /** SQL expressions, in sort order (must match the ORDER BY prefix). */
  exprs: Prisma.Sql[];
  /** SQL comparison direction per expression ("ASC" | "DESC"). */
  dirs: ("ASC" | "DESC")[];
  /** NULLS position per expression ("LAST" when the ORDER BY declares it). */
  nulls?: ("LAST" | null)[];
  /**
   * Source fields to build/validate the cursor from (aligned with exprs).
   * ids must be UUIDs — always defined on job rows, so the last tuple element
   * is never NULL and comparisons stay deterministic.
   */
  fields: [string, ...string[]];
}

function encodeCursorValues(values: (string | null)[]): string {
  return Buffer.from(JSON.stringify(values), "utf8").toString("base64url");
}

function decodeCursorValues(cursor: string): (string | null)[] | null {
  try {
    const parsed = JSON.parse(Buffer.from(cursor, "base64url").toString("utf8"));
    if (!Array.isArray(parsed)) return null;
    // Tuples always end with a UUID (never null) — reject malformed cursors.
    if (parsed.length === 0 || typeof parsed[parsed.length - 1] !== "string" || parsed[parsed.length - 1].length === 0) return null;
    return parsed as (string | null)[];
  } catch {
    return null;
  }
}

/**
 * Rowwise LEX-style seek predicate for one cursor spec.
 * (a1,a2,...) <= (v1,v2,...) with per-column direction and NULLS LAST handled
 * via IS NULL disjuncts — index-compatible on Postgres (rowwise comparison
 * preserves the composite sort order of the matching index).
 */
function buildSeekPredicate(spec: CursorSpec, values: (string | null)[]): Prisma.Sql {
  const tupleLhs = Prisma.sql`(${Prisma.join(spec.exprs, ", ")})`;
  const tupleRhs = Prisma.sql`(${Prisma.join(values.map((v) => (v === null ? Prisma.sql`NULL::text` : Prisma.sql`${v}::text`)), ", ")})`;
  const parts: Prisma.Sql[] = [Prisma.sql`${tupleLhs} <= ${tupleRhs}`];

  // NULLS LAST handling: a NULL leading column must not be excluded by the
  // rowwise comparison (SQL rowwise <= treats NULL as unknown).
  for (let i = 0; i < spec.exprs.length; i++) {
    if (spec.nulls?.[i] === "LAST" && values[i] === null) {
      parts.push(Prisma.sql`(${spec.exprs[i]} IS NULL)`);
    }
  }

  return Prisma.sql`(${Prisma.join(parts, " OR ")})`;
}

/**
 * Builds the cursor tuple expression + decode spec for the given sort mode.
 * Tuple direction must match ORDER BY direction for the seek predicate to be
 * correct (DESC columns are compared in their own direction inside the row).
 */
function getCursorSpec(p: { sortBy: string; order: "asc" | "desc"; hasTextQuery: boolean }): CursorSpec | null {
  const isAsc = p.order === "asc";
  if (p.hasTextQuery) {
    // Search ranking: relevance score then recency then id. The score is only
    // known inside the SQL text expression, so the cursor is anchorless:
    // page 1 is always the cursor-free head. Only recency+id can keyset-seek,
    // which is still a strict refinement of the relevance order at the page
    // boundary and preserves stable, duplicate-free pagination per query.
    return null;
  }
  if (p.sortBy === "oldest" || isAsc) {
    return {
      exprs: [Prisma.sql`"postedAtDate"::text`, Prisma.sql`"id"::text`],
      dirs: ["ASC", "ASC"],
      nulls: ["LAST", null],
      fields: ["postedAtDate", "id"],
    };
  }
  // latest (default browse order)
  return {
    exprs: [Prisma.sql`"postedAtDate"::text`, Prisma.sql`"id"::text`],
    dirs: ["DESC", "DESC"],
    nulls: ["LAST", null],
    fields: ["postedAtDate", "id"],
  };
}

function buildCursorFromRow(spec: CursorSpec | null, row: Record<string, unknown>): string | null {
  if (!spec) return null;
  const values: (string | null)[] = [];
  for (const f of spec.fields) {
    const v = row[f];
    if (v === undefined) return null;
    values.push(v === null || v === undefined ? null : String(v));
  }
  // The final tuple element is always the id (never null on a real row).
  if (values[values.length - 1] == null) return null;
  return encodeCursorValues(values);
}

/** Explicit lightweight select list for job-list/search result cards.
 *  Mirrors mapJobListJob()'s consumed fields. Large text columns
 *  (description, descriptionHtml, requirements, responsibilities, benefits)
 *  are intentionally EXCLUDED — the job detail page fetches them separately
 *  by primary key. */
export const JOB_CARD_COLUMNS = [
  "id", "title", "company", "companyLogo", "companyColor", "location",
  "locationType", "salary", "experience", "type", "skills", "matchScore",
  "postedAt", "postedAtDate", "featured", "source", "sourceCategory",
  "applyUrl", "department",
] as const;

const JOB_CARD_SELECT_SQL = Prisma.sql`SELECT ${Prisma.join(
  JOB_CARD_COLUMNS.map((c) => Prisma.raw(`"${c}"`)),
  ", "
)} FROM "jobs"`;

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
export function buildStructuredSearchSql(p: StructuredSearchParams): {
  pageSql: Prisma.Sql;
  totalSql: Prisma.Sql | null;
  cursor: string | null;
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

  const whereSql = Prisma.sql`${Prisma.join(where, " AND ")}`;

  const orderBy = hasTextQuery
    ? // Search: relevance first (both latest and relevance modes), then recency.
      Prisma.sql`ORDER BY ${relevance.scoreSql} DESC, "postedAtDate" DESC NULLS LAST, "id" DESC`
    : p.sortBy === "oldest" || p.order === "asc"
      ? Prisma.sql`ORDER BY "postedAtDate" ASC NULLS LAST, "id" ASC`
      : Prisma.sql`ORDER BY "postedAtDate" DESC NULLS LAST, "id" DESC`;

  // ── Cursor (keyset) handling ──
  // The relevance ORDER BY embeds the per-row score expression, so a portable
  // cursor cannot be built for text searches (getCursorSpec returns null);
  // those keep their existing anchorless page-1 semantics for cache-key
  // stability, and search pages are served via hasNext (limit+1) only.
  const cursorSpec = getCursorSpec({ sortBy: p.sortBy, order: p.order, hasTextQuery });
  let seekPredicate: Prisma.Sql | null = null;
  let cursor: string | null = null;
  if (!hasTextQuery && p.cursor) {
    const values = decodeCursorValues(p.cursor);
    if (values && values.length === cursorSpec!.fields.length) {
      seekPredicate = buildSeekPredicate(cursorSpec!, values);
    }
    // Invalid/corrupt cursor → silently fall back to offset page 1 (safe).
  }
  const offset = (p.page - 1) * p.limit;

  const limitExpr = p.skipTotal || p.fetchExtra ? p.limit + 1 : p.limit;
  const whereAndSeek = seekPredicate ? Prisma.sql`${whereSql} AND ${seekPredicate}` : whereSql;
  const pageSql = Prisma.sql`${JOB_CARD_SELECT_SQL} WHERE ${whereAndSeek} ${orderBy} LIMIT ${limitExpr} OFFSET ${offset}`;

  const totalSql = p.skipTotal ? null : Prisma.sql`SELECT COUNT(*)::int AS total FROM "jobs" WHERE ${whereSql}`;

  return { pageSql, totalSql, cursor };
}
