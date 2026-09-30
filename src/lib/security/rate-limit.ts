/**
 * rate-limit.ts — ONE distributed, atomic, TTL-based rate limiter for every
 * security control in GoHyred.
 *
 * Properties
 *   - DISTRIBUTED: fixed-window counters in Redis (the infrastructure the
 *     project already runs), so limits hold across serverless instances,
 *     regions and cold starts.
 *   - ATOMIC: a single Lua script performs INCR + EXPIRE so a concurrent burst
 *     cannot create keys without a TTL or double-count.
 *   - RACE-SAFE: the script returns the post-increment count; the decision is
 *     made from that value alone.
 *   - FAIL BEHAVIOUR IS EXPLICIT: if Redis is not configured the limiter runs
 *     in a process-local window (documented degradation, still enforced for
 *     that instance). If Redis IS configured but errors, the request falls
 *     back to the same process-local window AND a `rate_limit_degraded` event
 *     is recorded, so a Redis outage is visible rather than silent. It never
 *     fails OPEN globally and never fails the user's request with a 500.
 *   - NO PII IN KEYS: identifiers are hashed by the caller (see email.ts).
 *
 * Fixed window (not sliding) is a deliberate trade-off: it costs at most one
 * extra request at a window boundary and buys a single O(1) Redis round trip.
 */

import { getRedisClient } from "../redis";
import { getTrustedClientIp, safeUserAgent } from "./client-ip";
import { recordSecurityEvent, SecurityEventType } from "./security-events";
import { hashIdentifier } from "./email";
import { resolveRule, type RateLimitRule, type RateLimitRuleName } from "./policy";
import { NextResponse } from "next/server";

export type RateLimitBackend = "redis" | "memory";

export interface RateLimitResult {
  allowed: boolean;
  limit: number;
  remaining: number;
  /** Epoch ms when the current window ends. */
  resetAt: number;
  retryAfterSec: number;
  backend: RateLimitBackend;
  /** True when Redis was expected but unavailable and a local window was used. */
  degraded: boolean;
}

export interface EnforceOptions {
  /** Logical bucket name — namespaces the Redis key. */
  bucket: string;
  /** Rate limit rule to apply. */
  rule: RateLimitRule;
  /**
   * Subject of the limit. Use a hashed key from email.ts
   * (`ipRateLimitKey`, `emailRateLimitKey`, `subjectRateLimitKey`).
   */
  identifier: string;
  /** Request used to resolve IP / user agent for events. */
  req?: { headers: Headers } | null;
  userId?: string | null;
  clerkUserId?: string | null;
  /** Log a `rate_limit_blocked` event when the limit is hit. */
  onBlockedEvent?: boolean;
}

const FIXED_WINDOW_LUA = `
local count = redis.call('INCR', KEYS[1])
if count == 1 then
  redis.call('PEXPIRE', KEYS[1], ARGV[1])
end
local ttl = redis.call('PTTL', KEYS[1])
return {count, ttl}
`;

/** Process-local fallback window store. */
interface LocalStore {
  count: number;
  resetAt: number;
}
const localStore = new Map<string, LocalStore>();
let lastLocalSweep = 0;

function sweepLocalStore(now: number) {
  if (now - lastLocalSweep < 60_000) return;
  lastLocalSweep = now;
  for (const [key, entry] of localStore) {
    if (entry.resetAt <= now) localStore.delete(key);
  }
}

function localResult(key: string, rule: RateLimitRule, now: number, degraded: boolean): RateLimitResult {
  sweepLocalStore(now);
  let entry = localStore.get(key);
  if (!entry || entry.resetAt <= now) {
    entry = { count: 0, resetAt: now + rule.windowMs };
    localStore.set(key, entry);
  }
  entry.count += 1;
  const allowed = entry.count <= rule.limit;
  return {
    allowed,
    limit: rule.limit,
    remaining: Math.max(0, rule.limit - entry.count),
    resetAt: entry.resetAt,
    retryAfterSec: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)),
    backend: "memory",
    degraded,
  };
}

function redisKey(bucket: string, identifier: string): string {
  return `rl:${bucket}:${identifier}`;
}

/** Resolve the rule by name and apply any env override. */
export function rule(name: RateLimitRuleName): RateLimitRule {
  return resolveRule(name);
}

/**
 * Consume one unit from a bucket. Returns the decision; never throws and never
 * returns 500.
 */
