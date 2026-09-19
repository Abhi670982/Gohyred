/**
 * Startup Radar — Logo Resolution System
 *
 * Deterministic, multi-tier company logo resolution:
 * 1. startup.logoUrl (database/crawler logo field if valid)
 * 2. startup.domain (validated clean company domain)
 * 3. Domain extracted from startup.website
 * 4. Domain derived from company name (via canonical dictionary & brand normalizer)
 * 5. Primary Provider: Logo.dev (if NEXT_PUBLIC_LOGODEV_PUBLIC_KEY configured)
 * 6. Edge Provider: Google High-Res Favicon (128px)
 * 7. Secondary Fallbacks: DuckDuckGo ICO & Unavatar
 * 8. Generated initials avatar fallback
 */

import {
  getCanonicalCompanyDomain,
  isRealCompanyDomain
} from './company-domains';

const MAX_FAILURE_CACHE_SIZE = 1000;
const failedLogoUrls = new Set<string>();
const failedDomains = new Set<string>();

/**
 * Mark a logo URL as failed (404/broken/placeholder) for the current session.
 * Prevents repeating failed network requests across re-renders and map operations.
 */
export function markLogoUrlFailed(url: string | null | undefined): void {
  if (!url || typeof url !== 'string') return;
  const trimmed = url.trim();
  if (!trimmed) return;
  if (failedLogoUrls.size >= MAX_FAILURE_CACHE_SIZE) {
    const firstKey = failedLogoUrls.keys().next().value;
    if (firstKey) failedLogoUrls.delete(firstKey);
  }
  failedLogoUrls.add(trimmed);
}

/**
 * Check if a logo URL has already failed in the current session.
 */
export function isLogoUrlFailed(url: string | null | undefined): boolean {
  if (!url || typeof url !== 'string') return true;
  return failedLogoUrls.has(url.trim());
}

/**
 * Mark a domain as having no valid logo for the current session.
 */
export function markDomainFailed(domain: string | null | undefined): void {
  if (!domain || typeof domain !== 'string') return;
  const d = domain.toLowerCase().trim();
  if (!d) return;
  if (failedDomains.size >= MAX_FAILURE_CACHE_SIZE) {
    const firstKey = failedDomains.keys().next().value;
    if (firstKey) failedDomains.delete(firstKey);
  }
  failedDomains.add(d);
}

/**
 * Check if a domain is known to have no valid logo in the current session.
 */
export function isDomainFailed(domain: string | null | undefined): boolean {
  if (!domain || typeof domain !== 'string') return true;
  return failedDomains.has(domain.toLowerCase().trim());
}

/**
 * Validate that a string is a genuine image URL, not empty, placeholder, or third-party scraper.
 */
export function isValidLogoUrl(url: string | null | undefined): boolean {
  if (!url || typeof url !== 'string') return false;
  const trimmed = url.trim();
  if (trimmed.length <= 8) return false;
  if (trimmed === 'undefined' || trimmed === 'null') return false;

  // REJECT any third-party speculative scraper / favicon URLs or parked domain registrar placeholders
  const lower = trimmed.toLowerCase();
  if (
    lower.includes('google.com/s2/favicons') ||
    lower.includes('gstatic.com/favicon') ||
    lower.includes('unavatar.io') ||
    lower.includes('icons.duckduckgo.com') ||
    lower.includes('hugedomains.com') ||
    lower.includes('domainmarket.com') ||
    lower.includes('sedo.com') ||
    lower.includes('dan.com') ||
    lower.includes('parkingcrew') ||
    lower.includes('bodis.com') ||
    lower.includes('afternic.com') ||
    lower.endsWith('.ico')
  ) {
    return false;
  }

  return (
    trimmed.startsWith('http://') ||
    trimmed.startsWith('https://') ||
    trimmed.startsWith('data:image/') ||
    trimmed.startsWith('/')
  );
}

/**
 * Extract clean root domain or hostname from a URL or domain string.
 * "https://www.swiggy.com/about" -> "swiggy.com"
 * "careers.phonepe.com" -> "phonepe.com"
 */
export function extractDomain(input: string | null | undefined): string | null {
  if (!input || typeof input !== 'string') return null;
  const trimmed = input.trim();
  if (!trimmed) return null;

  try {
    let host = '';
    if (!trimmed.includes('/') && !trimmed.startsWith('http')) {
      host = trimmed.toLowerCase().replace(/^www\./, '');
    } else {
      const url = new URL(trimmed.startsWith('http') ? trimmed : `https://${trimmed}`);
      host = url.hostname.toLowerCase().replace(/^www\./, '');
    }

    // Strip common subdomains
    host = host.replace(/^(careers|jobs|career|apply|corp|about|blog|api|app|m)\./, '');

    if (!host.includes('.') || host.includes(' ')) return null;

    // Reject blocked ATS / aggregator domains
    if (!isRealCompanyDomain(host)) {
      return null;
    }

    return host;
  } catch {
    return null;
  }
}

/**
 * Build primary logo URL from a domain if configured with Logo.dev.
 * Does NOT generate third-party favicon URLs.
 */
export function buildDomainLogoUrl(domain: string): string | null {
  const logoDevKey = process.env.NEXT_PUBLIC_LOGODEV_PUBLIC_KEY;
  if (logoDevKey && logoDevKey.trim() !== '') {
    return `https://img.logo.dev/${encodeURIComponent(domain)}?token=${encodeURIComponent(logoDevKey)}&size=128&format=png`;
  }
  return null;
}

export interface LogoResolvable {
  name?: string | null;
  logoUrl?: string | null;
  domain?: string | null;
  website?: string | null;
}

