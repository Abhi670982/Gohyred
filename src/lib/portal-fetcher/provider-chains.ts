import { JobPortalSource } from "./adapters/base-adapter";
import { JobProvider } from "./providers/job-provider.interface";
import { ApifyProvider } from "./providers/apify-provider";
import { BrightDataProxyProvider } from "./providers/brightdata-provider";
import { SerpApiProvider } from "./providers/serpapi-provider";
import { ScraperApiProvider } from "./providers/scraperapi-provider";
import { DirectPortalProvider } from "./providers/direct-provider";

export const apifyProvider = new ApifyProvider();
export const brightDataProvider = new BrightDataProxyProvider();
export const serpApiProvider = new SerpApiProvider();
export const scraperApiProvider = new ScraperApiProvider();
export const directProvider = new DirectPortalProvider();

/**
 * Ordered Provider Priority Chains per Job Source.
 * Each source executes providers sequentially in priority order.
 * If Provider #1 fails, execution seamlessly falls back to Provider #2, etc.
 */
export const providerChains: Record<JobPortalSource, JobProvider[]> = {
  linkedin: [apifyProvider, brightDataProvider, serpApiProvider, scraperApiProvider, directProvider],
  naukri: [apifyProvider, brightDataProvider, serpApiProvider, scraperApiProvider],
  wellfound: [apifyProvider, brightDataProvider, scraperApiProvider, directProvider],
  indeed: [apifyProvider, brightDataProvider, serpApiProvider, scraperApiProvider, directProvider],
  foundit: [apifyProvider, brightDataProvider, serpApiProvider, scraperApiProvider],
  internshala: [brightDataProvider, directProvider, serpApiProvider, scraperApiProvider],
};

export function getProviderChainForSource(source: JobPortalSource): JobProvider[] {
  return providerChains[source] || [directProvider];
}
