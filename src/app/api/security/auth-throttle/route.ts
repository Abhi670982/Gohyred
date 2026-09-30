/**
 * POST /api/security/auth-throttle
 *
 * Server-side pre-authentication throttle for sign-in.
 *
 * Clerk remains the authentication authority and performs the actual password
 * and second-factor verification. What GoHyred owns is the abuse envelope
 * around it: this endpoint is consulted by the sign-in form BEFORE the
 * credential is submitted, so that
 *
 *   - brute force / credential stuffing / password spraying can be bounded per
 *     account and per source before the provider is ever called,
 *   - the escalating budget is durable (Redis) and shared across instances
 *     instead of living in `localStorage` on one browser,
 *   - every blocked attempt is recorded in the security trail, and
 *   - a risk-based CAPTCHA challenge is demanded for a source that has burned
 *     its budget.
 *
 * Response is deliberately uniform and non-identifying: it never reveals
 * whether the account exists.
 *
 * NOTE (documented residual risk): a determined attacker can call Clerk
 * directly and bypass this gate. The authoritative control for credential
 * verification therefore also has to be enabled in the Clerk dashboard
 * (Attack protection → rate limiting / bot protection). See
 * docs/audits/phase31_auth_identity_hardening_report.md (§7 residual risks).
 */

import { NextRequest, NextResponse } from "next/server";
import { assertTrustedOrigin } from "@/lib/security/origin";
import { canonicalEmailOrNull, hashIdentifier } from "@/lib/security/email";
import { getTrustedClientIp, safeUserAgent } from "@/lib/security/client-ip";
import { consumeRateLimit, rateLimitResponse, rule } from "@/lib/security/rate-limit";
import {
  captchaRequired,
  captchaSiteKey,
  describeCaptchaCapability,
  verifyCaptchaToken,
} from "@/lib/security/captcha";
import {
  recordSecurityEvent,
  SecurityEventType,
} from "@/lib/security/security-events";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const csrf = assertTrustedOrigin(req);
  if (csrf) return csrf;

  const ip = getTrustedClientIp(req);
  const userAgent = safeUserAgent(req);

  let body: { email?: unknown; captchaToken?: unknown; intent?: unknown };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json(
      { success: false, allowed: false, requiresCaptcha: false, code: "BAD_REQUEST" },
      { status: 400 },
    );
  }

  const intent = body.intent === "failure_report" ? "failure_report" : "attempt";
  const canonical = canonicalEmailOrNull(body.email);

  // Reported failure (used for alerting + risk escalation only; never trusted
  // as a security decision on its own).
  if (intent === "failure_report") {
    if (canonical) {
      await recordSecurityEvent({
        type: SecurityEventType.LOGIN_FAILURE,
        outcome: "failure",
        identifier: canonical,
        ip,
        userAgent,
        metadata: { source: "client_report" },
        dedupeKey: `login-failure:${canonical}`,
        dedupeWindowMs: 60_000,
      });
    }
    return NextResponse.json({ success: true, allowed: true, requiresCaptcha: false });
  }

  const ipBudget = await consumeRateLimit({
    bucket: "auth-ip",
    rule: rule("authIp"),
    identifier: `ip:${hashIdentifier(ip)}`,
    req,
  });

  const emailBudget = canonical
    ? await consumeRateLimit({
        bucket: "auth-email",
        rule: rule("authEmail"),
        identifier: `em:${hashIdentifier(canonical)}`,
        req,
      })
    : null;

  const blocked = !ipBudget.allowed || (emailBudget ? !emailBudget.allowed : false);
  const captchaConfigured = describeCaptchaCapability().configured;
  const mustChallenge = captchaRequired("login") || blocked;

  if (mustChallenge && captchaConfigured) {
    const verification = await verifyCaptchaToken({
      token: typeof body.captchaToken === "string" ? body.captchaToken : undefined,
      action: "login",
      req,
      identifier: canonical,
    });
    if (!verification.verified) {
      return NextResponse.json(
        {
          success: true,
          allowed: false,
          requiresCaptcha: verification.reason === "missing_token" || !captchaRequired("login"),
          retryAfter: Math.max(ipBudget.retryAfterSec, emailBudget?.retryAfterSec ?? 0),
        },
        { status: 200 },
      );
    }
  }

  if (blocked) {
    await recordSecurityEvent({
      type: SecurityEventType.SUSPICIOUS_ACTIVITY,
      outcome: "blocked",
      identifier: canonical ?? `ip:${ip}`,
      ip,
      userAgent,
      metadata: { reason: "auth_budget_exhausted", surface: "login" },
      dedupeKey: `auth-blocked:${canonical ?? ip}`,
      dedupeWindowMs: 60_000,
    });
    return rateLimitResponse(
      { ...ipBudget, allowed: false },
      "Too many sign-in attempts. Please wait a moment and try again.",
    );
  }

  return NextResponse.json({
    success: true,
    allowed: true,
    requiresCaptcha: false,
    captchaConfigured,
  });
}

/**
 * GET returns the current challenge configuration. The Turnstile SITE key is
 * public by design (it is embedded in the widget on every page that uses the
 * challenge); the secret is never exposed.
 */
export async function GET() {
  const capability = describeCaptchaCapability();
  return NextResponse.json({
    success: true,
    captchaConfigured: capability.configured,
    siteKey: captchaSiteKey(),
    requiresCaptcha: {
      signup: captchaRequired("signup"),
      login: captchaRequired("login"),
      passwordReset: captchaRequired("password_reset"),
    },
  });
}
