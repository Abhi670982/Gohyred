/**
 * Startup Radar — Genuine Website Logo Discovery & Extraction
 *
 * Inspects a company's verified website on the server-side to extract authentic logo assets:
 * 1. Apple Touch Icon (<link rel="apple-touch-icon" ...>)
 * 2. High-res / SVG Favicon (<link rel="icon" type="image/svg+xml" ...> or <link rel="icon" sizes="...">)
 * 3. JSON-LD Organization schema logo (schema.org/Organization -> logo)
 * 4. Header / Navbar logo (<header img[src*="logo"], nav img[src*="logo"], etc.)
 * 5. OpenGraph logo image (meta[property="og:image"])
 * 6. Standard site icon (<link rel="icon"> / <link rel="shortcut icon">)
 *
 * Every candidate is validated via SSRF protection and head/image fetch verification.
 * Speculative third-party scraper services (Google Favicon, Unavatar, DuckDuckGo) are NEVER stored.
 */

import { load } from 'cheerio';
import { sanitizeExternalUrl, rootDomainOf, isSameSite } from './url-safety';
import { safeFetchImage } from '../ssrf';
import { isValidLogoUrl } from './logo-resolver';

const USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36 GoHyredStartupRadar/1.0';

const FETCH_TIMEOUT_MS = 6000;
const MAX_HTML_BYTES = 1.5 * 1024 * 1024; // 1.5 MB cap

/**
 * Safely fetch homepage HTML.
 */
async function fetchHomepageHtml(targetUrl: string): Promise<{ html: string; finalUrl: string } | null> {
  const safe = await sanitizeExternalUrl(targetUrl);
  if (!safe) return null;

  try {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

    const res = await fetch(safe, {
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      },
      redirect: 'follow',
      signal: controller.signal,
    });

    clearTimeout(timeout);

    if (!res.ok || !res.body) return null;
    const contentType = res.headers.get('content-type') || '';
    if (!/text\/html|application\/xhtml|application\/xml/i.test(contentType)) {
      return null;
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let total = 0;
    const chunks: string[] = [];

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > MAX_HTML_BYTES) {
          await reader.cancel().catch(() => {});
          break;
        }
        chunks.push(decoder.decode(value, { stream: true }));
      }
    }
    chunks.push(decoder.decode());
    const html = chunks.join('');
    return { html, finalUrl: res.url || safe };
  } catch {
    return null;
  }
}

/**
 * Extract prioritized raw candidate logo URLs from parsed HTML.
 */
export function extractLogoCandidatesFromHtml(html: string, baseUrl: string): string[] {
  const candidates: string[] = [];
  const seen = new Set<string>();

  const addCandidate = (rawUrl: string | undefined | null) => {
    if (!rawUrl || typeof rawUrl !== 'string') return;
    const trimmed = rawUrl.trim();
    if (!trimmed || trimmed.startsWith('data:') || trimmed.length <= 4) return;

    try {
      const resolved = new URL(trimmed, baseUrl).toString();
      // Ensure HTTP(S) and not already seen
      if ((resolved.startsWith('http://') || resolved.startsWith('https://')) && !seen.has(resolved)) {
        if (isValidLogoUrl(resolved)) {
          seen.add(resolved);
          candidates.push(resolved);
        }
      }
    } catch {}
  };

  try {
    const $ = load(html);

    // 1. JSON-LD Organization schema logo
    $('script[type="application/ld+json"]').each((_, el) => {
      try {
        const text = $(el).text();
        if (!text) return;
        const data = JSON.parse(text);
        const items = Array.isArray(data) ? data : [data];
        for (const item of items) {
          if (item?.['@type'] === 'Organization' || item?.['@type'] === 'Corporation' || item?.logo) {
            const logo = typeof item.logo === 'string' ? item.logo : item.logo?.url;
            addCandidate(logo);
          }
        }
      } catch {}
    });

    // 2. Apple Touch Icon (high-res official app icon for iOS/Safari, usually 180x180 png)
    $('link[rel="apple-touch-icon"], link[rel="apple-touch-icon-precomposed"]').each((_, el) => {
      addCandidate($(el).attr('href'));
    });

    // 3. SVG Favicon / High-res Icon
    $('link[rel="icon"][type="image/svg+xml"], link[rel="icon"][sizes*="192"], link[rel="icon"][sizes*="512"], link[rel="icon"][sizes*="180"]').each((_, el) => {
      addCandidate($(el).attr('href'));
    });

    // 4. Header / Navbar explicit logo image
    $('header img, nav img, .navbar img, [class*="header" i] img, [class*="navbar" i] img, [class*="logo" i] img, img[class*="logo" i], img[id*="logo" i], img[alt*="logo" i]').each((_, el) => {
      const src = $(el).attr('src') || $(el).attr('data-src');
      const alt = ($(el).attr('alt') || '').toLowerCase();
      const cls = ($(el).attr('class') || '').toLowerCase();
      const id = ($(el).attr('id') || '').toLowerCase();
      const srcLower = (src || '').toLowerCase();

      if (
        srcLower.includes('logo') ||
        alt.includes('logo') ||
        cls.includes('logo') ||
        id.includes('logo') ||
        srcLower.includes('brand')
      ) {
        addCandidate(src);
      }
    });

    // 5. OpenGraph / Twitter branding image
    $('meta[property="og:image"], meta[name="og:image"], meta[property="twitter:image"], meta[name="twitter:image"]').each((_, el) => {
      const content = $(el).attr('content');
      if (content && /logo|brand|icon|avatar|favicon/i.test(content)) {
        addCandidate(content);
      }
    });

    // 6. Standard favicon links
    $('link[rel="icon"], link[rel="shortcut icon"]').each((_, el) => {
      addCandidate($(el).attr('href'));
    });
  } catch {}

  return candidates;
}

