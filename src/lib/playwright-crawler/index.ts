/**
 * Playwright Crawler — Public API
 *
 * This module provides a completely independent Playwright-based job fetching
 * system that coexists with the existing JobSpy crawler.
 *
 * Architecture:
 *   PLAYWRIGHT ──> Normalized Jobs ──> persistPortalJobs() ──> Database
 *
 * The Playwright system does NOT modify or interfere with:
 *   - JobSpy crawler behavior
 *   - Existing portal fetcher adapters
 *   - Database schema
 *   - Authentication / subscriptions / dashboard
 */

export { crawlPlaywrightJobs } from "./crawler";
export type { PlaywrightCrawlOptions, PlaywrightCrawlResult } from "./crawler";

// Core infrastructure
export { BrowserManager } from "./core/browser-manager";
export { RateLimiter } from "./core/rate-limiter";
export { withRetry, classifyError } from "./core/retry-manager";

// Provider exports
export { createProvider, getAllPlaywrightSources } from "./providers/index";
export { NaukriProvider } from "./providers/naukri-provider";
export { FounditProvider } from "./providers/foundit-provider";
export { InternshalaProvider } from "./providers/internshala-provider";
export { WellfoundProvider } from "./providers/wellfound-provider";
export { GlassdoorProvider } from "./providers/glassdoor-provider";

// Types
export type {
  PlaywrightSource,
  NormalizedJob,
  ProviderFetchParams,
  ProviderPageResult,
  ProviderRunStats,
  ProviderConfig,
  PlaywrightCrawlerConfig,
  ProviderHealthStatus,
} from "./core/types";
