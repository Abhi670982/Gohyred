import { NextRequest, NextResponse } from "next/server";
import { verifyAdmin } from "@/lib/admin-auth";
import {
  beginAdminMfaEnrollment,
  getAdminMfaEnrollmentState,
  verifyAdminMfaSessionFromCookies,
  MfaConfigurationError,
} from "@/lib/admin-mfa";
import { consumeRateLimit, rateLimitResponse, rule } from "@/lib/security/rate-limit";
import { hashIdentifier } from "@/lib/security/email";
import { safeErrorResponse } from "@/lib/security/require-auth";

export const dynamic = "force-dynamic";

/**
 * POST /api/admin/mfa/setup
 *
 * Starts (or restarts, if still unconfirmed) TOTP enrollment for the current
 * admin.  Returns the base32 secret + otpauth URI exactly once — the raw
 * secret is never persisted in plaintext and never logged.
 *
 * SECURITY ORDER — authorization happens BEFORE any MFA routing/flow:
 *  1. Authentication      — Clerk session (verifyAdmin)
 *  2. Admin authorization — role + email allowlist (verifyAdmin)
 *  3. MFA enrollment      — only then may enrollment begin
 *
 * Security:
 *  - Requires Layer-2 admin authorization.  A non-admin (or unauthenticated)
 *    caller gets 403 — never a secret, never enrollment.
 *  - Enrollment is the FIRST step of two-step verification, so no elevation
 *    session is required here by definition; an ACTIVE enrollment may only be
 *    rotated WITH a valid elevation session (re-enrollment guard below).
 *  - Rate-limited per admin to slow secret-churn abuse.
 */
export async function POST(req: NextRequest) {
  try {
    const admin = await verifyAdmin();
    if (!admin) {
      return NextResponse.json(
        { success: false, error: "Unauthorized" },
        { status: 403 }
      );
    }

    const limited = await consumeRateLimit({
      bucket: "admin-mfa-setup",
      rule: rule("adminMfaSetup"),
      identifier: `id:${hashIdentifier(admin.id)}`,
      req,
    });
    if (!limited.allowed) return rateLimitResponse(limited);

    // Re-enrollment guard: an already-ACTIVE admin may rotate their secret
    // ONLY with a valid elevation session.  Otherwise an attacker holding a
    // stolen Clerk session could enroll their own authenticator and defeat
    // MFA entirely.  First-time / pending enrollment is bootstrap and stays
    // Layer-2 only (confirmation still requires proving possession).
    const state = await getAdminMfaEnrollmentState(admin.id);
    if (state === "active") {
      const elevation = await verifyAdminMfaSessionFromCookies();
      if (!elevation.valid || elevation.session.userId !== admin.id) {
        return NextResponse.json(
          {
            success: false,
            error: "Verify with your current authenticator (or a recovery code) before re-enrolling",
            code: "ELEVATION_REQUIRED",
          },
          { status: 403 }
        );
      }
    }

    const { secret, otpauthUri } = await beginAdminMfaEnrollment({
      userId: admin.id,
      accountLabel: admin.email,
      issuer: "Gohyred Admin",
    });

    return NextResponse.json({
      success: true,
      data: { secret, otpauthUri },
    });
  } catch (error: unknown) {
    // Controlled, diagnosable failure for environment problems (missing key,
    // missing MFA tables) — same policy as the verify route.  Never 500.
    if (error instanceof MfaConfigurationError) {
      console.error("[MFA Setup] Configuration error:", error.problem, error.message);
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
    return safeErrorResponse(error, "Failed to start MFA enrollment");
  }
}
