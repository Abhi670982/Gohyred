/**
 * Shared static UI labels (single source of truth).
 *
 * These labels intentionally DO NOT depend on live DB counts:
 * rendering them must never trigger a COUNT query (CPU) or a dedicated
 * API request (traffic). The numbers are marketing-level approximations,
 * not exact metrics, and must not be presented as live data.
 */

/** Homepage + Dashboard global job coverage label. */
export const JOB_COVERAGE_LABEL = "20,000+ jobs across all sources";

/** Shown after a search instead of an exact result count. */
export const SEARCH_RESULTS_LABEL = "Showing relevant opportunities";
