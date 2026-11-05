/**
 * admin-auth.ts
 *
 * Centralized admin authorization helpers.
 *
 * Security layers:
 *  Layer 1 — Clerk authentication  (handled by Clerk session cookies)
 *  Layer 2 — Admin authorization  (verifyAdmin: DB role + email allowlist,
 *            where allowlist matching REQUIRES a verified Clerk identity and a
 *            verified mirror email)
 *  Layer 3 — MFA elevation session  (requireAdminWithMfa)
 *  Layer 4 — Step-up for sensitive actions  (requireAdminWithStepUp)
 *
 * Fail-closed:  every helper returns null / error response on ANY failure.
 * Never fail open.
 *
 * ── Hardened invariants (previously violated) ────────────────────────────────
 *  I1. Authorization NEVER depends on a client-writable field. `User.email` is
 *      a server-managed mirror written only by src/lib/security/identity.ts.
 *  I2. An allowlist match only counts when the address is a VERIFIED Clerk
 *      email for the CURRENT identity. An unverified address attached to an
 *      account can never confer admin.
 *  I3. Authentication NEVER mutates authorization state for its own sake:
 *      `status` is never flipped from `suspended`, and role elevation only
 *      happens for an identity that already satisfies I2 (audited).
 *  I4. Every provisioning / elevation / suspension is a security event.
 */

import { auth, currentUser, clerkClient } from "@clerk/nextjs/server";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "./prisma";
import { canonicalEmailOrNull } from "./security/email";
import {
  recordSecurityEvent,
  SecurityEventType,
} from "./security/security-events";
import { ensureProfileForUser } from "./security/identity";
import {
  verifyAdminMfaSession,
  verifyAdminMfaSessionFromCookies,
  isWithinStepUpWindow,
} from "./admin-mfa";
import { invalidateAuthzCache, resolveAuthUser } from "./auth-sync";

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

/** Canonical, lowercased hardcoded backstop. */
const HARDCODED_ADMIN_EMAILS_Canonical: ReadonlySet<string> = new Set(
  ALLOWED_ADMIN_EMAILS.map((e) => canonicalEmailOrNull(e)).filter((e): e is string => !!e),
);

// ── Layer 2: existing verifyAdmin ──────────────────────────────────────────

