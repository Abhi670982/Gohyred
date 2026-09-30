/**
 * identity.ts — the ONLY place where a Postgres `User` row is created or
 * updated from an identity-provider claim, and the ONLY place that decides
 * whether an identity is verified.
 *
 * Invariants enforced here (all previously violated by `auth-sync.ts` /
 * `admin-auth.ts`):
 *   1. `User.email` / `User.emailNormalized` are SERVER-MANAGED MIRRORS. No
 *      request handler may write them from client input. They are written here
 *      from Clerk's verified primary email, or by the controlled email-change
 *      commit flow, or by an explicit admin action.
 *   2. A user row can only be created from an identity that has at least one
 *      VERIFIED Clerk email.
 *   3. `emailNormalized` is the canonical key and is unique in the database.
 *   4. Account linking is deterministic, verified-email based, never
 *      escalates privilege, never changes `status`, and is audited.
 *   5. `status` is never mutated as a side effect of an identity lookup.
 */

import { currentUser } from "@clerk/nextjs/server";
import { prisma } from "../prisma";
import { canonicalEmailOrNull, normalizeEmail } from "./email";
import { screenEmailForDisposable } from "./disposable-domains";
import { recordSecurityEvent, SecurityEventType } from "./security-events";
import { getTrustedClientIp, safeUserAgent } from "./client-ip";
import type { NextRequest } from "next/server";

export interface ResolvedIdentity {
  clerkUserId: string;
  /** Canonical (trimmed + lowercased) primary verified email, or null. */
  email: string | null;
  /** All verified Clerk emails, canonicalized. */
  verifiedEmails: string[];
  firstName: string | null;
  lastName: string | null;
  imageUrl: string | null;
  isVerified: boolean;
}

function canonicalVerifiedEmails(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const entry of raw) {
    const address = (entry as { emailAddress?: unknown; verification?: { status?: string } })
      ?.emailAddress;
    const status = (entry as { verification?: { status?: string } })?.verification?.status;
    if (status !== "verified") continue;
    const canonical = canonicalEmailOrNull(address);
    if (canonical) out.push(canonical);
  }
  return out;
}

/**
 * Resolve the caller's identity from Clerk. Returns `null` when there is no
 * session, no Clerk user, or the user has no verified email.
 *
 * This is the single "is this identity verified?" decision point; every other
 * module consumes its result instead of re-deriving verification.
 */
export async function resolveVerifiedIdentity(): Promise<ResolvedIdentity | null> {
  const clerkUser = await currentUser();
  if (!clerkUser) return null;

  const verifiedEmails = canonicalVerifiedEmails(clerkUser.emailAddresses);
  const primary = canonicalEmailOrNull(clerkUser.emailAddresses?.[0]?.emailAddress);
  // The primary address counts as usable only when it is itself verified.
  const primaryIsVerified =
    !!primary &&
    clerkUser.emailAddresses?.some(
      (e) => e.verification?.status === "verified" && canonicalEmailOrNull(e.emailAddress) === primary,
    );

  return {
    clerkUserId: clerkUser.id,
    email: primaryIsVerified ? primary : null,
    verifiedEmails,
    firstName: clerkUser.firstName ?? null,
    lastName: clerkUser.lastName ?? null,
    imageUrl: clerkUser.imageUrl ?? null,
    isVerified: verifiedEmails.length > 0,
  };
}

function deriveFullName(identity: ResolvedIdentity): string {
  const composed = `${identity.firstName || ""} ${identity.lastName || ""}`.trim();
  if (composed) return composed;
  if (identity.email) {
    const local = identity.email.split("@")[0];
    return local.charAt(0).toUpperCase() + local.slice(1);
  }
  return "User";
}

export type SyncOutcome =
  | { status: "ok"; userId: string; isNew: boolean }
  | { status: "unverified" }
  | { status: "no_identity" }
  | { status: "disposable_domain" }
  | { status: "conflict"; reason: string };

/**
 * Create or resolve the Postgres mirror for a verified Clerk identity.
 *
 * Disposable-domain screening runs here as well as at the signup gate: even if
 * a client bypasses the UI, an account on a known disposable domain cannot be
 * materialized in the application database.
 */
