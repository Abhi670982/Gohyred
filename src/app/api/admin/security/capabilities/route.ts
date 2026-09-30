/**
 * GET  /api/admin/security/capabilities
 * POST /api/admin/security/prune   (separate route)
 *
 * Operations surface for the authentication security controls.
 *
 * GET reports, without any secret material, which controls are ACTIVE IN THIS
 * DEPLOYMENT and which ones are delegated to external configuration (the Clerk
 * dashboard). This exists because the audit's core failure mode was the
 * application *assuming* a control existed. An operator can now verify the real
 * posture, and the test-suite asserts that no control is reported as enforced
 * when its configuration is missing.
 *
 * POST prunes the security trail and stale admin MFA artifacts according to the
 * retention policy. Step-up (MFA) protected.
 */

import { NextRequest, NextResponse } from "next/server";
import { requireAdminWithMfa } from "@/lib/admin-auth";
import { describeCaptchaCapability } from "@/lib/security/captcha";
import { disposableDomainCount } from "@/lib/security/disposable-domains";
import { getRedisClient } from "@/lib/redis";
import { trustedOrigins } from "@/lib/security/origin";
import { RATE_LIMIT_RULES } from "@/lib/security/policy";
import { getAbuseSignals, securityEventRetentionDays } from "@/lib/security/security-events";
import {
  MIN_PASSWORD_LENGTH,
  MAX_PASSWORD_LENGTH,
} from "@/lib/security/password-policy";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const { admin, errorResponse } = await requireAdminWithMfa(req);
  if (errorResponse) return errorResponse;

  const redis = getRedisClient();
  const captcha = describeCaptchaCapability();
  const windowMinutes = 60;

  return NextResponse.json({
    success: true,
    admin: { id: admin.id, email: admin.email },
    applicationEnforced: {
      emailNormalization: true,
      disposableDomainScreening: {
        enforced: true,
        listSize: disposableDomainCount(),
        providerEnabled: process.env.DISPOSABLE_EMAIL_PROVIDER_ENABLED === "true",
      },
      passwordPolicy: {
        enforced: true,
        minLength: MIN_PASSWORD_LENGTH,
        maxLength: MAX_PASSWORD_LENGTH,
        compositionRulesRequired: false,
      },
      distributedRateLimiting: {
        backend: redis ? "redis" : "memory",
        degraded: !redis,
        ruleCount: Object.keys(RATE_LIMIT_RULES).length,
      },
      humanVerification: captcha,
      csrfOriginEnforcement: {
        enforced: trustedOrigins().length > 0,
        trustedOriginCount: trustedOrigins().length,
      },
      stepUpOnSensitiveActions: true,
      serverManagedEmailMirror: true,
      securityEventTrail: {
        enabled: process.env.SECURITY_EVENTS_ENABLED !== "false",
        retentionDays: securityEventRetentionDays(),
      },
    },
    // Controls that MUST be enabled outside this repository. Reported so an
    // operator can confirm; the application never assumes them silently.
    externalConfigurationRequired: {
      clerkAttackProtection: {
        required: true,
        note:
          "Enable Clerk dashboard Attack protection: password rate limiting, bot protection (Smart CAPTCHA) and breached-password detection. The app's pre-auth gate reduces volume but cannot intercept direct Clerk API calls.",
      },
      clerkEmailVerificationRequired: {
        required: true,
        note:
          "Clerk instance must require email verification on sign-up; the app refuses to create an application user for an unverified identity.",
      },
      clerkSessionSettings: {
        required: true,
        note:
          "Session lifetime, idle timeout and refresh rotation are Clerk-managed. Verify cookie attributes (Secure/HttpOnly/SameSite) in the Clerk dashboard.",
      },
      trustedProxyConfiguration: {
        required: !process.env.TRUSTED_IP_HEADER && !process.env.TRUSTED_PROXY_HOPS,
        note:
          "Set TRUSTED_IP_HEADER (or TRUSTED_PROXY_HOPS) so the client IP used for rate limiting comes from an edge-controlled header.",
      },
      captchaKeys: {
        required: false,
        configured: captcha.configured,
        note: captcha.note,
      },
    },
    signals: await getAbuseSignals(windowMinutes),
  });
}
