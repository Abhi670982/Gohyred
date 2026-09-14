/**
 * Location Alias Expansion
 *
 * Expands search terms for well-known tech hub synonyms (e.g. Bangalore <-> Bengaluru)
 * to ensure deterministic, high-accuracy queries without missing jobs or causing
 * repeated searches that waste network egress.
 */

const KNOWN_CITY_SYNONYMS: Record<string, string[]> = {
  bangalore: ['bangalore', 'bengaluru'],
  bengaluru: ['bengaluru', 'bangalore'],
  gurgaon: ['gurgaon', 'gurugram'],
  gurugram: ['gurugram', 'gurgaon'],
  mumbai: ['mumbai', 'bombay'],
  bombay: ['bombay', 'mumbai'],
  calcutta: ['calcutta', 'kolkata'],
  kolkata: ['kolkata', 'calcutta'],
  madras: ['madras', 'chennai'],
  chennai: ['chennai', 'madras'],
  delhi: ['delhi', 'new delhi'],
  'new delhi': ['new delhi', 'delhi'],
};

/**
 * Returns an array of search tokens for a given location query.
 * Always includes the original trimmed query, plus any known city synonyms.
 */
export function expandLocationTerms(rawLocation: string): string[] {
  const loc = (rawLocation || '').trim();
  if (!loc) return [];
  const locLower = loc.toLowerCase();

  const results = new Set<string>();
  results.add(loc);

  for (const [key, synonyms] of Object.entries(KNOWN_CITY_SYNONYMS)) {
    if (locLower.includes(key)) {
      for (const syn of synonyms) {
        results.add(syn);
      }
    }
  }

  return Array.from(results);
}
