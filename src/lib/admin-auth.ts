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

import { auth, currentUser } from "@clerk/nextjs/server";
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

export const ALLOWED_ADMIN_EMAILS = [
  "akchauhan1172@gmail.com",
  "abhishekchauhan1172@gmail.com",
  "thomasramesh449@gmail.com",
  "sudhanshukr388@gmail.com",
  "piyushkumar.prog@gmail.com",
  "abhi@gmail.com",
];

// ── Layer 2: existing verifyAdmin ──────────────────────────────────────────

/**
 * Layer 2 check — confirms the Clerk session maps to an admin user with a
 * valid email in the allowlist. Does NOT check MFA elevation.
 *
 * Used by:
 *  - /admin-console/layout.tsx (combined with MFA check)
 *  - /api/admin/* routes
 *  - requireAdminWithMfa() below
 *
 * Returns the admin user object or null.
 */
export async function verifyAdmin() {
  const { userId } = await auth();
  if (!userId) {
    return null;
  }

  // Load dynamic emails list from database settings
  let dbEmails: string[] = [];
  try {
    const globalSettings = await prisma.settings.findUnique({
      where: { settingsId: "global" },
    });
    dbEmails = (globalSettings?.allowedAdminEmails as string[]) || [];
  } catch (err) {
    console.warn("[verifyAdmin] Failed to load global settings:", err);
  }

  const hardcodedEmails = ALLOWED_ADMIN_EMAILS.map((e) => e.trim().toLowerCase());
  const normalizedDbEmails = dbEmails.map((e) => e.trim().toLowerCase());
  const allAllowedEmails = new Set([...hardcodedEmails, ...normalizedDbEmails]);

  // 1. Find user in PostgreSQL by clerkId
  let user = await prisma.user.findUnique({
    where: { clerkId: userId },
  });

  // 2. If user is not found by clerkId, attempt fallback by checking authenticated Clerk user's email
  if (!user) {
    try {
      const clerkUser = await currentUser();
      if (clerkUser && clerkUser.emailAddresses?.length) {
        const userEmails = clerkUser.emailAddresses.map((e: { emailAddress: string }) => e.emailAddress.trim().toLowerCase());
        const matchingAdminEmail = userEmails.find((email: string) => allAllowedEmails.has(email));

        if (matchingAdminEmail) {
          // Check if user already exists in DB by email
          const existingUser = await prisma.user.findFirst({
            where: { email: { equals: matchingAdminEmail, mode: "insensitive" } },
          });

          if (existingUser) {
            user = await prisma.user.update({
              where: { id: existingUser.id },
              data: {
                clerkId: userId,
                role: "admin",
                status: existingUser.status === "suspended" ? "active" : existingUser.status,
                profileImage: existingUser.profileImage || clerkUser.imageUrl || "",
                fullName: existingUser.fullName || `${clerkUser.firstName || ""} ${clerkUser.lastName || ""}`.trim() || "Admin",
              },
            });
          } else {
            const crypto = await import("crypto");
            const generatedId = crypto.randomBytes(12).toString("hex");
            user = await prisma.user.create({
              data: {
                id: generatedId,
                clerkId: userId,
                email: matchingAdminEmail,
                fullName: `${clerkUser.firstName || ""} ${clerkUser.lastName || ""}`.trim() || "Admin",
                profileImage: clerkUser.imageUrl || "",
                role: "admin",
                status: "active",
              },
            });

            await prisma.profile.create({
              data: {
                user: { connect: { id: user.id } },
                resumeText: "",
                resumeSkillMode: "merge",
                resumeCategory: "",
                resumeSummary: "",
              },
            });
          }
        }
      }
    } catch (clerkErr) {
      console.warn("[verifyAdmin] Failed to lookup Clerk user during admin verification:", clerkErr);
    }
  }

  // 3. User must exist and have an email
  if (!user || !user.email) {
    return null;
  }

  const userEmailLower = user.email.trim().toLowerCase();
  const isAllowlisted = allAllowedEmails.has(userEmailLower);

  // User must either have email in allowlist OR have role === "admin" in DB
  if (!isAllowlisted && user.role?.toLowerCase() !== "admin") {
    return null;
  }

  // Auto-sync: if email is in allowlist but DB role was "jobseeker", elevate to "admin"
  if (isAllowlisted && user.role?.toLowerCase() !== "admin") {
    user = await prisma.user.update({
      where: { id: user.id },
      data: { role: "admin" },
    });
  }

  // Suspended admin accounts are blocked
  if (user.status === "suspended") {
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
      /** Null only when ADMIN_MFA_ENFORCEMENT=false skips elevation for an unenrolled admin. */
      mfaSession: { id: string; expiresAt: Date; lastActivityAt: Date; mfaMethod: string; createdAt: Date } | null;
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

  // Staged rollout switch (fail-closed): when explicitly "false", admins who
  // have not enrolled yet pass through, but ANY admin with a confirmed MFA
  // credential must present a valid elevation session.  Never fail open for
  // enrolled admins.
  if (process.env.ADMIN_MFA_ENFORCEMENT === "false") {
    const { getAdminMfaEnrollmentState } = await import("./admin-mfa");
    if ((await getAdminMfaEnrollmentState(admin.id)) === "none") {
      return { admin, mfaSession: null, errorResponse: null };
    }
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

// ── MFA enrollment state for gating the admin layout ──────────────────────

export type AdminMfaGateStatus =
  /** Fully verified: admin + confirmed MFA credential + valid elevation. */
  | { gate: "granted"; admin: NonNullable<Awaited<ReturnType<typeof verifyAdmin>>> }
  /** Valid admin who must enroll (no confirmed credential). */
  | { gate: "enroll"; admin: NonNullable<Awaited<ReturnType<typeof verifyAdmin>>> }
  /** Enrolled (or enrollment pending) but elevation missing/expired/stale. */
  | { gate: "verify"; admin: NonNullable<Awaited<ReturnType<typeof verifyAdmin>>>; reason: string }
  /** Not an admin at all. */
  | { gate: "denied" };

/**
 * Centralized server-side gate for admin pages (layout).
 * Single chokepoint: /admin-console/* pages and every /api/admin/* route share the
 * same elevation requirement, so an attacker cannot bypass the UI check by
 * calling APIs directly (APIs call requireAdminWithMfa — same table).
 */
export async function getAdminMfaGateStatus(): Promise<AdminMfaGateStatus> {
  const admin = await verifyAdmin();
  if (!admin) {
    return { gate: "denied" };
  }

  const { getAdminMfaEnrollmentState } = await import("./admin-mfa");
  const enrollment = await getAdminMfaEnrollmentState(admin.id);
  if (enrollment === "none") {
    // Staged rollout switch (fail-closed): only when explicitly "false" may
    // unenrolled admins skip MFA; enrolled/pending admins always gate.
    if (process.env.ADMIN_MFA_ENFORCEMENT === "false") {
      return { gate: "granted", admin };
    }
    return { gate: "enroll", admin };
  }

  const mfaResult = await verifyAdminMfaSessionFromCookies();
  if (!mfaResult.valid) {
    return { gate: "verify", admin, reason: mfaResult.reason };
  }
  if (mfaResult.session.userId !== admin.id) {
    return { gate: "verify", admin, reason: "session_mismatch" };
  }

  return { gate: "granted", admin };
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
 * /admin-mfa/verify?stepup=1 to re-verify before retrying.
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
