/**
 * POST /api/security/signup-gate
 *
 * Server-side pre-authentication control for account creation. The browser
 * calls this BEFORE handing credentials to Clerk, so the following are
 * enforced server-side rather than in client JavaScript:
 *
 *   1. Email syntax + canonical normalization (src/lib/security/email.ts)
 *   2. Disposable / temporary domain screening
 *   3. Signup velocity: per source IP, per normalized email, per email domain
 *   4. Risk-based CAPTCHA challenge (Cloudflare Turnstile, server-verified)
 *   5. Enumeration-safe response — the SAME verdict shape and status code is
 *      returned whether or not the address is already registered. The caller
 *      cannot use this endpoint as an account-existence oracle.
 *
 * The gate is advisory for Clerk's own duplicate handling (Clerk remains the
 * identity authority), but it is the control that bounds automated account
 * creation, and it is the only place that knows about disposable domains.
 */

import { NextRequest, NextResponse } from "next/server";
import { assertTrustedOrigin } from "@/lib/security/origin";
import { canonicalEmailOrNull, emailDomainOf, hashIdentifier } from "@/lib/security/email";
import { screenEmailForDisposable } from "@/lib/security/disposable-domains";
import { getTrustedClientIp, safeUserAgent } from "@/lib/security/client-ip";
import { consumeRateLimit, rateLimitResponse, rule } from "@/lib/security/rate-limit";
import {
  captchaRequired,
  describeCaptchaCapability,
  verifyCaptchaToken,
} from "@/lib/security/captcha";
import {
  recordSecurityEvent,
  SecurityEventType,
} from "@/lib/security/security-events";

export const dynamic = "force-dynamic";

/** Uniform rejection used for every "not allowed" path (no oracle). */
function deny(code: string, retryAfterSec?: number): NextResponse {
  return NextResponse.json(
    {
      success: false,
      allowed: false,
      requiresCaptcha: false,
      error: "Unable to create an account right now. Please try again later.",
      code,
      ...(retryAfterSec ? { retryAfter: retryAfterSec } : {}),
    },
    {
      status: 400,
      headers: retryAfterSec ? { "Retry-After": String(retryAfterSec) } : undefined,
    },
  );
}

export async function POST(req: NextRequest) {
  const csrf = assertTrustedOrigin(req);
  if (csrf) return csrf;

  const ip = getTrustedClientIp(req);
  const userAgent = safeUserAgent(req);
  const captchaConfigured = describeCaptchaCapability().configured;

  let body: { email?: unknown; captchaToken?: unknown };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return deny("BAD_REQUEST");
  }

  const captchaToken =
    typeof body.captchaToken === "string" ? body.captchaToken : undefined;

  // Attempt budget. Burned for every call, allowed or not, so the endpoint
  // itself cannot be used to probe identities for free.
  const attempt = await consumeRateLimit({
    bucket: "signup-gate",
    rule: { ...rule("signupIp"), limit: rule("signupIp").limit * 4 },
    identifier: `ip:${hashIdentifier(ip)}`,
    req,
  });
  if (!attempt.allowed) {
    await recordSecurityEvent({
      type: SecurityEventType.SIGNUP_BLOCKED,
      outcome: "blocked",
      identifier: `ip:${ip}`,
      ip,
      userAgent,
      metadata: { reason: "signup_ip_budget" },
      dedupeKey: `signup-ip:${ip}`,
    });
    return rateLimitResponse(attempt, "Unable to create an account right now. Please try again later.");
  }

  // 1. Email validation + normalization
  const canonical = canonicalEmailOrNull(body.email);
  if (!canonical) {
    await recordSecurityEvent({
      type: SecurityEventType.SIGNUP_ATTEMPT,
      outcome: "failure",
      identifier: typeof body.email === "string" ? body.email.slice(0, 254) : null,
      ip,
      userAgent,
      metadata: { reason: "invalid_email_format" },
    });
    return deny("INVALID_EMAIL");
  }
  const domain = emailDomainOf(canonical) as string;

  // 2. Disposable / temporary domain screening
  const disposable = await screenEmailForDisposable(canonical);
  if (disposable.disposable) {
    await recordSecurityEvent({
      type: SecurityEventType.DISPOSABLE_EMAIL_BLOCKED,
      outcome: "blocked",
      identifier: canonical,
      ip,
      userAgent,
      metadata: { stage: "signup_gate", source: disposable.source },
      dedupeKey: canonical,
    });
    return deny("EMAIL_NOT_ACCEPTED");
  }

  // 3. Velocity: per email and per domain
  const emailBudget = await consumeRateLimit({
    bucket: "signup-email",
    rule: rule("signupEmail"),
    identifier: `em:${hashIdentifier(canonical)}`,
    req,
  });
  if (!emailBudget.allowed) {
    await recordSecurityEvent({
      type: SecurityEventType.SIGNUP_BLOCKED,
      outcome: "blocked",
      identifier: canonical,
      ip,
      userAgent,
      metadata: { reason: "signup_email_budget" },
      dedupeKey: canonical,
    });
    return rateLimitResponse(emailBudget, "Unable to create an account right now. Please try again later.");
  }

  const domainBudget = await consumeRateLimit({
    bucket: "signup-domain",
    rule: rule("signupDomain"),
    identifier: `dm:${hashIdentifier(domain)}`,
    req,
  });
  if (!domainBudget.allowed) {
    await recordSecurityEvent({
      type: SecurityEventType.SUSPICIOUS_ACTIVITY,
      outcome: "blocked",
      identifier: domain,
      ip,
      userAgent,
      metadata: { reason: "signup_domain_velocity", domain },
      dedupeKey: domain,
      dedupeWindowMs: 5 * 60 * 1000,
    });
    return rateLimitResponse(domainBudget, "Unable to create an account right now. Please try again later.");
  }

  // 4. Risk-based challenge. A challenge is required when configured for this
  //    surface, or when the source has already shown automation-shaped volume.
  const mustChallenge = captchaRequired("signup") || !emailBudget.allowed || !attempt.allowed;
  if (captchaConfigured && mustChallenge) {
    const verification = await verifyCaptchaToken({
      token: captchaToken,
      action: "signup",
      req,
      identifier: canonical,
    });
    if (!verification.verified) {
      if (verification.reason === "not_configured" || verification.reason === "missing_token") {
        return NextResponse.json(
          {
            success: false,
            allowed: false,
            requiresCaptcha: true,
            error: "Security verification is required. Please complete the challenge.",
            code: "CAPTCHA_REQUIRED",
          },
          { status: 400 },
        );
      }
      return deny("CAPTCHA_FAILED");
    }
  }

  await recordSecurityEvent({
    type: SecurityEventType.SIGNUP_ATTEMPT,
    outcome: "success",
    identifier: canonical,
    ip,
    userAgent,
    metadata: { domain, captcha: captchaConfigured ? (mustChallenge ? "verified" : "not_required") : "unconfigured" },
    dedupeKey: canonical,
  });

  return NextResponse.json({
    success: true,
    allowed: true,
    requiresCaptcha: false,
    captchaConfigured,
  });
}
