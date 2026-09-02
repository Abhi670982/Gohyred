/**
 * SVG Sanitizer & Safe Generator Utility
 * Prevents SVG XSS, XML Injection, and Malformed SVG payload attacks.
 */

const HEX_COLOR_REGEX = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const DEFAULT_FALLBACK_COLOR = '#6366f1';

/**
 * Escapes characters with special meaning in XML/SVG.
 */
export function escapeXml(unsafe: string | null | undefined): string {
  if (!unsafe) return '';
  return String(unsafe)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Validates whether a given color is a strict hex color.
 * Rejects any input with quotes, tags, javascript, or formatting tricks.
 */
export function sanitizeColor(color: string | null | undefined): string {
  if (!color || typeof color !== 'string') {
    return DEFAULT_FALLBACK_COLOR;
  }
  const trimmed = color.trim();
  if (HEX_COLOR_REGEX.test(trimmed)) {
    return trimmed;
  }
  return DEFAULT_FALLBACK_COLOR;
}

/**
 * Sanitizes and extracts the first display letter for fallback avatars.
 * Ensures the result is XML-escaped and strictly a single character.
 */
export function sanitizeAvatarLetter(name: string | null | undefined, defaultLetter = 'J'): string {
  if (!name || typeof name !== 'string') {
    return defaultLetter;
  }
  const trimmed = name.trim();
  if (!trimmed) {
    return defaultLetter;
  }
  // Extract only the first unicode code point
  const firstChar = Array.from(trimmed)[0] || defaultLetter;
  // Ensure it's safe alphanumeric or punctuation, escaped for XML
  return escapeXml(firstChar.toUpperCase());
}

/**
 * Generates a completely secure, hardcoded SVG string for company logo fallbacks.
 * Uses strict escaping and validation to eliminate any vector of XSS.
 */
export function generateSafeFallbackSvg(company: string | null | undefined, rawColor: string | null | undefined): string {
  const safeColor = sanitizeColor(rawColor);
  const safeLetter = sanitizeAvatarLetter(company, 'J');

  return `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" viewBox="0 0 100 100">
  <rect width="100%" height="100%" fill="${safeColor}"/>
  <text x="50%" y="54%" font-family="system-ui, -apple-system, sans-serif" font-weight="bold" font-size="44" fill="#ffffff" dominant-baseline="middle" text-anchor="middle">${safeLetter}</text>
</svg>`;
}

export const SAFE_SVG_HEADERS = {
  'Content-Type': 'image/svg+xml; charset=utf-8',
  'Cache-Control': 'public, max-age=2592000, s-maxage=2592000, stale-while-revalidate=86400',
  'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'",
  'X-Content-Type-Options': 'nosniff',
  'Cross-Origin-Resource-Policy': 'cross-origin',
  'Access-Control-Allow-Origin': '*',
} as const;
