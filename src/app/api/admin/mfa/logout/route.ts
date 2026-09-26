import { NextRequest, NextResponse } from "next/server";
import { revokeAdminMfaSession, clearMfaCookie } from "@/lib/admin-mfa";

export const dynamic = "force-dynamic";

/**
 * POST /api/admin/mfa/logout
 *
 * Revokes the current admin's MFA elevation session (server-side) and clears
 * the elevation cookie.  Called by the admin dashboard sign-out flow so a
 * stolen elevation cookie dies with the session.
 */
export async function POST(req: NextRequest) {
  await revokeAdminMfaSession(req); // fail-open on DB errors: cookie is cleared regardless

  const response = NextResponse.json({ success: true });
  clearMfaCookie(response);
  return response;
}