export async function syncUserFromIdentity(options: {
  req?: NextRequest | null;
  allowAdminProvisioning?: boolean;
}): Promise<SyncOutcome> {
  const req = options.req ?? null;
  const ip = req ? getTrustedClientIp(req) : null;
  const userAgent = req ? safeUserAgent(req) : null;

  let identity: ResolvedIdentity | null = null;
  try {
    identity = await resolveVerifiedIdentity();
  } catch (err) {
    console.error("[identity] failed to resolve Clerk identity:", (err as Error)?.message || err);
    return { status: "no_identity" };
  }
  if (!identity) return { status: "no_identity" };
  if (!identity.isVerified || !identity.email) {
    await recordSecurityEvent({
      type: SecurityEventType.SUSPICIOUS_ACTIVITY,
      outcome: "denied",
      clerkUserId: identity.clerkUserId,
      ip,
      userAgent,
      metadata: { reason: "unverified_identity_sync_blocked" },
      dedupeKey: identity.clerkUserId,
    });
    return { status: "unverified" };
  }

  const canonicalEmail = identity.email;

  const disposable = await screenEmailForDisposable(canonicalEmail);
  if (disposable.disposable) {
    await recordSecurityEvent({
      type: SecurityEventType.DISPOSABLE_EMAIL_BLOCKED,
      outcome: "blocked",
      clerkUserId: identity.clerkUserId,
      identifier: canonicalEmail,
      ip,
      userAgent,
      metadata: { stage: "identity_sync", source: disposable.source },
      dedupeKey: canonicalEmail,
    });
    return { status: "disposable_domain" };
  }

  // 1. Existing row bound to this Clerk identity wins.
  const byClerkId = await prisma.user.findUnique({
    where: { clerkId: identity.clerkUserId },
    select: { id: true, emailNormalized: true, email: true, status: true, role: true },
  });

  if (byClerkId) {
    // Keep the mirror in step with the provider (provider is authoritative),
    // but never touch role/status here.
    if (byClerkId.emailNormalized !== canonicalEmail) {
      const collision = await prisma.user.findFirst({
        where: { emailNormalized: canonicalEmail, NOT: { id: byClerkId.id } },
        select: { id: true },
      });
      if (collision) {
        await recordSecurityEvent({
          type: SecurityEventType.SUSPICIOUS_ACTIVITY,
          outcome: "denied",
          userId: byClerkId.id,
          clerkUserId: identity.clerkUserId,
          identifier: canonicalEmail,
          ip,
          userAgent,
          metadata: { reason: "email_collision_on_sync" },
        });
        return { status: "conflict", reason: "email_collision" };
      }
      await commitEmailMirror({
        userId: byClerkId.id,
        newEmail: canonicalEmail,
        clerkUserId: identity.clerkUserId,
        req,
        reason: "provider_sync",
      });
    }
    return { status: "ok", userId: byClerkId.id, isNew: false };
  }

  // 2. A row already holds this canonical email → deterministic LINKING.
  //    Policy: verified identity only, never escalate privilege, never change
  //    status, refuse to re-point an admin row, always audited.
  const byEmail = await prisma.user.findUnique({
    where: { emailNormalized: canonicalEmail },
    select: { id: true, role: true, status: true, clerkId: true },
  });

  if (byEmail) {
    if (byEmail.clerkId && byEmail.clerkId !== identity.clerkUserId) {
      // Two different Clerk identities claiming one canonical address. This is
      // either a duplicate account or a takeover attempt — never auto-resolve.
      await recordSecurityEvent({
        type: SecurityEventType.ACCOUNT_LINK_REJECTED,
        outcome: "denied",
        userId: byEmail.id,
        clerkUserId: identity.clerkUserId,
        identifier: canonicalEmail,
        ip,
        userAgent,
        metadata: { reason: "canonical_email_owned_by_other_identity", role: byEmail.role },
      });
      return { status: "conflict", reason: "email_owned_by_other_identity" };
    }
    if ((byEmail.role || "").toLowerCase() === "admin") {
      // Re-pointing an admin row to a newly created identity is exactly the
      // "OAuth silently takes over an admin account" path. Refuse it.
      await recordSecurityEvent({
        type: SecurityEventType.ACCOUNT_LINK_REJECTED,
        outcome: "denied",
        userId: byEmail.id,
        clerkUserId: identity.clerkUserId,
        identifier: canonicalEmail,
        ip,
        userAgent,
        metadata: { reason: "admin_row_relink_refused" },
      });
      return { status: "conflict", reason: "admin_relink_forbidden" };
    }

    const linked = await prisma.user.update({
      where: { id: byEmail.id },
      data: { clerkId: identity.clerkUserId, email: canonicalEmail },
      select: { id: true },
    });
    await ensureProfileForUser(linked.id);
    await recordSecurityEvent({
      type: SecurityEventType.ACCOUNT_LINKED,
      outcome: "success",
      userId: linked.id,
      clerkUserId: identity.clerkUserId,
      identifier: canonicalEmail,
      ip,
      userAgent,
      metadata: { method: "verified_email_match", rolePreserved: true },
    });
    return { status: "ok", userId: linked.id, isNew: false };
  }

  // 3. Brand new user.
  const created = await prisma.user.create({
    data: {
      clerkId: identity.clerkUserId,
      fullName: deriveFullName(identity),
      email: canonicalEmail,
      emailNormalized: canonicalEmail,
      emailVerifiedAt: new Date(),
      profileImage: identity.imageUrl || "",
      role: "jobseeker",
    },
    select: { id: true },
  });
  await ensureProfileForUser(created.id);
  await recordSecurityEvent({
    type: SecurityEventType.IDENTITY_SYNCED,
    outcome: "success",
    userId: created.id,
    clerkUserId: identity.clerkUserId,
    identifier: canonicalEmail,
    ip,
    userAgent,
    metadata: { created: true },
  });
  return { status: "ok", userId: created.id, isNew: true };
}

