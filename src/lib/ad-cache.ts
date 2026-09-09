// Simple in-memory cache for active advertisements (5-minute TTL)
let cachedAds: any[] = [];
let cacheTimestamp = 0;
const CACHE_TTL = 5 * 60 * 1000;

export function getCachedAds() {
  if (cachedAds.length > 0 && Date.now() - cacheTimestamp < CACHE_TTL) {
    return cachedAds;
  }
  return null;
}

export function setCachedAds(ads: any[]) {
  cachedAds = ads;
  cacheTimestamp = Date.now();
}

export function invalidateAdCache() {
  cachedAds = [];
  cacheTimestamp = 0;
}