/**
 * Layer 2 check — confirms the Clerk session maps to an admin user.
 *
 * Authorization sources, in order:
 *   1. `users.role === "admin"` in Postgres (server-controlled; assigned only
 *      by an explicit admin action, or by the verified-allowlist reconciliation
 *      below which requires a VERIFIED Clerk email).
 *   2. The verified-allowlist reconciliation: a brand-new identity whose
 *      VERIFIED primary email is allowlisted is provisioned once (audited).
 *      An EXISTING non-admin row is never silently elevated on email match
 *      alone; it is elevated only because the match is proven by a verified
 *      identity claim, and the elevation is audited. A row whose `status` is
 *      `suspended` is never reactivated here.
 *
 * Does NOT check MFA elevation (Layer 3).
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
      select: { allowedAdminEmails: true },
    });
    dbEmails = (globalSettings?.allowedAdminEmails as string[]) || [];
  } catch (err) {
    console.warn("[verifyAdmin] Failed to load global settings:", err);
  }

  const normalizedDbEmails = dbEmails
    .map((e) => canonicalEmailOrNull(e))
    .filter((e): e is string => !!e);
  const allAllowedEmails: ReadonlySet<string> = new Set([
    ...HARDCODED_ADMIN_EMAILS_Canonical,
    ...normalizedDbEmails,
  ]);

  // 1. Resolve user through centralized auth-sync pipeline (respects safe dev reconciliation)
  let user: {
    id: string;
    clerkId: string | null;
    email: string;
    emailNormalized: string | null;
    fullName: string;
    profileImage: string | null;
    role: string;
    status: string;
  } | null = null;

  try {
    const authResult = await resolveAuthUser();
    if (authResult.success) {
      user = authResult.user;
    }
  } catch (err) {
    console.warn("[verifyAdmin] resolveAuthUser failed:", err);
  }

  // Fallback to direct lookup by clerkId or provisioning for brand-new allowlisted identities
  if (!user) {
    user = await prisma.user.findUnique({
      where: { clerkId: userId },
      select: {
        id: true,
        clerkId: true,
        email: true,
        emailNormalized: true,
        fullName: true,
        profileImage: true,
        role: true,
        status: true,
      },
    });
  }

  // 2. Provisioning fallback. Only a VERIFIED Clerk email may participate.
  if (!user) {
    user = await provisionAdminFromVerifiedIdentity(
      userId,
      allAllowedEmails,
    );
  }
  if (!user) {
    return null;
  }

  const isRoleAdmin = (user.role || "").toLowerCase() === "admin";
  const userEmail = canonicalEmailOrNull(user.emailNormalized || user.email);

  if (!isRoleAdmin) {
    // Elevation is permitted ONLY when the allowlist match is proven by the
    // identity provider for THIS session. A mirror row that merely contains an
    // allowlisted string (e.g. written by an older, weaker code path) is not
    // sufficient.
    const verified = userEmail ? await hasVerifiedClerkEmail(userId, userEmail) : false;
    if (!userEmail || !allAllowedEmails.has(userEmail) || !verified) {
      return null;
    }
    await recordSecurityEvent({
      type: SecurityEventType.ADMIN_ROLE_GRANTED,
      outcome: "success",
      userId: user.id,
      clerkUserId: userId,
      identifier: userEmail,
      metadata: { reason: "verified_allowlist_reconciliation" },
    });
    user = await prisma.user.update({
      where: { id: user.id },
      data: { role: "admin" },
      select: {
        id: true,
        clerkId: true,
        email: true,
        emailNormalized: true,
        fullName: true,
        profileImage: true,
        role: true,
        status: true,
      },
    });
  }

  // Suspended accounts are blocked and NEVER reactivated by this function.
  if (user.status !== "active") {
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

/**
 * True when `email` is a VERIFIED address on the given Clerk user.
 * This is the trust anchor that makes allowlist matching safe.
 */
async function hasVerifiedClerkEmail(clerkUserId: string, email: string): Promise<boolean> {
  try {
    const clerkUser = await currentUser();
    if (!clerkUser || clerkUser.id !== clerkUserId) return false;
    return (clerkUser.emailAddresses || []).some(
      (e) =>
        e.verification?.status === "verified" && canonicalEmailOrNull(e.emailAddress) === email,
    );
  } catch {
    // Fail closed: an unreadable identity claim cannot authorize anything.
    return false;
  }
}

/**
 * Whether a verified allowlisted identity may take over an existing admin row
 * whose stored Clerk id belongs to a DIFFERENT identity.
 *
 * Only live Clerk instances may relink an existing admin row, and only when the
 * previously stored identity no longer exists in that instance. This heals the
 * deadlock where an admin row was provisioned in a test Clerk instance but
 * production runs with live keys, without letting a test/dev identity claim a
 * live admin account.
 */
export function canRelinkVerifiedAdminIdentity(params: {
  isLiveInstance: boolean;
  existingRole: string | null | undefined;
  existingStatus: string | null | undefined;
  storedIdentityExists: boolean | null;
}): boolean {
  return (
    params.isLiveInstance &&
    (params.existingRole || "").toLowerCase() === "admin" &&
    params.existingStatus === "active" &&
    params.storedIdentityExists === false
  );
}

function isLiveClerkInstance(): boolean {
  const publishable = process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY || "";
  const secret = process.env.CLERK_SECRET_KEY || "";
  return publishable.startsWith("pk_live_") || secret.startsWith("sk_live_");
}

/**
 * Check whether a Clerk user id still exists in the CURRENT Clerk instance.
 * Returns null when the lookup itself fails so callers can fail closed.
 */
async function storedClerkIdentityExists(clerkUserId: string): Promise<boolean | null> {
  try {
    const client = await clerkClient();
    await client.users.getUser(clerkUserId);
    return true;
  } catch (err) {
    const status = (err as { status?: number })?.status;
    if (status === 404) return false;
    console.warn(
      "[verifyAdmin] Could not verify stored Clerk identity:",
      status || (err as Error)?.message || err,
    );
    return null;
  }
}

