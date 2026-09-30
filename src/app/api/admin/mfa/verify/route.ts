import { NextRequest, NextResponse } from "next/server";
import { verifyAdmin } from "@/lib/admin-auth";
import {
  verifyAdminMfaCode,
  createAdminMfaSession,
  setMfaCookie,
  MfaConfigurationError,
} from "@/lib/admin-mfa";
import { consumeRateLimit, rateLimitResponse, rule } from "@/lib/security/rate-limit";
import { logAdminAction } from "@/lib/audit-logger";
import { safeErrorResponse } from "@/lib/security/require-auth";
import { getTrustedClientIp, safeUserAgent } from "@/lib/security/client-ip";
import { hashIdentifier } from "@/lib/security/email";
import {
  recordSecurityEvent,
  SecurityEventType,
} from "@/lib/security/security-events";

export const dynamic = "force-dynamic";

const MAX_ATTEMPTS = 5;
const ATTEMPT_WINDOW_MS = 10 * 60 * 1000;

/**
 * POST /api/admin/mfa/verify
 *
 * Verifies a TOTP code (or a single-use recovery code) for the current admin
 * and, on success, issues the elevated MFA session cookie bound to THIS admin.
 *
 * Security order — authorization happens BEFORE any MFA evaluation:
 *  - Layer-2 admin authorization required before any code is evaluated;
 *    non-admin/unauthenticated callers get 403 without any code processing.
 *  - Per-admin sliding-window rate limit (5 attempts / 10 min) — brute-force
 *    resistance; 429 responses do not reveal whether a code was close.
 *  - Environment misconfiguration (missing ADMIN_MFA_ENCRYPTION_KEY, MFA
 *    schema not migrated in this environment) is returned as a controlled
 *    503 with code "MFA_CONFIG_ERROR" — diagnosable, never an opaque 500,
 *    never a success, never revealing secret material.
 *  - Replay protection: lastUsedCounter advances on every successful TOTP
 *    verification (RFC 6238 §5.2) and recovery codes are marked used.
 *  - No secret material or code is ever logged; audit entries contain only
 *    action + email.
 */
