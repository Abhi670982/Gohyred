/**
 * Centralized Elasticsearch query construction — the single source of truth for
 * Gohyred job-search semantics (used by /api/jobs; Home search routes to the
 * same API, so both surfaces share these semantics by construction).
 *
 * Core rules (fixing the audited defects of the Postgres/CONTAINS search):
 * 1. Structured restrictions (location, skills, sources, remote, job type,
 *    experience, dates, lifecycle) live in `filter` context — they RESTRICT
 *    the candidate set and can never be outvoted by relevance score.
 * 2. Free-text relevance lives in weighted `must`/`should` clauses:
 *    exact title ≫ title phrase ≫ title tokens ≫ skills > company/department
 *    ≫ description. A description-only mention cannot outrank a title match.
 * 3. Short tokens ("ai", "ml", "go", "c") are matched as whole TOKENS (index
 *    analyzer uses word boundaries) and never against `description` — the
 *    "email"/"html" substring false-positive class is structurally impossible.
 * 4. Zero genuinely-relevant results stay zero (no page-filling fallback).
 * 5. Location tokens and work-mode tokens found in the free-text query are
 *    routed into their structured filters and REMOVED from the text query,
 *    so "Software Engineer Delhi" never matches "Delhi" inside a description.
 */

import { expandLocationTerms } from "@/lib/location-aliases";
import { SEARCH_INTENT_STOP_WORDS, parseQueryIntent, type ParsedQueryIntent } from "@/lib/taxonomy";

export interface EsSearchParams {
  q: string;
  location: string;
  skills: string;
  remote: string;
  jobType: string;
  experienceLevel: string;
  datePosted: string;
  postedAfter: string;
  category: string; // raw sourceCategory/category param: COMPANY_CAREER | JOB_PORTAL | ""
  department: string;
  source: string; // requested sources CSV (raw, may need clamping)
  allowedSources: string[] | null; // permission-clamped source list; null = unrestricted (Pro)
  requestedSources: string[];
  page: number;
  limit: number;
  sortBy: string; // latest | oldest | relevance
  order: "asc" | "desc";
  parsedIntent?: ParsedQueryIntent;
}

/**
 * Delhi NCR semantics (documented product definition): the NCR city set.
 * "Delhi NCR" matches these structured cities — it does NOT become a
 * free-text match on the word "ncr".
 */
export const DELHI_NCR_CITIES = [
  "delhi", "new delhi", "gurgaon", "gurugram", "noida", "ghaziabad", "faridabad",
];

/** Skills stored under variant spellings — expand filter terms conservatively. */
const SKILL_FILTER_ALIASES: Record<string, string[]> = {
  js: ["javascript"],
  ts: ["typescript"],
  reactjs: ["react"],
  nodejs: ["node.js", "nodejs"],
  node: ["node.js", "nodejs"],
  golang: ["go"],
  ml: ["machine learning"],
};

