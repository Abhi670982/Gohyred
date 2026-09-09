/**
 * admin-auth.ts
 *
 * Centralized admin authorization helpers.
 *
 * Security layers:
 *  Layer 1 — Clerk authentication  (handled by Clerk session cookies)
 *  Layer 2 — Admin role + email allowlist  (verifyAdmin — unchanged)
 *  Layer 3 — MFA elevation session  (requireAdminWithMfa — NEW)
 *  Layer 4 — Step-up for sensitive actions  (requireAdminWithStepUp — NEW)
 *
 * Fail-closed:  every helper returns null / error response on ANY failure.
 * Never fail open.
 */

import { auth } from "@clerk/nextjs/server";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "./prisma";
import {
  verifyAdminMfaSession,
  verifyAdminMfaSessionFromCookies,
  isWithinStepUpWindow,
} from "./admin-mfa";

// ── Admin email allowlist ──────────────────────────────────────────────────
// Hardcoded list is the immutable backstop.
// Dynamic list is loaded from DB settings and can be managed via admin UI.

const ALLOWED_ADMIN_EMAILS = [
  "akchauhan1172@gmail.com",
  "abhishekchauhan1172@gmail.com",
  "thomasramesh449@gmail.com",
  "sudhanshukr388@gmail.com",
  "piyushkumar.prog@gmail.com",
  "abhi@gmail.com",
];

// ── Layer 2: existing verifyAdmin (UNCHANGED) ──────────────────────────────

/**
 * Layer 2 check — confirms the Clerk session maps to an admin user with a
 * valid email in the allowlist.  Does NOT check MFA elevation.
 *
 * Used by:
 *  - /admin/layout.tsx (combined with MFA check)
 *  - /api/admin/mfa/* routes (MFA routes need identity before elevation)
 *  - requireAdminWithMfa() below
 *
 * Returns the admin user object or null.
 */
export async function verifyAdmin() {
  const { userId } = await auth();
  if (!userId) {
    return null;
  }

  const user = await prisma.user.findUnique({
    where: { clerkId: userId },
  });

  if (!user || user.role !== "admin" || !user.email) {
    return null;
  }

  // Load dynamic emails list from database settings
  const globalSettings = await prisma.settings.findUnique({
    where: { settingsId: "global" },
  });
  const dbEmails = (globalSettings?.allowedAdminEmails as string[]) || [];

  const emailLower = user.email.toLowerCase();
  const isHardcoded = ALLOWED_ADMIN_EMAILS.includes(emailLower);
  const isDynamic = dbEmails
    .map((e: string) => e.toLowerCase())
    .includes(emailLower);

  if (!isHardcoded && !isDynamic) {
    return null;
  }

  return {
    id: user.id,
    clerkId: user.clerkId,
    email: user.email,
    fullName: user.fullName,
    profileImage: user.profileImage,
    role: user.role,
    status: user.status,
  };
}

// ── Layer 3: MFA elevation check (Route Handlers) ─────────────────────────

export type AdminWithMfaResult =
  | {
      admin: NonNullable<Awaited<ReturnType<typeof verifyAdmin>>>;
      mfaSession: { id: string; expiresAt: Date; lastActivityAt: Date; mfaMethod: string; createdAt: Date };
      errorResponse: null;
    }
  | { admin: null; mfaSession: null; errorResponse: NextResponse };

/**
 * Layer 2 + 3 combined check for Route Handlers.
 *
 * Verifies:
 *  1. Valid Clerk session → admin role → email allowlist
 *  2. Valid MFA elevation session cookie
 *
 * On any failure returns a NextResponse with the appropriate status code:
 *  401 — not authenticated
 *  403 — authenticated but not admin, or MFA not completed
 *
 * Usage in a route handler:
 *  const { admin, errorResponse } = await requireAdminWithMfa(req);
 *  if (errorResponse) return errorResponse;
 */
