/**
 * client-ip.ts — the single source of client-IP truth for every security
 * control in GoHyred.
 *
 * Why this exists
 *   The previous implementation read the FIRST hop of `x-forwarded-for` in five
 *   different places. That value is client-controlled unless the edge strips
 *   and re-appends it, so an attacker could mint a new "IP" per request and
 *   walk straight through every IP-keyed rate limit.
 *
 * Resolution order (first match wins)
 *   1. `TRUSTED_IP_HEADER`            — explicit operator configuration.
 *   2. `x-vercel-forwarded-for`       — set by the Vercel edge, overwritten on
 *                                       every request; not client-spoofable.
 *   3. `cf-connecting-ip`             — set by Cloudflare when proxied.
 *   4. `true-client-ip`               — set by some enterprise edges.
 *   5. `x-forwarded-for`              — ONLY when `TRUSTED_PROXY_HOPS > 0`.
 *                                       The client IP is read at index
 *                                       `parts.length - hops` (the standard
 *                                       `trust proxy = N` semantic: the entry
 *                                       appended by the outermost trusted proxy).
 *                                       Do NOT use `length - 1 - hops` — that
 *                                       reads the client-controlled prefix
 *                                       whenever exactly one proxy is trusted.
 *                                       Default 0 → untrusted.
 *   6. `x-real-ip`                    — only when `TRUSTED_PROXY_HOPS > 0`.
 *   7. `unknown`                      — all such callers share ONE bucket,
 *                                       which is conservative (no bypass) and
 *                                       is alerted on.
 *
 * `x-forwarded-for` values are still available via `getUntrustedForwardedFor`
 * for LOGGING only — never for a rate-limit key.
 */

import { maskIpForLog } from "./email";

export const UNKNOWN_IP = "unknown";

const IPV4_RE = /^(?:\d{1,3}\.){3}\d{1,3}$/;
const IPV6_RE = /^[0-9a-fA-F:]+$/;

function isPlausibleIp(value: string): boolean {
  if (!value || value.length > 64) return false;
  if (IPV4_RE.test(value)) {
    return value.split(".").every((o) => Number(o) >= 0 && Number(o) <= 255);
  }
  if (value.includes(":")) return IPV6_RE.test(value);
  return false;
}

function configuredHeaderName(): string | null {
  const configured = process.env.TRUSTED_IP_HEADER?.trim();
  if (!configured) return null;
  const lower = configured.toLowerCase();
  if (lower === "x-forwarded-for") return null; // never trust a chainable header
  return lower;
}

function trustedProxyHops(): number {
  const parsed = parseInt(process.env.TRUSTED_PROXY_HOPS || "", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

/**
 * Resolve the client IP for security decisions.
 * Returns `unknown` when nothing trustworthy is available.
 */
export function getTrustedClientIp(req: { headers: Headers }): string {
  const headers = req.headers;

  const explicit = configuredHeaderName();
  if (explicit) {
    const value = headers.get(explicit)?.trim();
    if (value) {
      const first = value.split(",")[0].trim();
      if (isPlausibleIp(first)) return first;
    }
  }

  for (const header of ["x-vercel-forwarded-for", "cf-connecting-ip", "true-client-ip"]) {
    const value = headers.get(header)?.trim();
    if (value) {
      const first = value.split(",")[0].trim();
      if (isPlausibleIp(first)) return first;
    }
  }

  const hops = trustedProxyHops();
  if (hops > 0) {
    const chain = headers.get("x-forwarded-for");
    if (chain) {
      const parts = chain
        .split(",")
        .map((p) => p.trim())
        .filter(Boolean);
      // The entry at distance `hops - 1` from the right was appended by the
      // OUTERMOST trusted proxy, i.e. index `parts.length - hops`. Anything to
      // its left was written by the client or by an untrusted intermediary and
      // is therefore attacker controlled. (Taking `length - 1 - hops` instead
      // would read the spoofable prefix whenever exactly one proxy is trusted.)
      const index = parts.length - hops;
      if (index >= 0 && index < parts.length && isPlausibleIp(parts[index])) {
        return parts[index];
      }
    }
    const realIp = headers.get("x-real-ip")?.trim();
    if (realIp && isPlausibleIp(realIp)) return realIp;
  }

  return UNKNOWN_IP;
}

/**
 * Raw, untrusted forwarding headers — for LOGGING and debugging only.
 * Must never be used to build a rate-limit key or an authorization decision.
 */
export function getUntrustedForwardedFor(req: { headers: Headers }): string {
  return (
    req.headers.get("x-forwarded-for") ||
    req.headers.get("x-real-ip") ||
    req.headers.get("x-vercel-forwarded-for") ||
    ""
  );
}

/** Masked form for console output — never log a raw IP. */
export function safeIpForLog(ip: string | null | undefined): string {
  return maskIpForLog(ip);
}

/** Truncated user-agent for storage/logging. */
export function safeUserAgent(req: { headers: Headers } | null | undefined): string {
  if (!req) return "";
  return (req.headers.get("user-agent") || "").slice(0, 300);
}