/**
 * Get all ordered candidate logo URLs for a startup.
 * Returns only genuine database logos or Logo.dev (if configured).
 * Does NOT generate Google favicon, Unavatar, or DuckDuckGo fallback requests.
 */
export function getStartupLogoCandidateUrls(startup: LogoResolvable): string[] {
  const candidates: string[] = [];
  const { name, logoUrl, domain, website } = startup;

  // 1. Direct valid database logo URL (if genuine and not failed)
  if (isValidLogoUrl(logoUrl) && !isLogoUrlFailed(logoUrl)) {
    candidates.push(logoUrl!.trim());
    return candidates;
  }

  // 2. Primary Provider: Logo.dev (ONLY if NEXT_PUBLIC_LOGODEV_PUBLIC_KEY configured)
  let d = extractDomain(domain);
  if (!d) {
    d = extractDomain(website);
  }
  if (!d && name) {
    d = getCanonicalCompanyDomain(name);
  }

  if (d && !isDomainFailed(d)) {
    const logoDevKey = process.env.NEXT_PUBLIC_LOGODEV_PUBLIC_KEY;
    if (logoDevKey && logoDevKey.trim() !== '') {
      const logoDevUrl = `https://img.logo.dev/${encodeURIComponent(d)}?token=${encodeURIComponent(logoDevKey)}&size=128&format=png`;
      if (!isLogoUrlFailed(logoDevUrl)) {
        candidates.push(logoDevUrl);
      }
    }
  }

  return candidates;
}

/**
 * Resolve the primary logo URL using the priority waterfall.
 * Excludes URLs/domains known to have failed.
 */
export function resolveStartupLogoUrl(startup: LogoResolvable): string | null {
  const candidates = getStartupLogoCandidateUrls(startup);
  return candidates[0] || null;
}

const INITIALS_FILTER_SUFFIXES = new Set([
  'pvt', 'ltd', 'private', 'limited', 'inc', 'llc', 'llp',
  'corp', 'corporation', 'co'
]);

/**
 * Extract 1-2 character initials consistently from a company name.
 * - Single-word company -> 1st letter (Swiggy -> S, Zomato -> Z, Dream11 -> D, UST -> U, CRED -> C)
 * - Multi-word company -> 1st letter of first 2 words (Urban Company -> UC, Happiest Minds -> HM, Level AI -> LA)
 * - Special characters handled cleanly (S&P Global -> SG)
 * - Ignores legal suffixes (Pvt, Ltd, Limited, Inc, LLC, LLP, Corp)
 * - Maximum 2 characters
 */
export function getInitials(name: string | null | undefined): string {
  if (!name || typeof name !== 'string') return '?';

  let cleaned = name.trim();
  // Handle & as space separator (e.g. "S&P Global" -> "S P Global")
  cleaned = cleaned.replace(/&/g, ' ');

  // Remove non-alphanumeric except spaces
  cleaned = cleaned.replace(/[^a-zA-Z0-9\s]/g, ' ');

  let tokens = cleaned.split(/\s+/).filter(Boolean);
  if (tokens.length === 0) return '?';

  // Strip digits from tokens (e.g. "Dream11" -> "Dream")
  tokens = tokens.map(t => t.replace(/[0-9]/g, '')).filter(t => t.length > 0);
  if (tokens.length === 0) return name.charAt(0).toUpperCase() || '?';

  // Filter out legal suffixes if more meaningful words exist
  const filtered = tokens.filter(t => !INITIALS_FILTER_SUFFIXES.has(t.toLowerCase()));
  const finalTokens = filtered.length > 0 ? filtered : tokens;

  // Single word -> 1st letter
  if (finalTokens.length === 1) {
    return finalTokens[0].charAt(0).toUpperCase();
  }

  // Handle single-letter abbreviation patterns like S P Global -> SG
  if (finalTokens.length >= 3 && finalTokens[0].length === 1 && finalTokens[1].length === 1) {
    return (finalTokens[0].charAt(0) + finalTokens[2].charAt(0)).toUpperCase();
  }

  // Two or more words -> 1st letter of first 2 words
  return (finalTokens[0].charAt(0) + finalTokens[1].charAt(0)).toUpperCase();
}

/**
 * Deterministic color palette for company initials fallback avatars.
 */
export interface InitialsScheme {
  bg: string;
  color: string;
  border?: string;
}

const COLOR_SCHEMES: InitialsScheme[] = [
  { bg: 'linear-gradient(135deg,#4f46e5,#3b82f6)', color: '#ffffff', border: '#818cf8' },
  { bg: 'linear-gradient(135deg,#7c3aed,#6366f1)', color: '#ffffff', border: '#a78bfa' },
  { bg: 'linear-gradient(135deg,#0284c7,#06b6d4)', color: '#ffffff', border: '#38bdf8' },
  { bg: 'linear-gradient(135deg,#059669,#10b981)', color: '#ffffff', border: '#34d399' },
  { bg: 'linear-gradient(135deg,#d97706,#f59e0b)', color: '#ffffff', border: '#fbbf24' },
  { bg: 'linear-gradient(135deg,#e11d48,#f43f5e)', color: '#ffffff', border: '#fb7185' },
  { bg: 'linear-gradient(135deg,#475569,#64748b)', color: '#ffffff', border: '#94a3b8' },
];

export function getInitialsScheme(name: string | null | undefined): InitialsScheme {
  if (!name) return COLOR_SCHEMES[0];
  let hash = 0;
  for (let i = 0; i < name.length; i++) {
    hash = name.charCodeAt(i) + ((hash << 5) - hash);
  }
  return COLOR_SCHEMES[Math.abs(hash) % COLOR_SCHEMES.length];
}
