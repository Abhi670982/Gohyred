/**
 * POST /api/security/email-change/cancel
 *
 * Abandons an in-flight email change: the RESERVED (unverified) address added
 * to Clerk during `request` is removed, restoring the previous address list.
 *
 * A reserved address cannot authorize anything while it exists (it is
 * unverified, and every authorization decision filters on verified status), so
 * this route is about hygiene rather than about closing an exploit — but
 * leaving reserved identifiers behind would let a user squat addresses.
 */

import { NextRequest, NextResponse } from "next/server";
import { clerkClient } from "@clerk/nextjs/server";
import { assertTrustedOrigin } from "@/lib/security/origin";
import { requireAuthUser } from "@/lib/security/require-auth";
import { requireRecentAuth } from "@/lib/security/step-up";
import { canonicalEmailOrNull } from "@/lib/security/email";
import { resolveVerifiedIdentity } from "@/lib/security/identity";
import {
  recordSecurityEvent,
  SecurityEventType,
} from "@/lib/security/security-events";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const csrf = assertTrustedOrigin(req);
  if (csrf) return csrf;

  const { user, errorResponse } = await requireAuthUser();
  if (errorResponse) return errorResponse;
  if (!user) return NextResponse.json({ success: false }, { status: 401 });

  const stepUp = await requireRecentAuth();
  if (stepUp) return stepUp;

  let body: { newEmail?: unknown };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ success: false, error: "Invalid request." }, { status: 400 });
  }
  const target = canonicalEmailOrNull(body.newEmail);
  if (!target) {
    return NextResponse.json({ success: false, error: "Invalid request." }, { status: 400 });
  }

  const identity = await resolveVerifiedIdentity();
  const keep = identity?.verifiedEmails ?? [];

  try {
    const client = await clerkClient();
    const clerkUser = await client.users.getUser(user.clerkId as string);
    if (keep.length === 0) {
      return NextResponse.json(
        { success: false, error: "At least one verified email address must remain." },
        { status: 400 },
      );
    }

    // Delete only UNVERIFIED addresses that are not the current primary. A
    // verified address is part of the identity and is never removed here.
    const removable = (clerkUser.emailAddresses || []).filter((e) => {
      const canonical = canonicalEmailOrNull(e.emailAddress);
      if (!canonical || canonical === target) return false;
      if (keep.includes(canonical)) return false;
      return e.verification?.status !== "verified" && e.id !== clerkUser.primaryEmailAddressId;
    });

    for (const address of removable) {
      await client.emailAddresses.deleteEmailAddress(address.id);
    }

    await recordSecurityEvent({
      type: SecurityEventType.EMAIL_CHANGE_CANCELLED,
      outcome: "success",
      userId: user.id,
      clerkUserId: user.clerkId,
      identifier: target,
    });

    return NextResponse.json({ success: true, removed: removable.length });
  } catch (err) {
    console.error("[EmailChange] cancel failed:", (err as Error)?.message || err);
    return NextResponse.json(
      { success: false, error: "Unable to cancel the email change right now." },
      { status: 502 },
    );
  }
}
