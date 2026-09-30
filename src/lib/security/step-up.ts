/**
 * step-up.ts — recent-authentication requirement for sensitive actions.
 *
 * Uses Clerk's own primitive: `auth().factorVerificationAge` is
 * `[firstFactorAgeMinutes, secondFactorAgeMinutes] | null`, derived from the
 * session claims. That means "the user re-entered their password N minutes
 * ago" is answered by the identity provider, not by a GoHyred-maintained
 * secret — no parallel auth state is invented (ARCHITECTURAL RULE: never
 * rebuild what Clerk already provides).
 *
 * Sensitive actions that call `requireRecentAuth`:
 *   - DELETE /api/user/delete-account
 *   - POST   /api/security/email-change/request
 *   - POST   /api/security/email-change/commit
 *
 * When the claim is absent (no session, or a session created before the claim
 * existed) the check FAILS CLOSED.
 */

import { auth } from "@clerk/nextjs/server";
import { NextResponse } from "next/server";

export const DEFAULT_RECENT_AUTH_MINUTES = 10;

export type RecentAuthResult =
  | { ok: true; ageMinutes: number }
  | { ok: false; reason: "no_session" | "no_claim" | "stale"; ageMinutes: number | null };

/** Pure decision function — unit tested without a Clerk session. */
export function evaluateRecentAuth(
  factorVerificationAge: [number, number] | null | undefined,
  maxAgeMinutes: number,
): RecentAuthResult {
  if (!factorVerificationAge) return { ok: false, reason: "no_session", ageMinutes: null };
  const first = factorVerificationAge[0];
  if (typeof first !== "number" || !Number.isFinite(first)) {
    return { ok: false, reason: "no_claim", ageMinutes: null };
  }
  if (first > maxAgeMinutes) return { ok: false, reason: "stale", ageMinutes: first };
  return { ok: true, ageMinutes: first };
}

/**
 * Server-side guard. Returns a 403 response when the caller must re-authenticate,
 * otherwise `null`. The client re-authenticates by completing a Clerk password
 * sign-in (`signIn.create` → `finalize`) which refreshes the claim.
 */
export async function requireRecentAuth(
  maxAgeMinutes: number = DEFAULT_RECENT_AUTH_MINUTES,
): Promise<NextResponse | null> {
  const result = await evaluateRecentAuthSafe(maxAgeMinutes);
  if (result.ok) return null;
  return NextResponse.json(
    {
      success: false,
      error: "For your security, please confirm your password to continue.",
      code: "RECENT_AUTH_REQUIRED",
      reason: result.reason,
    },
    { status: 403 },
  );
}

async function evaluateRecentAuthSafe(
  maxAgeMinutes: number,
): Promise<RecentAuthResult> {
  try {
    const session = await auth();
    if (!session?.userId) return { ok: false, reason: "no_session", ageMinutes: null };
    return evaluateRecentAuth(
      session.factorVerificationAge as [number, number] | null,
      maxAgeMinutes,
    );
  } catch {
    // Fail closed: an unreachable auth layer must not unlock a sensitive action.
    return { ok: false, reason: "no_session", ageMinutes: null };
  }
}

/** Convenience for route handlers that want the decision, not a response. */
export async function checkRecentAuth(
  maxAgeMinutes: number = DEFAULT_RECENT_AUTH_MINUTES,
): Promise<RecentAuthResult> {
  return evaluateRecentAuthSafe(maxAgeMinutes);
}
