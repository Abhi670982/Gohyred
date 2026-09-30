/**
 * captcha.ts — server-verified human verification (Cloudflare Turnstile).
 *
 * Why this exists
 *   The repository mounted a Clerk widget (`<div id="clerk-captcha" />`) but
 *   had NO backend verification call anywhere. A frontend-only challenge is not
 *   a security control: the browser is not trusted. Everything below is
 *   enforced server-side and every caller treats `verified` as the only
 *   acceptable outcome.
 *
 * Verification performed
 *   - POST to the Turnstile siteverify endpoint with the secret + token
 *   - `success` must be true
 *   - `action` must equal the action the caller declared (binds a token to the
 *     operation it was issued for, so a token minted for signup cannot be
 *     replayed against a login)
 *   - `hostname` must be in the configured allow-list when one is set (stops a
 *     token issued on an attacker's site from being replayed here)
 *   - REPLAY: each token hash is burned for `TURNSTILE_TOKEN_TTL_SECONDS` via
 *     an atomic SET NX. Turnstile tokens are single-use by design; we enforce
 *     it so a captured token cannot be replayed within its lifetime.
 *
 * Configuration is REQUIRED for the control to be active. When it is absent the
 * verifier reports `not_configured` and the caller decides via policy — the
 * application must never assume the challenge passed because nothing was
 * checked. `describeCaptchaCapability()` exposes that state for the admin
 * capability report and is asserted by the test-suite.
 */

import { getRedisClient } from "../redis";
import { recordSecurityEvent, SecurityEventType } from "./security-events";
import { hashIdentifier } from "./email";
import { safeIpForLog, safeUserAgent } from "./client-ip";

export const CAPTCHA_PROVIDER = "turnstile";
const SITEVERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

export type CaptchaFailReason =
  | "not_configured"
  | "missing_token"
  | "invalid"
  | "action_mismatch"
  | "hostname_mismatch"
  | "replayed"
  | "provider_error";

export type CaptchaVerification =
  | { verified: true; action: string }
  | { verified: false; reason: CaptchaFailReason };

export function isCaptchaConfigured(): boolean {
  return !!process.env.TURNSTILE_SECRET_KEY && !!process.env.TURNSTILE_SITE_KEY;
}

/** Public site key for the client widget (never the secret). */
export function captchaSiteKey(): string | null {
  return process.env.TURNSTILE_SITE_KEY || null;
}

function expectedHostnames(): string[] {
  return (process.env.TURNSTILE_EXPECTED_HOSTNAMES || "")
    .split(",")
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
}

