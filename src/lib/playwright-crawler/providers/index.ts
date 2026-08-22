import type { PlaywrightSource, ProviderConfig } from "../core/types";
import { DEFAULT_PROVIDER_CONFIG } from "../core/types";
import { NaukriProvider } from "./naukri-provider";
import { FounditProvider } from "./foundit-provider";
import { InternshalaProvider } from "./internshala-provider";
import { WellfoundProvider } from "./wellfound-provider";
import { GlassdoorProvider } from "./glassdoor-provider";

/** Map of source name to provider class constructor. */
const PROVIDER_MAP: Record<PlaywrightSource, () => InstanceType<any>> = {
  naukri: () => new NaukriProvider(),
  foundit: () => new FounditProvider(),
  internshala: () => new InternshalaProvider(),
  wellfound: () => new WellfoundProvider(),
  glassdoor: () => new GlassdoorProvider(),
};

/**
 * Create a provider instance for the given source.
 */
export function createProvider(source: PlaywrightSource) {
  const factory = PROVIDER_MAP[source];
  if (!factory) {
    throw new Error(`No Playwright provider registered for source: ${source}`);
  }
  return factory();
}

/**
 * Get all available Playwright source names.
 */
export function getAllPlaywrightSources(): PlaywrightSource[] {
  return Object.keys(PROVIDER_MAP) as PlaywrightSource[];
}

export { NaukriProvider } from "./naukri-provider";
export { FounditProvider } from "./foundit-provider";
export { InternshalaProvider } from "./internshala-provider";
export { WellfoundProvider } from "./wellfound-provider";
export { GlassdoorProvider } from "./glassdoor-provider";
export type { BasePlaywrightProvider } from "./base-provider";
