/**
 * Apply URL Preservation Guard (shared by all pipelines)
 *
 * Requirement: preserve the REAL job/application URL when the source provides
 * one; when it does not, keep the existing safe fallback. Never fabricate an
 * application URL and never downgrade a direct job URL to a search-results
 * page.
 */

/** URL patterns that indicate a generic search/listing page, not a job. */
const SEARCH_URL_PATTERNS: RegExp[] = [
  /\/jobs\?[^]*\bq=/i, // search results with query string
  /\/search\?/i,
  /\/jobs\/search/i,
  /\bjobsnaukri\.com\b/i, // Naukri's third-party aggregate mirror
  /\bversion=2\b.*\bseq=\b/i, // LinkedIn redirect wrappers
];

export interface ApplyUrlPair {
  sourceUrl: string | null | undefined;
  applyUrl: string | null | undefined;
}

/**
 * Resolve the best (sourceUrl, applyUrl) pair for a crawled job:
 *  - If the source provided a direct apply URL, it wins as applyUrl.
 *  - applyUrl is never "upgraded" to something worse (e.g. a search page).
 *  - If applyUrl looks like a search page, fall back to sourceUrl.
 *  - If the listing URL itself looks like a search page and no direct apply
 *    URL exists, it is kept as-is (existing safe fallback — no fabrication).
 */
export function resolveApplyUrls(pair: ApplyUrlPair): { sourceUrl: string; applyUrl: string } {
  const sourceUrl = (pair.sourceUrl || "").trim();
  const applyUrl = (pair.applyUrl || "").trim();

  const sourceIsSearch = isSearchResultsUrl(sourceUrl);

  if (applyUrl && !isSearchResultsUrl(applyUrl)) {
    return { sourceUrl: sourceUrl || applyUrl, applyUrl };
  }

  if (applyUrl && isSearchResultsUrl(applyUrl) && sourceUrl && !sourceIsSearch) {
    // applyUrl is a search page but the listing URL is a real job page → swap.
    return { sourceUrl, applyUrl: sourceUrl };
  }

  return { sourceUrl: sourceUrl || applyUrl, applyUrl: applyUrl || sourceUrl };
}

/** True when a URL is a generic search/listing page rather than a job page. */
export function isSearchResultsUrl(url: string | null | undefined): boolean {
  if (!url) return false;
  return SEARCH_URL_PATTERNS.some((re) => re.test(url));
}