export async function requireAdminWithMfa(
  req: NextRequest
): Promise<AdminWithMfaResult> {
  // Layer 2
  const admin = await verifyAdmin();
  if (!admin) {
    return {
      admin: null,
      mfaSession: null,
      errorResponse: NextResponse.json(
        { success: false, error: "Unauthorized" },
        { status: 403 }
      ),
    };
  }

  // Layer 3
  const mfaResult = await verifyAdminMfaSession(req);
  if (!mfaResult.valid) {
    return {
      admin: null,
      mfaSession: null,
      errorResponse: NextResponse.json(
        {
          success: false,
          error: "MFA verification required",
          code: "MFA_REQUIRED",
          reason: mfaResult.reason,
        },
        { status: 403 }
      ),
    };
  }

  // Confirm the MFA session belongs to the same user (prevents session fixation)
  if (mfaResult.session.userId !== admin.id) {
    return {
      admin: null,
      mfaSession: null,
      errorResponse: NextResponse.json(
        { success: false, error: "Session mismatch" },
        { status: 403 }
      ),
    };
  }

  return {
    admin,
    mfaSession: mfaResult.session,
    errorResponse: null,
  };
}

// ── Layer 3: MFA elevation check (Server Components / layout) ─────────────

export type AdminMfaPageResult =
  | {
      admin: NonNullable<Awaited<ReturnType<typeof verifyAdmin>>>;
      mfaVerified: true;
    }
  | { admin: null; mfaVerified: false; reason: string };

/**
 * Layer 2 + 3 combined check for Server Components and layout.tsx.
 * Uses the Next.js cookies() store instead of a request object.
 *
 * Returns { admin, mfaVerified: true } or { mfaVerified: false, reason }.
 * The caller (layout.tsx) handles the redirect.
 */
export async function verifyAdminPageAccess(): Promise<AdminMfaPageResult> {
  const admin = await verifyAdmin();
  if (!admin) {
    return { admin: null, mfaVerified: false, reason: "not_admin" };
  }

  const mfaResult = await verifyAdminMfaSessionFromCookies();
  if (!mfaResult.valid) {
    return { admin: null, mfaVerified: false, reason: mfaResult.reason };
  }

  if (mfaResult.session.userId !== admin.id) {
    return { admin: null, mfaVerified: false, reason: "session_mismatch" };
  }

  return { admin, mfaVerified: true };
}

// ── Layer 4: Step-up for sensitive actions (Route Handlers) ───────────────

export type StepUpResult =
  | { allowed: true; admin: NonNullable<Awaited<ReturnType<typeof verifyAdmin>>>; errorResponse: null }
  | { allowed: false; admin: null; errorResponse: NextResponse };

/**
 * Layer 2 + 3 + 4 combined check for high-risk admin actions.
 *
 * Requires:
 *  1. Valid admin identity (Layer 2)
 *  2. Valid MFA session (Layer 3)
 *  3. MFA session created within the last 15 minutes (Layer 4 step-up)
 *
 * High-risk actions that require step-up:
 *  - POST /api/admin/admins       (promote user to admin)
 *  - DELETE /api/admin/admins/:id (demote admin)
 *  - POST /api/admin/settings     (change platform settings)
 *
 * If the step-up window has expired the client should redirect to
 * /admin/verify-mfa?stepup=1 to re-verify before retrying.
 */
export async function requireAdminWithStepUp(
  req: NextRequest
): Promise<StepUpResult> {
  const base = await requireAdminWithMfa(req);
  if (base.errorResponse) {
    return { allowed: false, admin: null, errorResponse: base.errorResponse };
  }

  const withinWindow = await isWithinStepUpWindow(req);
  if (!withinWindow) {
    return {
      allowed: false,
      admin: null,
      errorResponse: NextResponse.json(
        {
          success: false,
          error: "Step-up authentication required for this action",
          code: "STEP_UP_REQUIRED",
        },
        { status: 403 }
      ),
    };
  }

  return { allowed: true, admin: base.admin, errorResponse: null };
}