export async function POST(req: NextRequest) {
  const trustedIp = getTrustedClientIp(req);
  const userAgent = safeUserAgent(req);
  try {
    const admin = await verifyAdmin();
    if (!admin) {
      return NextResponse.json(
        { success: false, error: "Unauthorized" },
        { status: 403 }
      );
    }

    // Distributed, per-admin budget (Redis-backed) — was a per-instance Map.
    const budget = await consumeRateLimit({
      bucket: "admin-mfa-verify",
      rule: { ...rule("adminMfaVerify"), limit: MAX_ATTEMPTS, windowMs: ATTEMPT_WINDOW_MS },
      identifier: `id:${hashIdentifier(admin.id)}`,
      req,
    });
    if (!budget.allowed) {
      await recordSecurityEvent({
        type: SecurityEventType.RATE_LIMIT_BLOCKED,
        outcome: "blocked",
        userId: admin.id,
        clerkUserId: admin.clerkId,
        identifier: `id:${hashIdentifier(admin.id)}`,
        ip: trustedIp,
        userAgent,
        metadata: { bucket: "admin-mfa-verify", surface: "admin_mfa" },
        dedupeKey: `mfa-limit:${admin.id}`,
      });
      return rateLimitResponse(budget);
    }

    const body = await req.json().catch(() => ({}));
    const totpCode =
      typeof body?.totpCode === "string" ? body.totpCode : undefined;
    const recoveryCode =
      typeof body?.recoveryCode === "string" ? body.recoveryCode : undefined;

    if (!totpCode && !recoveryCode) {
      return NextResponse.json(
        { success: false, error: "A verification code is required" },
        { status: 400 }
      );
    }

    const result = await verifyAdminMfaCode({
      userId: admin.id,
      clerkUserId: admin.clerkId ?? "", // DB column is NOT NULL; Clerk users always have an id
      totpCode,
      recoveryCode,
    });

    if (!result.ok) {
      // Failed MFA attempts are a security event (previously only counted in an
      // in-memory Map, so they were neither durable nor investigable).
      await recordSecurityEvent({
        type: SecurityEventType.ADMIN_MFA_FAILURE,
        outcome: "failure",
        userId: admin.id,
        clerkUserId: admin.clerkId,
        identifier: `id:${hashIdentifier(admin.id)}`,
        ip: trustedIp,
        userAgent,
        metadata: {
          ...(result.reason ? { reason: result.reason } : {}),
          method: recoveryCode ? "recovery_code" : "totp",
        },
        dedupeKey: `mfa-failure:${admin.id}`,
        dedupeWindowMs: 60_000,
      });
      if (result.reason === "not_enrolled") {
        return NextResponse.json(
          { success: false, error: "MFA is not enrolled for this account", code: "NOT_ENROLLED" },
          { status: 409 }
        );
      }
      return NextResponse.json(
        { success: false, error: "Invalid verification code", code: "INVALID_CODE" },
        { status: 403 }
      );
    }

    // Issue the elevation session for THIS admin (raw token goes into the
    // HttpOnly cookie only — the DB stores just its SHA-256 hash).
    const session = await createAdminMfaSession({
      userId: admin.id,
      clerkUserId: admin.clerkId ?? "", // DB column is NOT NULL; Clerk users always have an id
      ipAddress: trustedIp !== "unknown" ? trustedIp : undefined,
      userAgent: userAgent || undefined,
      mfaMethod: recoveryCode ? "recovery_code" : "totp",
    });

    const response = NextResponse.json({
      success: true,
      enrollmentConfirmed: result.enrollmentConfirmed === true,
      // Shown exactly once, only on enrollment confirmation — never logged,
      // never stored in plaintext.  Recovery codes ARE long-term secrets, so
      // they must not be re-fetchable afterwards.
      recoveryCodes: result.enrollmentConfirmed ? result.recoveryCodes : undefined,
    });
    setMfaCookie(response, session.rawToken, session.expiresAt);

    await recordSecurityEvent({
      type: SecurityEventType.ADMIN_ELEVATION_GRANTED,
      outcome: "success",
      userId: admin.id,
      clerkUserId: admin.clerkId,
      identifier: `id:${hashIdentifier(admin.id)}`,
      ip: trustedIp,
      userAgent,
      metadata: {
        method: recoveryCode ? "recovery_code" : "totp",
        enrollmentConfirmed: result.enrollmentConfirmed === true,
      },
    });

    await logAdminAction({
      req,
      admin: { _id: admin.id, fullName: admin.fullName, email: admin.email },
      action: result.enrollmentConfirmed ? "MFA Enrollment Confirmed" : "MFA Verification",
      resource: "AdminMfa",
      resourceId: admin.id,
      details: result.enrollmentConfirmed
        ? "Two-step verification enrollment confirmed (recovery codes generated)"
        : `MFA verification succeeded via ${recoveryCode ? "recovery code" : "authenticator code"}`,
    });

    return response;
  } catch (error: unknown) {
    // Controlled, diagnosable failure for environment problems (missing key,
    // missing MFA tables).  No secret material is ever included; `reason` is a
    // coarse, non-invertible discriminator that names WHICH environment fault
    // applies, and is only ever returned to a caller that already passed
    // Layer-2 admin authorization.
    if (error instanceof MfaConfigurationError) {
      console.error("[MFA Verify] Configuration error:", error.problem, error.message);
      return NextResponse.json(
        {
          success: false,
          error:
            "Two-step verification is not available in this environment. Contact an administrator.",
          code: "MFA_CONFIG_ERROR",
          reason: error.problem,
        },
        { status: 503 }
      );
    }
    return safeErrorResponse(error, "Failed to verify MFA code");
  }
}
