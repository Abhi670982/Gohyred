/**
 * Startup Radar — SSRF-safe URL validation
 *
 * Location enrichment fetches company websites. Every fetch target must pass
 * through this module so that only public, validated company domains are ever
 * requested. Rules:
 *   - http/https only (no file:, javascript:, data:, ftp:, …)
 *   - no userinfo, no raw IP literals, no single-label hostnames
 *   - no localhost / .local / .internal / intranet-style hosts
 *   - DNS is resolved and every address must be a PUBLIC routable IP
 *     (blocks 10/8, 172.16/12, 192.168/16, 127/8, 169.254/16 — incl. cloud
 *      metadata 169.254.169.254 — CGNAT, multicast/reserved, IPv6 loopback,
 *      link-local, ULA and IPv4-mapped equivalents)
 *
 * All fetch attempts in website-discovery.ts go through these checks.
 */

import dns from "node:dns";
import net from "node:net";

const { lookup } = dns.promises;

// ── Hostname blocklist / policy ───────────────────────────────────────────

const RESERVED_HOST_PATTERNS = [
  /^localhost$/i,
  /\.localhost$/i,
  /\.local$/i,
  /\.internal$/i,
  /\.lan$/i,
  /\.home$/i,
  /\.corp$/i,
  /\.intranet$/i,
  /\.localdomain$/i,
  /\.onion$/i,
  /\.example$/i,
  /\.test$/i,
  /\.invalid$/i,
  /^metadata\.google\.internal$/i,
  /\.cloudfront\.internal$/i,
  /\.ec2\.internal$/i,
];

function hostnameBlocked(host: string): string | null {
  if (!host) return "empty host";
  for (const p of RESERVED_HOST_PATTERNS) if (p.test(host)) return `reserved hostname: ${host}`;
  return null;
}

function isPrivateIpv4(ip: string): boolean {
  const parts = ip.split(".").map(Number);
  if (parts.length !== 4 || parts.some((p) => Number.isNaN(p) || p < 0 || p > 255)) return true;
  const [a, b] = parts;
  // 0/8, 10/8, 100.64/10 (CGNAT), 127/8, 169.254/16 (link-local / cloud
  // metadata), 172.16/12, 192.0.0/24, 192.168/16, 198.18/15, 224/4+ (multicast).
  if (a === 0) return true;
  if (a === 10) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 0) return true;
  if (a === 192 && b === 168) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a >= 224) return true;
  return false;
}

function isPrivateIp(ip: string): boolean {
  if (net.isIPv4(ip)) return isPrivateIpv4(ip);
  if (net.isIPv6(ip)) {
    const lower = ip.toLowerCase();
    if (lower === "::" || lower === "::1") return true;
    if (lower.startsWith("fc") || lower.startsWith("fd")) return true; // ULA fc00::/7
    if (lower.startsWith("fe8") || lower.startsWith("fe9") || lower.startsWith("fea") || lower.startsWith("feb")) return true; // link-local fe80::/10
    if (lower.startsWith("ff")) return true; // multicast
    // IPv4-mapped ::ffff:a.b.c.d
    const mapped = lower.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (mapped) return isPrivateIpv4(mapped[1]);
    return false;
  }
  return true; // not parseable as IP → treat as unsafe literal
}

// DNS lookup cache: hostname → resolved public IPv4s (enrichment re-checks
// the same handful of domains across a bounded batch).
const dnsCache = new Map<string, string[] | null>();

async function resolvePublicAddresses(host: string): Promise<string[] | null> {
  if (dnsCache.has(host)) return dnsCache.get(host) || null;
  try {
    const records = await lookup(host, { all: true, verbatim: true });
    const ips = records.map((r) => r.address);
    const publicIps = ips.filter((ip) => !isPrivateIp(ip));
    const result = publicIps.length > 0 ? publicIps : null;
    dnsCache.set(host, result);
    return result;
  } catch {
    dnsCache.set(host, null);
    return null;
  }
}

/** Strip the well-known country/TLD suffix to derive a root domain. */
export function rootDomainOf(host: string): string {
  const h = (host || "").toLowerCase().replace(/^www\./, "").replace(/\.$/, "");
  // Indian second-level domains: delhi.gov.in, xyz.co.in …
  if (/\.(co|com|org|net|ac|edu|gov|gen|res|firm|ind|info)\.in$/.test(h)) {
    return h.split(".").slice(-3).join(".");
  }
  const parts = h.split(".");
  return parts.length >= 2 ? parts.slice(-2).join(".") : h;
}

/** True when `host` equals `rootDomain` or is a subdomain of it. */
export function isSameSite(host: string, rootDomain: string): boolean {
  const h = (host || "").toLowerCase().replace(/^www\./, "");
  return h === rootDomain || h.endsWith(`.${rootDomain}`);
}

/**
 * Validate a raw URL string for server-side fetching.
 * Returns a canonical http(s) URL or null when unsafe/unresolvable.
 */
export async function sanitizeExternalUrl(raw: string): Promise<string | null> {
  if (!raw || typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.length > 2048) return null;

  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  if (url.username || url.password) return null;
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!host) return null;

  // IP literals are rejected outright — company sites resolve via hostnames.
  if (net.isIP(host)) return null;
  // Single-label hostnames (http://intranet) are internal-looking → reject.
  if (!host.includes(".")) return null;

  const reason = hostnameBlocked(host);
  if (reason) return null;

  const publicIps = await resolvePublicAddresses(host);
  if (!publicIps || publicIps.length === 0) return null;

  url.hash = "";
  return url.toString();
}

/**
 * Cheap synchronous check for SAME-SITE page links discovered inside an
 * already-validated page. Network/DNS are not re-checked here — the root page
 * validated the domain; subpage links must just stay on that domain.
 */
export function isSafeSameSiteLink(raw: string | null | undefined, rootDomain: string): boolean {
  if (!raw || typeof raw !== "string") return false;
  try {
    const url = new URL(raw.trim());
    if (url.protocol !== "http:" && url.protocol !== "https:") return false;
    if (!isSameSite(url.hostname, rootDomain)) return false;
    return true;
  } catch {
    return false;
  }
}

/** Resolve a possibly-relative link on a validated page to its absolute form. */
export function resolvePageLink(raw: string, baseUrl: string, rootDomain: string): string | null {
  try {
    const url = new URL(raw.trim(), baseUrl);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (!isSameSite(url.hostname, rootDomain)) return null;
    url.hash = "";
    return url.toString();
  } catch {
    return null;
  }
}
