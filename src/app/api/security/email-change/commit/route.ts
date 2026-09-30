/**
 * POST /api/security/email-change/commit
 *
 * Step 2 of the controlled email-change flow: commit the new address to the
 * application mirror — but ONLY after the identity provider reports it as
 * VERIFIED for this identity.
 *
 * The client cannot lie about verification: the check below re-reads Clerk
 * server-side. On success the app:
 *   1. commits the canonical email to `users.email` / `users.emailNormalized`
 *      (src/lib/security/identity.ts — the only writer),
 *   2. invalidates the authorization cache,
 *   3. notifies the OLD address that the account email changed,
 *   4. records a security event.
 *
 * Clerk keeps session/credential authority: the change here affects only the
 * application mirror and never rewrites role or status.
 */

import { NextRequest, NextResponse } from "next/server";
import { clerkClient } from "@clerk/nextjs/server";
import { assertTrustedOrigin } from "@/lib/security/origin";
import { requireAuthUser } from "@/lib/security/require-auth";
import { requireRecentAuth } from "@/lib/security/step-up";
import { canonicalEmailOrNull } from "@/lib/security/email";
import { getTrustedClientIp, safeUserAgent } from "@/lib/security/client-ip";
import {
  recordSecurityEvent,
  SecurityEventType,
} from "@/lib/security/security-events";
import { commitEmailMirror } from "@/lib/security/identity";
import { invalidateAuthzCache } from "@/lib/auth-sync";
import { notifyEmailAddressChanged } from "@/lib/notifications/email-sender";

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

  let body: { newEmail?: unknown };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ success: false, error: "Invalid request." }, { status: 400 });
  }

  const canonical = canonicalEmailOrNull(body.newEmail);
  if (!canonical) {
    return NextResponse.json(
      { success: false, error: "Enter a valid email address." },
      { status: 400 },
    );
  }

  // Server-side proof of control: the provider must report this exact address
  // as verified on THIS identity.
  let verified = false;
  try {
    const client = await clerkClient();
    const clerkUser = await client.users.getUser(user.clerkId as string);
    verified = (clerkUser.emailAddresses || []).some(
      (e) => e.verification?.status === "verified" && canonicalEmailOrNull(e.emailAddress) === canonical,
    );
  } catch (err) {
    console.error("[EmailChange] verification lookup failed:", (err as Error)?.message || err);
    return NextResponse.json(
      { success: false, error: "Unable to verify the new address right now." },
      { status: 502 },
    );
  }

  if (!verified) {
    await recordSecurityEvent({
      type: SecurityEventType.EMAIL_CHANGE_REJECTED,
      outcome: "denied",
      userId: user.id,
      clerkUserId: user.clerkId,
      identifier: canonical,
      ip,
      userAgent,
      metadata: { reason: "new_address_not_verified_by_provider" },
    });
    return NextResponse.json(
      { success: false, error: "Verify the new email address before completing the change." },
      { status: 400 },
    );
  }

  const previousEmail = (user as { email?: string }).email ?? null;

  const result = await commitEmailMirror({
    userId: user.id,
    newEmail: canonical,
    clerkUserId: user.clerkId as string,
    req,
    reason: "email_change",
  });
  if (!result.ok) {
    return NextResponse.json(
      { success: false, error: "Unable to complete the email change." },
      { status: result.reason === "email_in_use" ? 409 : 500 },
    );
  }

  await invalidateAuthzCache(user.clerkId);

  // Notify the previous address (best-effort; never blocks the response).
  if (previousEmail && previousEmail !== canonical) {
    try {
      await notifyEmailAddressChanged({
        to: previousEmail,
        newEmail: canonical,
        fullName: (user as { fullName?: string }).fullName || "there",
      });
    } catch (err) {
      console.warn("[EmailChange] old-address notification failed:", (err as Error)?.message || err);
    }
  }

  return NextResponse.json({ success: true, email: canonical });
}