function normalizeTypeParam(t: string): string {
  return t === "full-time" ? "full_time" : t === "part-time" ? "part_time" : t;
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Remove a phrase from the free-text query (case-insensitive literal). */
function removePhrase(text: string, phrase: string): string {
  if (!phrase) return text;
  return text.replace(new RegExp(escapeRegex(phrase), "gi"), " ");
}

/**
 * Tokens of the free-text query that carry ROLE/SKILL intent, i.e. location
 * and work-mode words are removed (they are handled by structured filters).
 */
export function searchTokensFrom(q: string, intent?: ParsedQueryIntent): string[] {
  let text = q || "";
  // Self-sufficient: derive intent when the caller did not supply it.
  const resolved = intent ?? (text ? parseQueryIntent(text) : undefined);
  if (resolved?.location) {
    // The parser normalizes locations ("Delhi" → "Delhi, India"), so strip the
    // normalized phrase AND each of its words from the free-text query.
    text = removePhrase(text, resolved.location);
    for (const word of resolved.location.split(/[^a-zA-Z]+/)) {
      if (word.length > 1) text = removePhrase(text, word);
    }
  }
  if (resolved?.workMode) text = text.replace(/\b(remote|hybrid|onsite|work\s+from\s+home|wfh)\b/gi, " ");
  const stop = new Set<string>(SEARCH_INTENT_STOP_WORDS as unknown as Iterable<string>);
  return Array.from(
    new Set(
      text
        .split(/[^a-zA-Z0-9+#.]+/)
        .map((t) => t.toLowerCase())
        .filter((t) => t.length > 0 && !stop.has(t))
    )
  );
}

/** Structured location filter clause. Empty array when no location intent. */
export function buildLocationFilter(rawLocation: string, intentLocation: string | null): object[] {
  const loc = (rawLocation || intentLocation || "").trim();
  if (!loc) return [];
  const lower = loc.toLowerCase();

  if (lower === "remote") {
    // Structured remote intent — not a description text match.
    return [
      {
        bool: {
          should: [
            { term: { isRemote: true } },
            { term: { locationType: "remote" } },
            { term: { "city.raw": "remote" } },
          ],
          minimum_should_match: 1,
        },
      },
    ];
  }

  // Alias expansion reuses the existing location-aliases module (Bangalore ↔
  // Bengaluru, Gurgaon ↔ Gurugram, Delhi ↔ New Delhi, ...).
  const cities = new Set(expandLocationTerms(loc).map((c) => c.toLowerCase()));
  if (lower.includes("ncr")) {
    for (const c of DELHI_NCR_CITIES) cities.add(c);
  }

  const should: object[] = [];
  for (const c of cities) {
    should.push({ match_phrase: { city: { query: c } } });
    should.push({ term: { "city.raw": c } });
  }
  should.push({ match_phrase: { location: { query: loc } } });
  should.push({ match_phrase: { country: { query: loc } } });

  return [{ bool: { should, minimum_should_match: 1 } }];
}

/** Structured skills filter clause (OR semantics — mirrors legacy `hasSome`). */
export function buildSkillsFilter(skillsCsv: string): object[] {
  const list = skillsCsv.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  if (list.length === 0) return [];
  const terms = new Set<string>();
  for (const skill of list) {
    terms.add(skill);
    for (const alias of SKILL_FILTER_ALIASES[skill] ?? []) terms.add(alias);
  }
  return [{ terms: { skills: Array.from(terms) } }];
}

/**
 * Full relevance query for the free-text portion (role + skills intent).
 * Candidate generation is an OR across intent tokens; ranking is dominated by
 * exact-title / title-phrase / per-token field weights. Short tokens never
 * touch `description`.
 */
export function buildTextQuery(q: string, intent?: ParsedQueryIntent): {
  must: object[];
  should: object[];
  minScore: number | undefined;
} {
  const roleText = (q || "").trim();
  if (!roleText) return { must: [], should: [], minScore: undefined };

  const tokens = searchTokensFrom(roleText, intent);
  if (tokens.length === 0) {
    // Query was purely location/work-mode intent ("Remote jobs") — no text
    // relevance clause; structured filters define the result set.
    return { must: [], should: [], minScore: undefined };
  }

  // 1. Candidate generation: each intent token OR-ed across fields; tokens
  //    OR-ed with `minimum_should_match: 1` so genuinely matching jobs are not
  //    excluded for lacking one token in the title. Ranking (below) makes
  //    multi-token matches dominate single-token ones.
  const tokenClauses = tokens.map((tok) => {
    const shortToken = tok.length <= 3;
    return {
      multi_match: {
        query: tok,
        // short tokens: never description — kills the email/html FP class
        fields: shortToken
          ? ["title^3", "skills_text^2", "departmentName^1.5"]
          : ["title^3", "skills_text^2", "departmentName^1.5", "company^0.8", "description^0.4"],
      },
    };
  });

  const must: object[] = [
    { bool: { should: tokenClauses, minimum_should_match: 1 } },
  ];

  // 2. Ranking boosts (should clauses add score without restricting).
  const should: object[] = [
    { match: { "title.raw": { query: roleText, boost: 10 } } }, // exact normalized title
    { match_phrase: { "title.phrase": { query: roleText, boost: 6 } } }, // title phrase
    { multi_match: { query: roleText, type: "phrase", fields: ["skills_text^1.5", "departmentName"], boost: 2 } },
  ];
  // Canonical skill terms from the taxonomy parser get an explicit boost.
  if (intent?.skills && intent.skills.length > 0) {
    should.push({ terms: { skills: intent.skills.map((s) => s.toLowerCase()), boost: 2 } });
  }

  // min_score suppresses weak description-only candidates ("page filling").
  // Title/skill token matches alone score ≫ 1; a lone description hit ≈ 0.4.
  return { must, should, minScore: 1.0 };
}

/** Build the complete Elasticsearch search body for a /api/jobs request. */
export function buildEsSearch(p: EsSearchParams): Record<string, unknown> {
  // Intent routing must be self-sufficient: if the caller did not parse the
  // query, do it here so location/work-mode tokens always route to their
  // structured filters regardless of the call path.
  const intent: ParsedQueryIntent | undefined =
    p.parsedIntent ?? (p.q ? parseQueryIntent(p.q) : undefined);

  const filter: object[] = [];
  const mustNot: object[] = [];

  // Lifecycle — mirrors getActiveJobWhereClause(): isActive && (no expiry | future expiry).
  // Dateless postedAtDate is valid (never treated as expired) — null_value in mapping.
  filter.push({ term: { isActive: true } });
  mustNot.push({ range: { expiresAt: { lte: "now" } } });

  // Source permissions — the permission-clamped list is a hard filter, so a
  // Pro-only source can never appear for a non-entitled user regardless of score.
  const requested = p.source
    ? p.source.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean)
    : p.requestedSources;
  if (p.source && requested.length > 0) {
    const valid = p.allowedSources ? requested.filter((s) => (p.allowedSources as string[]).includes(s)) : requested;
    filter.push({ terms: { source: valid.length > 0 ? valid : (p.allowedSources ?? requested) } });
  } else if (p.allowedSources) {
    filter.push({ terms: { source: p.allowedSources } });
  }

  // Source category (careers vs portals) — mirrors the legacy DB clause,
  // including legacy rows where sourceCategory is null but source implies it.
  const cat = (p.category || "").toUpperCase();
  if (cat === "COMPANY_CAREER" || cat === "CAREERS") {
    filter.push({
      bool: {
        should: [
          { term: { sourceCategory: "COMPANY_CAREER" } },
          { bool: { must: [{ term: { source: "careers" } }], must_not: [{ exists: { field: "sourceCategory" } }] } },
        ],
        minimum_should_match: 1,
      },
    });
  } else if (cat === "JOB_PORTAL" || cat === "PORTAL") {
    filter.push({
      bool: {
        should: [
          { term: { sourceCategory: "JOB_PORTAL" } },
          { bool: { must: [{ terms: { source: ["linkedin", "indeed", "naukri", "wellfound", "internshala", "foundit", "glassdoor"] } }], must_not: [{ exists: { field: "sourceCategory" } }] } },
        ],
        minimum_should_match: 1,
      },
    });
  }

  if (p.jobType) {
    const types = p.jobType.split(",").map((t) => normalizeTypeParam(t.trim().toLowerCase())).filter(Boolean);
    filter.push({
      bool: {
        should: [{ terms: { type: types } }, { terms: { jobType: p.jobType.split(",").map((t) => t.trim().toLowerCase()) } }],
        minimum_should_match: 1,
      },
    });
  }

  if (p.experienceLevel) {
    const levels = p.experienceLevel.split(",").map((l) => l.trim().toLowerCase()).filter(Boolean);
    if (levels.length > 0) filter.push({ terms: { experienceLevel: levels } });
  }

  if (p.department) {
    const departments = p.department.split(",").map((d) => d.trim().toUpperCase()).filter(Boolean);
    if (departments.length === 1) filter.push({ term: { department: departments[0] } });
    else if (departments.length > 1) filter.push({ terms: { department: departments } });
  }

  if (p.remote === "true") {
    filter.push({
      bool: {
        should: [
          { term: { isRemote: true } },
          { term: { locationType: "remote" } },
          { match_phrase: { location: { query: "remote" } } },
        ],
        minimum_should_match: 1,
      },
    });
  }

  filter.push(...buildSkillsFilter(p.skills));
  filter.push(...buildLocationFilter(p.location, intent?.location ?? null));

  // Date filters
  let dateGte: string | null = null;
  if (p.datePosted) {
    const hours = p.datePosted === "24h" ? 24 : p.datePosted === "3d" ? 72 : p.datePosted === "7d" ? 168 : p.datePosted === "30d" ? 720 : null;
    if (hours !== null) dateGte = `now-${hours}h`;
  } else if (p.postedAfter) {
    const parsed = new Date(p.postedAfter);
    if (!isNaN(parsed.getTime())) dateGte = parsed.toISOString();
  }
  if (dateGte) filter.push({ range: { postedAtDate: { gte: dateGte } } });

  const { must, should, minScore } = buildTextQuery(p.q, intent);

  const body: Record<string, unknown> = {
    from: (p.page - 1) * p.limit,
    size: p.limit,
    track_total_hits: true, // accurate totals for the UI counter
    query: {
      bool: {
        filter,
        must_not: mustNot,
        ...(must.length > 0 ? { must } : {}),
        ...(should.length > 0 ? { should } : {}),
      },
    },
    // Bounded window: the UI paginates a few pages; deep offsets are rejected upstream.
    _source: [
      "id", "title", "company", "companyLogo", "companyColor", "location", "locationType",
      "salary", "experience", "type", "skills", "matchScore", "postedText", "postedAtDate",
      "featured", "source", "sourceCategory", "applyUrl",
    ],
  };
  if (minScore !== undefined) body.min_score = minScore;

  // Sorting: recency modes mirror legacy UX; relevance mode is score-first.
  body.sort =
    p.sortBy === "relevance"
      ? ["_score", { postedAtDate: { order: "desc", missing: "_last" } }, "_id"]
      : [
          { postedAtDate: { order: p.order === "asc" ? "asc" : "desc", missing: "_last" } },
          { _id: { order: p.order === "asc" ? "asc" : "desc" } },
        ];

  return body;
}
