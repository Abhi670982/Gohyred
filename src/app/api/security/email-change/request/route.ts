/**
 * POST /api/security/email-change/request
 *
 * Step 1 of the controlled email-change flow.
 *
 *   authenticated user
 *     → recent (step-up) authentication
 *     → validate + normalize the new address
 *     → disposable-domain screening
 *     → duplicate identity check
 *     → add the address to Clerk as a RESERVED (unverified) identifier
 *     → client completes Clerk's own email verification
 *   → POST /api/security/email-change/commit
 *
 * Why Clerk's reserved identifier rather than writing Postgres directly:
 *   - the Postgres mirror never becomes more authoritative than the identity
 *     provider (the exact escalation the audit found);
 *   - the proof-of-control code is generated, sent and verified by Clerk, so no
 *     duplicate token store is introduced here;
 *   - a RESERVED address is unverified, so it can never satisfy any
 *     verification-gated authorization decision, and it cannot be claimed by
 *     another account.
 *
 * Note: `replaceUserEmailAddress` is deliberately NOT used — Clerk creates
 * addresses verified by default with that API, which would let a user assert
 * an address they have not proven they own.
 */

import { NextRequest, NextResponse } from "next/server";
import { clerkClient } from "@clerk/nextjs/server";
import { assertTrustedOrigin } from "@/lib/security/origin";
import { requireAuthUser } from "@/lib/security/require-auth";
import { requireRecentAuth } from "@/lib/security/step-up";
import { normalizeEmail, canonicalEmailOrNull, hashIdentifier } from "@/lib/security/email";
import { screenEmailForDisposable } from "@/lib/security/disposable-domains";
import { getTrustedClientIp, safeUserAgent } from "@/lib/security/client-ip";
import { consumeRateLimit, rateLimitResponse, rule } from "@/lib/security/rate-limit";
import {
  recordSecurityEvent,
  SecurityEventType,
} from "@/lib/security/security-events";
import { prisma } from "@/lib/prisma";
import { resolveVerifiedIdentity } from "@/lib/security/identity";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const csrf = assertTrustedOrigin(req);
  if (csrf) return csrf;

  const { user, errorResponse } = await requireAuthUser();
  if (errorResponse) return errorResponse;
  if (!user) return NextResponse.json({ success: false }, { status: 401 });

  const stepUp = await requireRecentAuth();
  if (stepUp) return stepUp;

  const ip = getTrustedClientIp(req);
  const userAgent = safeUserAgent(req);

  const limiter = await consumeRateLimit({
    bucket: "email-change-request",
    rule: rule("emailDispatchRecipient"),
    identifier: `id:${hashIdentifier(user.clerkId || user.id)}`,
    req,
  });
  if (!limiter.allowed) {
    return rateLimitResponse(limiter, "Too many email change attempts. Please try again later.");
  }

  let body: { newEmail?: unknown };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ success: false, error: "Invalid request." }, { status: 400 });
  }

  const validation = normalizeEmail(body.newEmail);
  if (!validation.ok) {
    return NextResponse.json(
      { success: false, error: "Enter a valid email address.", code: validation.code },
      { status: 400 },
    );
  }
  const newEmail = validation.email;

  if (newEmail === (user as { email?: string }).email) {
    return NextResponse.json(
      { success: false, error: "That is already your email address." },
      { status: 400 },
    );
  }

  const disposable = await screenEmailForDisposable(newEmail);
  if (disposable.disposable) {
    await recordSecurityEvent({
      type: SecurityEventType.DISPOSABLE_EMAIL_BLOCKED,
      outcome: "blocked",
      userId: user.id,
      clerkUserId: user.clerkId,
      identifier: newEmail,
      ip,
      userAgent,
      metadata: { stage: "email_change", source: disposable.source },
    });
    return NextResponse.json(
      { success: false, error: "Please use a permanent email address." },
      { status: 400 },
    );
  }

  const collision = await prisma.user.findUnique({
    where: { emailNormalized: newEmail },
    select: { id: true },
  });
  if (collision && collision.id !== user.id) {
    await recordSecurityEvent({
      type: SecurityEventType.EMAIL_CHANGE_REJECTED,
      outcome: "blocked",
      userId: user.id,
      clerkUserId: user.clerkId,
      metadata: { reason: "email_already_in_use" },
    });
    return NextResponse.json(
      { success: false, error: "That email address cannot be used." },
      { status: 409 },
    );
  }

  // Add the address to Clerk as UNVERIFIED (`verified: false`, `primary: false`).
  // The client then drives Clerk's own verification UI for that address.
  //
  // `primary: false` matters: an unverified address must never become the
  // identity a session authenticates against, and a request to promote an
  // unproven address is exactly the escalation the audit found in the old
  // `PUT /api/users` handler.
  try {
    const client = await clerkClient();
    const clerkUserId = user.clerkId as string;
    const current = await client.users.getUser(clerkUserId);
    const alreadyPresent = (current.emailAddresses || []).some(
      (e) => canonicalEmailOrNull(e.emailAddress) === newEmail,
    );

    if (!alreadyPresent) {
      await client.emailAddresses.createEmailAddress({
        userId: clerkUserId,
        emailAddress: newEmail,
        verified: false,
        primary: false,
      });
    }

    await recordSecurityEvent({
      type: SecurityEventType.EMAIL_CHANGE_REQUESTED,
      outcome: "success",
      userId: user.id,
      clerkUserId: user.clerkId,
      identifier: newEmail,
      ip,
      userAgent,
    });

    return NextResponse.json({
      success: true,
      newEmail,
      // The client must now complete Clerk's verification for this address.
      next: "verify_with_provider",
    });
  } catch (err) {
    console.error("[EmailChange] provider update failed:", (err as Error)?.message || err);
    await recordSecurityEvent({
      type: SecurityEventType.EMAIL_CHANGE_REJECTED,
      outcome: "failure",
      userId: user.id,
      clerkUserId: user.clerkId,
      metadata: { reason: "provider_update_failed" },
    });
    return NextResponse.json(
      { success: false, error: "Unable to start the email change right now." },
      { status: 502 },
    );
  }
}

/** GET returns the caller's current identity state for the settings UI. */
export async function GET() {
  const { user, errorResponse } = await requireAuthUser();
  if (errorResponse) return errorResponse;
  if (!user) return NextResponse.json({ success: false }, { status: 401 });

  const identity = await resolveVerifiedIdentity();
  return NextResponse.json({
    success: true,
    currentEmail: (user as { email?: string }).email ?? null,
    verifiedEmails: identity?.verifiedEmails ?? [],
  });
}