/** Create the mandatory 1:1 Profile row for a user if it is missing. */
export async function ensureProfileForUser(userId: string): Promise<void> {
  const existing = await prisma.profile.findUnique({
    where: { userId },
    select: { id: true },
  });
  if (existing) return;
  await prisma.profile.create({
    data: {
      user: { connect: { id: userId } },
      resumeText: "",
      resumeSkillMode: "merge",
      resumeCategory: "",
      resumeSummary: "",
    },
  });
}

/**
 * Commit a new canonical email to the mirror. Server-only: callers MUST have
 * verified the address with Clerk first. Never changes role or status.
 */
export async function commitEmailMirror(params: {
  userId: string;
  newEmail: string;
  clerkUserId: string;
  req?: NextRequest | null;
  reason: "email_change" | "provider_sync" | "admin_action";
}): Promise<{ ok: true } | { ok: false; reason: string }> {
  const validation = normalizeEmail(params.newEmail);
  if (!validation.ok) return { ok: false, reason: validation.code };

  const collision = await prisma.user.findFirst({
    where: { emailNormalized: validation.email, NOT: { id: params.userId } },
    select: { id: true },
  });
  if (collision) return { ok: false, reason: "email_in_use" };

  const previous = await prisma.user.findUnique({
    where: { id: params.userId },
    select: { email: true },
  });

  await prisma.user.update({
    where: { id: params.userId },
    data: {
      email: validation.email,
      emailNormalized: validation.email,
      emailVerifiedAt: new Date(),
    },
  });

  await recordSecurityEvent({
    type:
      params.reason === "email_change"
        ? SecurityEventType.EMAIL_CHANGE_COMPLETED
        : SecurityEventType.IDENTITY_SYNCED,
    outcome: "success",
    userId: params.userId,
    clerkUserId: params.clerkUserId,
    identifier: validation.email,
    ip: params.req ? getTrustedClientIp(params.req) : null,
    userAgent: params.req ? safeUserAgent(params.req) : null,
    metadata: {
      reason: params.reason,
      ...(previous?.email?.includes("@") ? { previousDomainChanged: previous.email.split("@")[1] } : {}),
    },
  });

  return { ok: true };
}

/**
 * Server-managed email fields. Any handler that receives these from a client
 * MUST NOT persist them; `inspectClientEmailMutation` turns that into an
 * explicit, tested rejection.
 */
export function inspectClientEmailMutation(body: unknown): {
  present: boolean;
  message: string | null;
} {
  const present = !!body && typeof body === "object" && "email" in (body as Record<string, unknown>);
  return {
    present,
    message: present
      ? "Email address cannot be changed through this endpoint. Use the verified email-change flow."
      : null,
  };
}