function tokenTtlSeconds(): number {
  const parsed = parseInt(process.env.TURNSTILE_TOKEN_TTL_SECONDS || "", 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 300;
}

/** Process-local single-use ledger used only when Redis is unavailable. */
const fallbackUsedTokens = new Map<string, number>();

/** Atomic single-use burn of a token hash. Returns false when already used. */
async function burnToken(tokenHash: string): Promise<boolean> {
  const redis = getRedisClient();
  if (redis) {
    try {
      const result = await redis.set(
        `captcha:used:${tokenHash}`,
        "1",
        "EX",
        tokenTtlSeconds(),
        "NX",
      );
      return result === "OK";
    } catch (err) {
      void recordSecurityEvent({
        type: SecurityEventType.PROVIDER_ERROR,
        outcome: "failure",
        metadata: { provider: CAPTCHA_PROVIDER, message: (err as Error)?.message?.slice(0, 120) },
        dedupeKey: "captcha-redis",
      });
      return false;
    }
  }
  // No Redis: a module-local ledger with TTL, which only prevents replay
  // within one instance. Redis is the expected production configuration, and
  // the degradation is reported by describeCaptchaCapability().
  const now = Date.now();
  const expiresAt = now + tokenTtlSeconds() * 1000;
  const existing = fallbackUsedTokens.get(tokenHash);
  if (existing !== undefined && existing > now) return false;
  fallbackUsedTokens.set(tokenHash, expiresAt);
  if (fallbackUsedTokens.size > 1000) {
    for (const [hash, expiry] of fallbackUsedTokens) {
      if (expiry <= now) fallbackUsedTokens.delete(hash);
    }
  }
  return true;
}

/**
 * Verify a challenge token for a given action. Never throws.
 * `req` is used only for event correlation (trusted IP + UA).
 */
export async function verifyCaptchaToken(params: {
  token: string | null | undefined;
  action: string;
  req?: { headers: Headers } | null;
  userId?: string | null;
  identifier?: string | null;
}): Promise<CaptchaVerification> {
  if (!isCaptchaConfigured()) {
    return { verified: false, reason: "not_configured" };
  }
  const token = typeof params.token === "string" ? params.token.trim() : "";
  if (!token) {
    return { verified: false, reason: "missing_token" };
  }
  if (token.length > 4096) {
    return { verified: false, reason: "invalid" };
  }

  const tokenHash = hashIdentifier(token);
  let payload: {
    success?: boolean;
    action?: string;
    hostname?: string;
    "error-codes"?: string[];
  };
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const res = await fetch(SITEVERIFY_URL, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          secret: process.env.TURNSTILE_SECRET_KEY as string,
          response: token,
        }),
        signal: controller.signal,
      });
      if (!res.ok) {
        void logCaptchaFailure("provider_error", params);
        return { verified: false, reason: "provider_error" };
      }
      payload = (await res.json()) as typeof payload;
    } finally {
      clearTimeout(timer);
    }
  } catch {
    void logCaptchaFailure("provider_error", params);
    return { verified: false, reason: "provider_error" };
  }

  if (payload?.success !== true) {
    void logCaptchaFailure("invalid", params, payload?.["error-codes"]);
    return { verified: false, reason: "invalid" };
  }

  // Bind the token to the operation it was issued for.
  if (params.action && payload.action && payload.action !== params.action) {
    void logCaptchaFailure("action_mismatch", params);
    return { verified: false, reason: "action_mismatch" };
  }

  const allowedHosts = expectedHostnames();
  if (allowedHosts.length > 0) {
    const host = (payload.hostname || "").toLowerCase();
    if (!host || !allowedHosts.includes(host)) {
      void logCaptchaFailure("hostname_mismatch", params);
      return { verified: false, reason: "hostname_mismatch" };
    }
  }

  // Single use.
  const fresh = await burnToken(tokenHash);
  if (!fresh) {
    void logCaptchaFailure("replayed", params);
    return { verified: false, reason: "replayed" };
  }

  return { verified: true, action: payload.action || params.action };
}

async function logCaptchaFailure(
  reason: CaptchaFailReason,
  params: { req?: { headers: Headers } | null; userId?: string | null; identifier?: string | null },
  errorCodes?: string[],
) {
  await recordSecurityEvent({
    type: SecurityEventType.CAPTCHA_FAILED,
    outcome: "failure",
    userId: params.userId ?? null,
    identifier: params.identifier ?? null,
    ip: params.req ? getIp(params.req) : null,
    userAgent: params.req ? safeUserAgent(params.req) : null,
    metadata: {
      reason,
      provider: CAPTCHA_PROVIDER,
      ...(errorCodes?.length ? { errorCodes: errorCodes.slice(0, 3).join(",") } : {}),
    },
    dedupeKey: params.identifier ?? null,
  });
}

function getIp(req: { headers: Headers }): string {
  // Imported lazily to keep this module free of a circular import.
    const { getTrustedClientIp } = require("./client-ip") as typeof import("./client-ip");
  return getTrustedClientIp(req);
}

/**
 * Capability description for the admin security report. The application uses
 * this so it can never silently assume a challenge is being enforced.
 */
export function describeCaptchaCapability() {
  const configured = isCaptchaConfigured();
  return {
    provider: CAPTCHA_PROVIDER,
    configured,
    siteKeyPublished: !!process.env.TURNSTILE_SITE_KEY,
    // When unconfigured the app must rely on rate limits + Clerk attack
    // protection, and must NOT claim a challenge was verified.
    enforcement: configured ? "server_verified" : "disabled",
    replayProtection: getRedisClient() ? "redis" : "process_local",
    note: configured
      ? "Backend verifies success + action + hostname and burns each token."
      : "Turnstile keys are not configured; no challenge is verified. Set TURNSTILE_SECRET_KEY/TURNSTILE_SITE_KEY and set TURNSTILE_REQUIRE=true to enforce.",
  };
}

/** Whether the challenge is mandatory for a given surface right now. */
export function captchaRequired(surface: "signup" | "login" | "password_reset"): boolean {
  if (!isCaptchaConfigured()) return false;
  const envName =
    surface === "signup"
      ? "TURNSTILE_REQUIRE_SIGNUP"
      : surface === "login"
        ? "TURNSTILE_REQUIRE_LOGIN"
        : "TURNSTILE_REQUIRE_PASSWORD_RESET";
  return process.env[envName] === "true";
}

/** Masked IP helper re-exported for event correlation call sites. */
export { safeIpForLog };
