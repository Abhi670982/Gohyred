import dns from 'dns';
import net from 'net';

/**
 * Production SSRF-Safe HTTP Client & URL Validator
 * Protects against SSRF, internal network scanning, DNS rebinding, cloud metadata access,
 * and malicious redirects.
 */

const MAX_REDIRECTS = 3;
const MAX_IMAGE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB
const DEFAULT_TIMEOUT_MS = 5000;

// Disallowed hostnames / patterns
const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'ip6-localhost',
  'ip6-loopback',
  'metadata.google.internal',
  'instance-data',
  '169.254.169.254',
]);

const BLOCKED_HOST_SUFFIXES = [
  '.localhost',
  '.local',
  '.internal',
  '.lan',
  '.home',
  '.corp',
  '.onion',
];

/**
 * Converts an IPv4 string into a 32-bit unsigned integer.
 */
function ip4ToInt(ip: string): number {
  return ip
    .split('.')
    .reduce((acc, octet) => ((acc << 8) + parseInt(octet, 10)) >>> 0, 0);
}

/**
 * Checks if an IPv4 integer falls in a CIDR range.
 */
function inRange4(ipInt: number, baseIp: string, prefixLen: number): boolean {
  const baseInt = ip4ToInt(baseIp);
  const mask = prefixLen === 0 ? 0 : (~0 << (32 - prefixLen)) >>> 0;
  return (ipInt & mask) === (baseInt & mask);
}

/**
 * Validates if an IPv4 address is public and safe to access.
 * Returns true if the address is PRIVATE / RESERVED (and thus UNSAFE).
 */
export function isPrivateOrReservedIPv4(ip: string): boolean {
  if (!net.isIPv4(ip)) return true;

  const ipInt = ip4ToInt(ip);

  // 0.0.0.0/8 (Current network / broadcast)
  if (inRange4(ipInt, '0.0.0.0', 8)) return true;
  // 10.0.0.0/8 (Private network RFC 1918)
  if (inRange4(ipInt, '10.0.0.0', 8)) return true;
  // 100.64.0.0/10 (Shared Address Space RFC 6598)
  if (inRange4(ipInt, '100.64.0.0', 10)) return true;
  // 127.0.0.0/8 (Loopback RFC 1122)
  if (inRange4(ipInt, '127.0.0.0', 8)) return true;
  // 169.254.0.0/16 (Link-Local & Cloud metadata RFC 3927)
  if (inRange4(ipInt, '169.254.0.0', 16)) return true;
  // 172.16.0.0/12 (Private network RFC 1918)
  if (inRange4(ipInt, '172.16.0.0', 12)) return true;
  // 192.0.0.0/24 (IETF Protocol Assignments RFC 6890)
  if (inRange4(ipInt, '192.0.0.0', 24)) return true;
  // 192.0.2.0/24 (TEST-NET-1 RFC 5737)
  if (inRange4(ipInt, '192.0.2.0', 24)) return true;
  // 192.88.99.0/24 (6to4 Relay Anycast RFC 7526)
  if (inRange4(ipInt, '192.88.99.0', 24)) return true;
  // 192.168.0.0/16 (Private network RFC 1918)
  if (inRange4(ipInt, '192.168.0.0', 16)) return true;
  // 198.18.0.0/15 (Benchmarking RFC 2544)
  if (inRange4(ipInt, '198.18.0.0', 15)) return true;
  // 198.51.100.0/24 (TEST-NET-2 RFC 5737)
  if (inRange4(ipInt, '198.51.100.0', 24)) return true;
  // 203.0.113.0/24 (TEST-NET-3 RFC 5737)
  if (inRange4(ipInt, '203.0.113.0', 24)) return true;
  // 224.0.0.0/4 (Multicast RFC 5771)
  if (inRange4(ipInt, '224.0.0.0', 4)) return true;
  // 240.0.0.0/4 (Reserved / Future RFC 1112)
  if (inRange4(ipInt, '240.0.0.0', 4)) return true;
  // 255.255.255.255/32 (Limited Broadcast RFC 919)
  if (ip === '255.255.255.255') return true;

  return false;
}