/**
 * One-time provisioning of an admin account for a brand-new identity whose
 * VERIFIED primary email is allowlisted. Audited. Never touches an existing
 * non-admin row, and never reactivates a suspended row.
 */
async function provisionAdminFromVerifiedIdentity(
  clerkUserId: string,
  allAllowedEmails: ReadonlySet<string>,
) {
  try {
    const clerkUser = await currentUser();
    if (!clerkUser || clerkUser.id !== clerkUserId) return null;

    const verifiedEmails = (clerkUser.emailAddresses || [])
      .filter((e) => e.verification?.status === "verified")
      .map((e) => canonicalEmailOrNull(e.emailAddress))
      .filter((e): e is string => !!e);

    const matchingAdminEmail = verifiedEmails.find((e) => allAllowedEmails.has(e));
    if (!matchingAdminEmail) return null;

    const existing = await prisma.user.findFirst({
      where: { emailNormalized: matchingAdminEmail },
      select: { id: true, role: true, status: true, fullName: true, profileImage: true, clerkId: true },
    });

    if (existing) {
      if (existing.clerkId && existing.clerkId !== clerkUserId) {
        const liveInstance = isLiveClerkInstance();
        const isActiveAdmin =
          (existing.role || "").toLowerCase() === "admin" && existing.status === "active";
        const previousIdentityExists =
          liveInstance && isActiveAdmin
            ? await storedClerkIdentityExists(existing.clerkId)
            : null;

        if (
          canRelinkVerifiedAdminIdentity({
            isLiveInstance: liveInstance,
            existingRole: existing.role,
            existingStatus: existing.status,
            storedIdentityExists: previousIdentityExists,
          })
        ) {
          // The stored identity is gone from THIS live Clerk instance, and the
          // current identity proves the allowlisted address. Heal the row.
          const relinked = await prisma.user.update({
            where: { id: existing.id },
            data: {
              clerkId: clerkUserId,
              email: matchingAdminEmail,
              emailNormalized: matchingAdminEmail,
              emailVerifiedAt: new Date(),
            },
            select: {
              id: true,
              clerkId: true,
              email: true,
              emailNormalized: true,
              fullName: true,
              profileImage: true,
              role: true,
              status: true,
            },
          });
          await invalidateAuthzCache(existing.clerkId);
          await invalidateAuthzCache(clerkUserId);
          await recordSecurityEvent({
            type: SecurityEventType.ADMIN_PROVISIONED,
            outcome: "success",
            userId: existing.id,
            clerkUserId,
            identifier: matchingAdminEmail,
            metadata: {
              reason: "verified_allowlist_identity_relink",
              previousClerkUserId: existing.clerkId,
            },
          });
          return relinked;
        }

        // The address already belongs to a different identity — refuse rather
        // than re-point a privileged row.
        await recordSecurityEvent({
          type: SecurityEventType.SUSPICIOUS_ACTIVITY,
          outcome: "denied",
          clerkUserId,
          identifier: matchingAdminEmail,
          metadata: { reason: "admin_email_owned_by_other_identity" },
        });
        return null;
      }
      if (existing.status !== "active") return null; // never revive a suspended row
      return existing.clerkId
        ? null
        : await prisma.user.update({
            where: { id: existing.id },
            data: { clerkId: clerkUserId, email: matchingAdminEmail, emailNormalized: matchingAdminEmail },
            select: {
              id: true,
              clerkId: true,
              email: true,
              emailNormalized: true,
              fullName: true,
              profileImage: true,
              role: true,
              status: true,
            },
          });
    }

    const crypto = await import("crypto");
    const generatedId = crypto.randomBytes(12).toString("hex");
    const created = await prisma.user.create({
      data: {
        id: generatedId,
        clerkId: clerkUserId,
        email: matchingAdminEmail,
        emailNormalized: matchingAdminEmail,
        emailVerifiedAt: new Date(),
        fullName: `${clerkUser.firstName || ""} ${clerkUser.lastName || ""}`.trim() || "Admin",
        profileImage: clerkUser.imageUrl || "",
        role: "admin",
        status: "active",
      },
      select: {
        id: true,
        clerkId: true,
        email: true,
        emailNormalized: true,
        fullName: true,
        profileImage: true,
        role: true,
        status: true,
      },
    });
    await ensureProfileForUser(created.id);
    await recordSecurityEvent({
      type: SecurityEventType.ADMIN_PROVISIONED,
      outcome: "success",
      userId: created.id,
      clerkUserId,
      identifier: matchingAdminEmail,
      metadata: { reason: "verified_allowlist_provisioning" },
    });
    return created;
  } catch (clerkErr) {
    console.warn(
      "[verifyAdmin] Failed to lookup Clerk user during admin verification:",
      (clerkErr as Error)?.message || clerkErr,
    );
    return null;
  }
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
  // enrolled admins, and never for a suspended account (Layer 2 already
  // rejected those). Every bypass is recorded as a security event so the
  // rollout state is visible in the audit trail rather than implicit.
  if (process.env.ADMIN_MFA_ENFORCEMENT === "false") {
    const { getAdminMfaEnrollmentState } = await import("./admin-mfa");
    if ((await getAdminMfaEnrollmentState(admin.id)) === "none") {
      await recordSecurityEvent({
        type: SecurityEventType.ADMIN_STEP_UP,
        outcome: "info",
        userId: admin.id,
        clerkUserId: admin.clerkId,
        metadata: { mfa: "bypassed_enforcement_disabled", enrollment: "none" },
        dedupeKey: `mfa-bypass:${admin.id}`,
        dedupeWindowMs: 5 * 60 * 1000,
      });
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
      await recordSecurityEvent({
        type: SecurityEventType.ADMIN_STEP_UP,
        outcome: "info",
        userId: admin.id,
        clerkUserId: admin.clerkId,
        metadata: { mfa: "bypassed_enforcement_disabled", enrollment: "none", surface: "page" },
        dedupeKey: `mfa-bypass-page:${admin.id}`,
        dedupeWindowMs: 5 * 60 * 1000,
      });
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

// ── Explicit, audited administrative state transitions ───────────────────────
//
// Role grants/revocations and suspensions are the highest-impact state changes
// in the product, so they live here (not in ad-hoc route handlers) and every
// one of them writes a security event. `verifyAdmin()` never performs them
// implicitly.

export type AdminStateChangeResult =
  | { ok: true; userId: string }
  | { ok: false; error: string; status: number };

/**
 * Drop the cached authorization snapshot after a privilege change.
 *
 * Without this, a suspended or demoted account keeps whatever the cached
 * snapshot says (role + status) for up to AUTHZ_CACHE_TTL_SECONDS, so a revoked
 * admin could keep using admin APIs for minutes. When the target has no Clerk
 * id we flush the whole cache — over-invalidating is the safe direction.
 */
async function invalidateTarget(target: { clerkId: string | null }): Promise<void> {
  try {
    await invalidateAuthzCache(target.clerkId ?? undefined);
  } catch {
    // Cache invalidation is best-effort; correctness is bounded by the TTL.
  }
}

export async function grantAdminRole(params: {
  targetUserId: string;
  actorAdminId: string;
  reason?: string;
}): Promise<AdminStateChangeResult> {
  const target = await prisma.user.findUnique({
    where: { id: params.targetUserId },
    select: { id: true, clerkId: true, emailNormalized: true, role: true, status: true },
  });
  if (!target) return { ok: false, error: "User not found", status: 404 };
  if ((target.role || "").toLowerCase() === "admin") {
    return { ok: true, userId: target.id };
  }

  await prisma.user.update({
    where: { id: target.id },
    data: { role: "admin" },
    select: { id: true },
  });
  await recordSecurityEvent({
    type: SecurityEventType.ADMIN_ROLE_GRANTED,
    outcome: "success",
    userId: target.id,
    clerkUserId: target.clerkId,
    identifier: target.emailNormalized,
    metadata: { actorAdminId: params.actorAdminId, reason: params.reason ?? "admin_action" },
  });
  await invalidateTarget(target);
  return { ok: true, userId: target.id };
}

export async function revokeAdminRole(params: {
  targetUserId: string;
  actorAdminId: string;
  reason?: string;
}): Promise<AdminStateChangeResult> {
  const target = await prisma.user.findUnique({
    where: { id: params.targetUserId },
    select: { id: true, clerkId: true, emailNormalized: true, role: true },
  });
  if (!target) return { ok: false, error: "User not found", status: 404 };
  if ((target.role || "").toLowerCase() !== "admin") {
    return { ok: true, userId: target.id };
  }

  await prisma.user.update({
    where: { id: target.id },
    data: { role: "jobseeker" },
    select: { id: true },
  });
  // Revoking privilege must also drop any live elevation sessions.
  await prisma.adminMfaSession.updateMany({
    where: { userId: target.id, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  await recordSecurityEvent({
    type: SecurityEventType.ADMIN_ROLE_REVOKED,
    outcome: "success",
    userId: target.id,
    clerkUserId: target.clerkId,
    identifier: target.emailNormalized,
    metadata: { actorAdminId: params.actorAdminId, reason: params.reason ?? "admin_action" },
  });
  await invalidateTarget(target);
  return { ok: true, userId: target.id };
}

export async function suspendUser(params: {
  targetUserId: string;
  actorAdminId: string;
  reason?: string;
}): Promise<AdminStateChangeResult> {
  const target = await prisma.user.findUnique({
    where: { id: params.targetUserId },
    select: { id: true, clerkId: true, emailNormalized: true, role: true, status: true },
  });
  if (!target) return { ok: false, error: "User not found", status: 404 };
  if (target.status === "suspended") return { ok: true, userId: target.id };

  const now = new Date();
  await prisma.user.update({
    where: { id: target.id },
    data: { status: "suspended", suspendedAt: now, suspendedReason: params.reason ?? null },
    select: { id: true },
  });
  await prisma.adminMfaSession.updateMany({
    where: { userId: target.id, revokedAt: null },
    data: { revokedAt: now },
  });
  await recordSecurityEvent({
    type: SecurityEventType.ACCOUNT_SUSPENDED,
    outcome: "success",
    userId: target.id,
    clerkUserId: target.clerkId,
    identifier: target.emailNormalized,
    metadata: { actorAdminId: params.actorAdminId, reason: params.reason ?? "admin_action" },
  });
  await invalidateTarget(target);
  return { ok: true, userId: target.id };
}

export async function reinstateUser(params: {
  targetUserId: string;
  actorAdminId: string;
  reason?: string;
}): Promise<AdminStateChangeResult> {
  const target = await prisma.user.findUnique({
    where: { id: params.targetUserId },
    select: { id: true, clerkId: true, emailNormalized: true, status: true },
  });
  if (!target) return { ok: false, error: "User not found", status: 404 };
  if (target.status === "active") return { ok: true, userId: target.id };

  await prisma.user.update({
    where: { id: target.id },
    data: { status: "active", suspendedAt: null, suspendedReason: null },
    select: { id: true },
  });
  await recordSecurityEvent({
    type: SecurityEventType.ACCOUNT_REINSTATED,
    outcome: "success",
    userId: target.id,
    clerkUserId: target.clerkId,
    identifier: target.emailNormalized,
    metadata: { actorAdminId: params.actorAdminId, reason: params.reason ?? "admin_action" },
  });
  return { ok: true, userId: target.id };
}

/**
 * Prune expired / revoked admin MFA elevation sessions and used recovery codes.
 * Retention + cleanup so the table cannot grow without bound and stale
 * elevations are physically removed.
 */
export async function pruneMfaArtifacts(olderThanDays = 30): Promise<{
  sessions: number;
  recoveryCodes: number;
}> {
  const cutoff = new Date(Date.now() - olderThanDays * 24 * 60 * 60 * 1000);
  const sessions = await prisma.adminMfaSession.deleteMany({
    where: { OR: [{ expiresAt: { lt: cutoff } }, { revokedAt: { lt: cutoff } }] },
  });
  const recoveryCodes = await prisma.adminMfaRecoveryCode.deleteMany({
    where: { usedAt: { lt: cutoff } },
  });
  return { sessions: sessions.count, recoveryCodes: recoveryCodes.count };
}
