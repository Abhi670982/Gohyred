/**
 * Elasticsearch mapping, analyzers, and settings for the Gohyred jobs index.
 *
 * Design notes:
 * - No stemming, no fuzziness, no wildcard queries: false positives ("email"
 *   matching "ai", "html" matching "ml") were the core defect of the previous
 *   substring/CONTAINS search. Standard tokenization on word boundaries makes
 *   "email" tokenize to ["email"], which can never equal token "ai".
 * - Synonyms are CONTAINED in the mapping so query-time expansion stays minimal
 *   and the canonical term (already in job documents) is what gets scored.
 * - `description` is indexed (searchable) but NOT stored; listings never render
 *   raw descriptions and it keeps the index small.
 * - All job fields used here genuinely exist on the Prisma Job model.
 */
export const JOBS_INDEX_MAPPING = {
  settings: {
    number_of_shards: 1,
    number_of_replicas: 0,
    refresh_interval: "30s",
    analysis: {
      filter: {
        role_synonyms: {
          type: "synonym",
          synonyms: [
            "ai, artificial intelligence",
            "ml, machine learning",
            "js, javascript",
            "ts, typescript",
            "golang => go",
            "reactjs => react",
            "nodejs => node.js",
            "fullstack, full stack",
            "backend, back end",
            "frontend, front end",
          ],
        },
      },
      analyzer: {
        title_analyzer: {
          type: "custom",
          tokenizer: "standard",
          filter: ["lowercase", "role_synonyms", "asciifolding"],
        },
        skill_analyzer: {
          type: "custom",
          tokenizer: "keyword",
          filter: ["lowercase", "trim"],
        },
        keyword_lc: {
          type: "custom",
          tokenizer: "keyword",
          filter: ["lowercase"],
        },
      },
    },
  },
  mappings: {
    dynamic: "strict",
    properties: {
      id: { type: "keyword" },
      // Structured filters (filter context — no scoring)
      isActive: { type: "boolean" },
      isRemote: { type: "boolean" },
      locationType: { type: "keyword" },
      type: { type: "keyword" },
      experienceLevel: { type: "keyword" },
      department: { type: "keyword" },
      category: { type: "keyword" },
      source: { type: "keyword" },
      sourceCategory: { type: "keyword" },
      sourceId: { type: "keyword" },
      postedAtDate: { type: "date", null_value: "1970-01-01T00:00:00Z" },
      matchScore: { type: "integer" },
      // Location: structured (city/country) plus the raw location line as
      // controlled text (analyzed to word-boundary tokens, NOT substring).
      location: { type: "text", analyzer: "title_analyzer" },
      location_kw: { type: "keyword", normalizer: "lc_normalizer" },
      city: { type: "text", analyzer: "title_analyzer", fields: { raw: { type: "keyword", normalizer: "lc_normalizer" } } },
      country: { type: "text", analyzer: "title_analyzer" },
      // Relevance fields
      title: {
        type: "text",
        analyzer: "title_analyzer",
        fields: {
          raw: { type: "keyword", normalizer: "lc_normalizer" },   // exact-title ranking signal
          phrase: { type: "text", analyzer: "title_analyzer" },     // match_phrase on title
        },
      },
      company: { type: "text", analyzer: "title_analyzer", fields: { raw: { type: "keyword", normalizer: "lc_normalizer" } } },
      // skills: keyword array (exact term filter) + analyzed copy for token queries like "react" inside "react, node.js"
      skills: { type: "keyword", normalizer: "lc_normalizer" },
      skills_text: { type: "text", analyzer: "title_analyzer" },
      departmentName: { type: "text", analyzer: "title_analyzer" },
      description: { type: "text", analyzer: "title_analyzer", index_options: "freqs", term_vector: "no" },
      postedText: { type: "keyword", index: false, doc_values: false },
      applyUrl: { type: "keyword", index: false, doc_values: false },
      companyLogo: { type: "keyword", index: false, doc_values: false },
      companyColor: { type: "keyword", index: false, doc_values: false },
      salary: { type: "keyword", index: false, doc_values: false },
      experience: { type: "keyword", index: false, doc_values: false },
    },
  },
};

// keyword normalizer used above — must be added to settings.analysis
(JOBS_INDEX_MAPPING.settings.analysis as Record<string, unknown>).normalizer = {
  lc_normalizer: { type: "custom", filter: ["lowercase"] },
};

/** Null-safe string coercion for optional Prisma fields. */
function s(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  const str = String(v).trim();
  return str.length > 0 ? str : null;
}

/**
 * Prisma Job (full or list-select shape) → ES document.
 * Keeps only search-relevant fields; descriptionHtml/blob fields are excluded.
 */
export function jobToEsDoc(job: Record<string, unknown>): Record<string, unknown> {
  const skills = Array.isArray(job.skills) ? (job.skills as unknown[]).map((k) => String(k).trim()).filter(Boolean) : [];
  return {
    id: String(job.id),
    isActive: job.isActive !== false,
    isRemote: job.isRemote === true,
    locationType: s(job.locationType) ?? "onsite",
    type: s(job.type) ?? "full_time",
    experienceLevel: s(job.experienceLevel) ?? "mid",
    department: s(job.department),
    category: s(job.category),
    source: s(job.source),
    sourceCategory: s(job.sourceCategory),
    sourceId: s(job.sourceId),
    postedAtDate: job.postedAtDate ?? null,
    location: s(job.location),
    location_kw: s(job.location),
    city: s(job.city),
    country: s(job.country),
    title: s(job.title) ?? "",
    company: s(job.company) ?? "",
    skills,
    skills_text: skills.join(", "),
    departmentName: s(job.category),
    description: s(job.description),
    postedText: s(job.postedAt),
    applyUrl: s(job.applyUrl),
    companyLogo: s(job.companyLogo) || "",
    companyColor: s(job.companyColor) || "#6366f1",
    salary: s(job.salary),
    experience: s(job.experience),
    matchScore: typeof job.matchScore === "number" ? job.matchScore : 80,
  };
}