export async function consumeRateLimit(options: EnforceOptions): Promise<RateLimitResult> {
  const { bucket, rule: limitRule, identifier } = options;
  const now = Date.now();
  const key = redisKey(bucket, identifier);

  const redis = getRedisClient();
  if (redis) {
    try {
      const raw = (await redis.eval(
        FIXED_WINDOW_LUA,
        1,
        key,
        String(limitRule.windowMs),
      )) as [number, number];
      const count = Number(raw?.[0] ?? 1);
      const ttlMs = Number(raw?.[1] ?? limitRule.windowMs);
      const allowed = count <= limitRule.limit;
      if (!allowed && options.onBlockedEvent !== false) {
        void recordBlockedEvent(bucket, identifier, options, limitRule);
      }
      return {
        allowed,
        limit: limitRule.limit,
        remaining: Math.max(0, limitRule.limit - count),
        resetAt: now + Math.max(ttlMs, 0),
        retryAfterSec: Math.max(1, Math.ceil(Math.max(ttlMs, 0) / 1000)),
        backend: "redis",
        degraded: false,
      };
    } catch (err) {
      // Redis configured but unusable: degrade to a process-local window and
      // make the degradation observable instead of silently losing the limit.
      void recordSecurityEvent({
        type: SecurityEventType.RATE_LIMIT_DEGRADED,
        outcome: "failure",
        metadata: { bucket, message: (err as Error)?.message?.slice(0, 120) || "redis_error" },
        dedupeKey: bucket,
      });
      return localResult(key, limitRule, now, true);
    }
  }

  return localResult(key, limitRule, now, false);
}

async function recordBlockedEvent(
  bucket: string,
  identifier: string,
  options: EnforceOptions,
  limitRule: RateLimitRule,
) {
  const ip = options.req ? getTrustedClientIp(options.req) : null;
  await recordSecurityEvent({
    type: SecurityEventType.RATE_LIMIT_BLOCKED,
    outcome: "blocked",
    userId: options.userId ?? null,
    clerkUserId: options.clerkUserId ?? null,
    identifier,
    ip,
    userAgent: options.req ? safeUserAgent(options.req) : null,
    metadata: { bucket, limit: limitRule.limit, windowMs: limitRule.windowMs },
    dedupeKey: `${bucket}:${identifier}`,
    dedupeWindowMs: 60_000,
  });
}

/** Non-consuming peek at a bucket's remaining budget (Redis only; null if unavailable). */
export async function peekRateLimit(
  bucket: string,
  identifier: string,
  limitRule: RateLimitRule,
): Promise<number | null> {
  const redis = getRedisClient();
  if (!redis) return null;
  try {
    const value = await redis.get(redisKey(bucket, identifier));
    if (value === null) return limitRule.limit;
    return Math.max(0, limitRule.limit - parseInt(value, 10));
  } catch {
    return null;
  }
}

/** Standard 429 response with the usual rate-limit headers. */
export function rateLimitResponse(result: RateLimitResult, message?: string): NextResponse {
  const retryAfter = String(Math.max(1, result.retryAfterSec));
  return NextResponse.json(
    {
      success: false,
      error: message ?? "Too many requests. Please try again later.",
      code: "RATE_LIMITED",
      retryAfter: Number(retryAfter),
    },
    {
      status: 429,
      headers: {
        "Retry-After": retryAfter,
        "X-RateLimit-Limit": String(result.limit),
        "X-RateLimit-Remaining": String(result.remaining),
        "X-RateLimit-Reset": String(Math.ceil(result.resetAt / 1000)),
        ...(result.degraded ? { "X-RateLimit-Degraded": "memory" } : {}),
      },
    },
  );
}

/**
 * Convenience: consume from a named rule using a hashed identifier and return
 * a 429 response when the budget is exhausted.
 */
export async function enforceRateLimit(
  options: Omit<EnforceOptions, "rule"> & {
    rule: RateLimitRuleName | RateLimitRule;
    message?: string;
  },
): Promise<NextResponse | null> {
  const resolved =
    typeof options.rule === "string" ? resolveRule(options.rule) : options.rule;
  const result = await consumeRateLimit({ ...options, rule: resolved });
  return result.allowed ? null : rateLimitResponse(result, options.message);
}

/**
 * IP-keyed helper that uses the TRUSTED client IP (never a spoofable header).
 */
export async function enforceIpRateLimit(options: {
  req: { headers: Headers };
  bucket: string;
  rule: RateLimitRuleName;
  message?: string;
}): Promise<NextResponse | null> {
  const ip = getTrustedClientIp(options.req);
  return enforceRateLimit({
    req: options.req,
    bucket: options.bucket,
    rule: options.rule,
    identifier: `ip:${hashIdentifier(ip)}`,
    message: options.message,
  });
}
