export { BrowserManager, type BrowserManagerOptions } from "./browser-manager";
export { RateLimiter } from "./rate-limiter";
export {
  withRetry,
  classifyError,
  DEFAULT_RETRY_CONFIG,
  type RetryConfig,
  type ErrorCategory,
} from "./retry-manager";
export {
  createPage,
  safeNavigate,
  safeClosePage,
  waitForSelector,
  extractText,
  extractAttribute,
  type PageOptions,
} from "./page-manager";
export type {
  PlaywrightSource,
  NormalizedJob,
  ProviderFetchParams,
  ProviderPageResult,
  ProviderRunStats,
  ProviderConfig,
  PlaywrightCrawlerConfig,
  ProviderHealthStatus,
} from "./types";
export { DEFAULT_PROVIDER_CONFIG, DEFAULT_CRAWLER_CONFIG } from "./types";
export { getBrightDataProxyConfig, isProxyAvailable } from "./proxy-config";
export type { ProxyConfig } from "./proxy-config";