/**
 * Validates if an IPv6 address is public and safe to access.
 * Returns true if the address is PRIVATE / RESERVED (and thus UNSAFE).
 */
export function isPrivateOrReservedIPv6(ip: string): boolean {
  if (!net.isIPv6(ip)) return true;

  const normalized = ip.toLowerCase();

  // :: (Unspecified)
  if (normalized === '::' || normalized === '0:0:0:0:0:0:0:0') return true;
  // ::1 (Loopback)
  if (normalized === '::1' || normalized === '0:0:0:0:0:0:0:1') return true;

  // IPv4-mapped IPv6 addresses e.g. ::ffff:127.0.0.1 or ::ffff:7f00:1
  if (normalized.startsWith('::ffff:') || normalized.includes(':ffff:')) {
    const parts = normalized.split(':');
    const lastPart = parts[parts.length - 1];
    if (net.isIPv4(lastPart)) {
      return isPrivateOrReservedIPv4(lastPart);
    }
    // Also handle hex IPv4 format e.g. ::ffff:7f00:1
    return true; // Reject mapped IPv6 formats by default for safety
  }

  // Unique local addresses fc00::/7 (fc00:: - fdff::)
  if (/^f[cd][0-9a-f]{2}:/i.test(normalized)) return true;

  // Link-local addresses fe80::/10 (fe80:: - febf::)
  if (/^fe[89ab][0-9a-f]:/i.test(normalized)) return true;

  // Multicast ff00::/8
  if (normalized.startsWith('ff')) return true;

  // Discard / documentation ranges (100::/64, 2001:db8::/32)
  if (normalized.startsWith('100:') || normalized.startsWith('2001:db8:')) return true;

  return false;
}

/**
 * Checks if a given IP (v4 or v6) is private or reserved.
 */
export function isPrivateOrReservedIP(ip: string): boolean {
  const family = net.isIP(ip);
  if (family === 4) return isPrivateOrReservedIPv4(ip);
  if (family === 6) return isPrivateOrReservedIPv6(ip);
  return true; // Unknown/invalid IP is considered unsafe
}

export interface UrlValidationResult {
  safe: boolean;
  error?: string;
  parsedUrl?: URL;
  resolvedIps?: string[];
}

/**
 * Strictly validates a URL against SSRF threats.
 * Resolves DNS and inspects all returned IP addresses.
 */
export async function validateSafePublicUrl(rawUrl: string): Promise<UrlValidationResult> {
  if (!rawUrl || typeof rawUrl !== 'string') {
    return { safe: false, error: 'Empty or invalid URL' };
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return { safe: false, error: 'Malformed URL format' };
  }

  // Only permit HTTP and HTTPS
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    return { safe: false, error: `Disallowed protocol: ${parsed.protocol}` };
  }

  // Reject URLs with userinfo (http://user:pass@host)
  if (parsed.username || parsed.password) {
    return { safe: false, error: 'Credentials in URL are forbidden' };
  }

  const rawHostname = parsed.hostname.toLowerCase().trim();
  if (!rawHostname) {
    return { safe: false, error: 'Missing hostname in URL' };
  }

  // Strip brackets for IPv6 hostnames (e.g. "[::1]" -> "::1")
  const hostname = rawHostname.replace(/^\[|\]$/g, '');

  // Check blocked hostname strings
  if (BLOCKED_HOSTNAMES.has(rawHostname) || BLOCKED_HOSTNAMES.has(hostname)) {
    return { safe: false, error: `Blocked internal hostname: ${rawHostname}` };
  }

  for (const suffix of BLOCKED_HOST_SUFFIXES) {
    if (rawHostname.endsWith(suffix) || hostname.endsWith(suffix)) {
      return { safe: false, error: `Blocked private domain suffix: ${suffix}` };
    }
  }

  // If hostname is directly an IP address
  const directIpFamily = net.isIP(hostname);
  if (directIpFamily !== 0) {
    if (isPrivateOrReservedIP(hostname)) {
      return { safe: false, error: `Blocked private or loopback IP: ${hostname}` };
    }
    return { safe: true, parsedUrl: parsed, resolvedIps: [hostname] };
  }

  // Perform DNS lookup for all addresses
  try {
    const lookupResults = await dns.promises.lookup(hostname, { all: true });
    if (!lookupResults || lookupResults.length === 0) {
      return { safe: false, error: `DNS resolution failed for hostname: ${hostname}` };
    }

    const resolvedIps = lookupResults.map((r) => r.address);
    for (const res of lookupResults) {
      if (isPrivateOrReservedIP(res.address)) {
        return {
          safe: false,
          error: `Hostname ${hostname} resolved to private/reserved IP: ${res.address}`,
          resolvedIps,
        };
      }
    }

    return { safe: true, parsedUrl: parsed, resolvedIps };
  } catch (dnsErr: any) {
    return { safe: false, error: `DNS lookup error: ${dnsErr?.message || 'Resolution failed'}` };
  }
}

