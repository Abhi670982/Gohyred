import { JobPortalSource } from "./adapters/base-adapter";
import { JobProvider } from "./providers/job-provider.interface";
import { ApifyProvider } from "./providers/apify-provider";
import { BrightDataProxyProvider } from "./providers/brightdata-provider";
import { SerpApiProvider } from "./providers/serpapi-provider";
import { DirectPortalProvider } from "./providers/direct-provider";

export const apifyProvider = new ApifyProvider();
export const brightDataProvider = new BrightDataProxyProvider();
export const serpApiProvider = new SerpApiProvider();
export const directProvider = new DirectPortalProvider();

/**
 * Ordered Provider Priority Chains per Job Source.
 * Each source executes providers sequentially in priority order.
 * If Provider #1 fails, execution seamlessly falls back to Provider #2, etc.
 */
export const providerChains: Record<JobPortalSource, JobProvider[]> = {
  linkedin: [apifyProvider, brightDataProvider, serpApiProvider, directProvider],
  naukri: [apifyProvider, brightDataProvider, serpApiProvider],
  wellfound: [apifyProvider, brightDataProvider, directProvider],
  indeed: [apifyProvider, brightDataProvider, serpApiProvider, directProvider],
  foundit: [apifyProvider, brightDataProvider, serpApiProvider],
  internshala: [brightDataProvider, directProvider, serpApiProvider],
};

export function getProviderChainForSource(source: JobPortalSource): JobProvider[] {
  return providerChains[source] || [directProvider];
}