/**
 * Discover and verify a genuine logo from a company's website.
 *
 * @param websiteOrDomain URL string or domain (e.g. "https://centricity.co.in" or "swiggy.com")
 * @returns Verified genuine logo URL string, or null if no genuine logo is accessible.
 */
export async function discoverWebsiteLogo(websiteOrDomain: string | null | undefined): Promise<string | null> {
  if (!websiteOrDomain || typeof websiteOrDomain !== 'string') return null;

  const trimmed = websiteOrDomain.trim();
  if (!trimmed) return null;

  const startUrl = trimmed.startsWith('http://') || trimmed.startsWith('https://')
    ? trimmed
    : `https://${trimmed}`;

  // 1. Fetch homepage HTML
  const page = await fetchHomepageHtml(startUrl);
  if (!page || !page.html) {
    // Try fallback to http if https failed
    if (startUrl.startsWith('https://')) {
      const httpUrl = startUrl.replace(/^https:\/\//, 'http://');
      const httpPage = await fetchHomepageHtml(httpUrl);
      if (!httpPage || !httpPage.html) return null;
      return testAndVerifyCandidates(httpPage.html, httpPage.finalUrl);
    }
    return null;
  }

  return testAndVerifyCandidates(page.html, page.finalUrl);
}

/**
 * Verify candidates in priority order using safeFetchImage.
 */
async function testAndVerifyCandidates(html: string, baseUrl: string): Promise<string | null> {
  const candidates = extractLogoCandidatesFromHtml(html, baseUrl);

  // If no candidates in HTML, check standard root apple-touch-icon.png or favicon.ico
  if (candidates.length === 0) {
    try {
      const origin = new URL(baseUrl).origin;
      candidates.push(`${origin}/apple-touch-icon.png`);
      candidates.push(`${origin}/favicon.ico`);
    } catch {}
  }

  // Test candidates in priority order (test up to 6 candidates)
  const toTest = candidates.slice(0, 6);

  for (const candidateUrl of toTest) {
    // Extra safety check: reject third-party scrapers
    if (
      candidateUrl.includes('google.com/s2') ||
      candidateUrl.includes('gstatic.com') ||
      candidateUrl.includes('unavatar.io') ||
      candidateUrl.includes('duckduckgo.com')
    ) {
      continue;
    }

    try {
      const result = await safeFetchImage(candidateUrl, 4000);
      if (result.success && result.buffer && result.buffer.length > 64) {
        // Genuine image asset confirmed
        return candidateUrl;
      }
    } catch {}
  }

  return null;
}