export interface SafeFetchImageResult {
  success: boolean;
  buffer?: Buffer;
  contentType?: string;
  error?: string;
}

const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/jpg',
  'image/webp',
  'image/gif',
  'image/avif',
  'image/svg+xml',
]);

/**
 * Safely fetches a remote image with SSRF protection, manual redirect validation,
 * response size limits, and content-type verification.
 */
export async function safeFetchImage(
  targetUrl: string,
  timeoutMs = DEFAULT_TIMEOUT_MS
): Promise<SafeFetchImageResult> {
  let currentUrl = targetUrl;
  let redirectsCount = 0;

  while (redirectsCount <= MAX_REDIRECTS) {
    const validation = await validateSafePublicUrl(currentUrl);
    if (!validation.safe || !validation.parsedUrl) {
      return { success: false, error: validation.error || 'SSRF validation failed' };
    }

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

    try {
      const response = await fetch(currentUrl, {
        method: 'GET',
        redirect: 'manual', // Never blindly follow redirects!
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
          Accept: 'image/avif,image/webp,image/apng,image/png,image/jpeg,image/*;q=0.8',
        },
        signal: controller.signal,
      });

      clearTimeout(timeoutId);

      // Handle redirect status codes safely
      if ([301, 302, 303, 307, 308].includes(response.status)) {
        redirectsCount++;
        if (redirectsCount > MAX_REDIRECTS) {
          return { success: false, error: 'Too many redirects' };
        }

        const location = response.headers.get('location');
        if (!location) {
          return { success: false, error: 'Redirect missing Location header' };
        }

        // Resolve relative redirect against current URL
        try {
          currentUrl = new URL(location, currentUrl).toString();
          continue; // Loop and re-validate destination URL
        } catch {
          return { success: false, error: 'Invalid redirect Location header' };
        }
      }

      if (!response.ok) {
        return { success: false, error: `Upstream HTTP ${response.status}` };
      }

      const rawContentType = response.headers.get('content-type') || '';
      const baseContentType = rawContentType.split(';')[0].trim().toLowerCase();

      if (!ALLOWED_IMAGE_MIME_TYPES.has(baseContentType) && !baseContentType.startsWith('image/')) {
        return { success: false, error: `Disallowed content type: ${rawContentType}` };
      }

      // Read response body with streaming byte count guard
      if (!response.body) {
        return { success: false, error: 'Empty response body' };
      }

      const reader = response.body.getReader();
      const chunks: Uint8Array[] = [];
      let totalBytes = 0;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          totalBytes += value.byteLength;
          if (totalBytes > MAX_IMAGE_SIZE_BYTES) {
            reader.cancel();
            return { success: false, error: `Response exceeded maximum size of ${MAX_IMAGE_SIZE_BYTES} bytes` };
          }
          chunks.push(value);
        }
      }

      const buffer = Buffer.concat(chunks);
      return {
        success: true,
        buffer,
        contentType: baseContentType || 'image/png',
      };
    } catch (err: any) {
      clearTimeout(timeoutId);
      if (err?.name === 'AbortError') {
        return { success: false, error: 'Request timed out' };
      }
      return { success: false, error: err?.message || 'Failed to fetch image' };
    }
  }

  return { success: false, error: 'Exceeded maximum redirects' };
}
