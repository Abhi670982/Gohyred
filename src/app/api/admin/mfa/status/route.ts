import { NextRequest, NextResponse } from "next/server";
import { verifyAdmin } from "@/lib/admin-auth";
import { getMfaConfigurationDiagnostics } from "@/lib/admin-mfa";

export const dynamic = "force-dynamic";

/**
 * GET /api/admin/mfa/status
 *
 * Read-only health report for the Two-Step Verification subsystem *in the
 * environment that is actually serving this request*.
 *
 * Why this exists
 * ---------------
 * The production failure this endpoint diagnoses is indistinguishable from the
 * outside: a missing/wrong ADMIN_MFA_ENCRYPTION_KEY and an un-migrated
 * database both surface to the browser as a bare "503".  An operator holding a
 * valid Authenticator code has no way to tell which environment variable or
 * migration to fix, and no way to confirm a fix landed.  This endpoint answers
 * both questions in one authenticated call.
 *
 * Authorization
 * -------------
 * Layer-2 (verifyAdmin) is required and is deliberately the ONLY gate: this is
 * a bootstrap-diagnostic, reachable by an admin who is currently locked out
 * by the very fault it reports, so requiring an MFA elevation session would
 * make it useless exactly when it is needed.  That is acceptable because the
 * payload contains no secret material:
 *   - booleans and the admin's own enrollment state,
 *   - `encryptionKeyFingerprint` = first 12 hex chars of SHA-256(key).  This
 *     is a non-invertible verification id for a 256-bit random value, not the
 *     key, and it is what lets an operator confirm the deployed runtime uses
 *     the same key that encrypted the existing enrollment.
 * It never returns the key, the TOTP secret, ciphertext, recovery codes, or
 * any submitted code.  It never writes to the database.
 */
export async function GET(req: NextRequest) {
  void req;
  try {
    const admin = await verifyAdmin();
    if (!admin) {
      return NextResponse.json(
        { success: false, error: "Unauthorized" },
        { status: 403 }
      );
    }

    const diagnostics = await getMfaConfigurationDiagnostics(admin.id);

    return NextResponse.json({
      success: true,
      data: diagnostics,
    });
  } catch {
    // Deliberately generic: this endpoint must not become a channel for
    // leaking configuration detail to an unauthenticated caller, and it must
    // not echo an internal error object.
    return NextResponse.json(
      { success: false, error: "Failed to read MFA configuration status" },
      { status: 500 }
    );
  }
}
