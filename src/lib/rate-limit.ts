/**
 * rate-limit.ts — backwards-compatible façade over the distributed limiter.
 *
 * This module used to be an in-process sliding-window limiter keyed on the
 * first hop of `x-forwarded-for`, which was bypassable (header rotation) and
 * per-instance (cold start / multi-instance). It now delegates to
 * `src/lib/security/rate-limit.ts` (Redis-backed, atomic, TTL-based, trusted
 * IP) so that every existing call site inherits the hardened behaviour without
 * the risk of a second, divergent limiter existing in the codebase.
 *
 * New code should import from `@/lib/security/rate-limit` directly and use a
 * named rule from `@/lib/security/policy`.
 */

import { NextRequest, NextResponse } from "next/server";
import {
  consumeRateLimit,
  rateLimitResponse,
  type RateLimitResult,
} from "./security/rate-limit";
import { resolveRule, type RateLimitRule } from "./security/policy";
import { getTrustedClientIp } from "./security/client-ip";
import { hashIdentifier } from "./security/email";

export interface RateLimitOptions {
  limit: number;
  windowMs: number;
  identifier?: string;
}

/**
 * Consume one unit and return a 429 response when the budget is exhausted.
 * Preserves the historical signature and response shape.
 */
export async function checkRateLimit(
  req: NextRequest,
  options: RateLimitOptions,
): Promise<NextResponse | null> {
  const ip = getTrustedClientIp(req);
  const limitRule: RateLimitRule = {
    limit: options.limit,
    windowMs: options.windowMs,
    reason: "legacy call-site budget",
  };
  const identifier = options.identifier
    ? options.identifier
    : `ip:${hashIdentifier(ip)}:${req.nextUrl.pathname}`;

  const result: RateLimitResult = await consumeRateLimit({
    bucket: "legacy",
    rule: limitRule,
    identifier,
    req,
  });
  return result.allowed ? null : rateLimitResponse(result);
}

export { resolveRule };
