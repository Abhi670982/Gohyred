import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";

export interface CronAuthResult {
  authorized: boolean;
  response?: NextResponse;
}

/**
 * Validates whether the incoming cron/scheduled job request is authenticated.
 * STRICT FAIL-CLOSED SECURITY:
 * 1. If CRON_SECRET is missing or empty in the environment, the request is REJECTED.
 * 2. If the Authorization header (or legacy x-cron-secret header) is missing, it is REJECTED.
 * 3. Uses constant-time buffer comparison to prevent timing attacks.
 * 4. Never logs secret values.
 */
export function verifyCronAuth(req: NextRequest): CronAuthResult {
  const cronSecret = process.env.CRON_SECRET?.trim();

  // Fail closed if the server is missing the secret configuration
  if (!cronSecret) {
    return {
      authorized: false,
      response: NextResponse.json(
        { success: false, error: "Unauthorized: CRON_SECRET is not configured" },
        { status: 401 }
      ),
    };
  }

  // Extract token from standard Authorization header or fallback x-cron-secret header
  const authHeader = req.headers.get("authorization");
  const legacySecretHeader = req.headers.get("x-cron-secret");

  let providedSecret = "";
  if (authHeader) {
    if (authHeader.startsWith("Bearer ")) {
      providedSecret = authHeader.slice(7).trim();
    } else {
      providedSecret = authHeader.trim();
    }
  } else if (legacySecretHeader) {
    providedSecret = legacySecretHeader.trim();
  }

  if (!providedSecret) {
    return {
      authorized: false,
      response: NextResponse.json(
        { success: false, error: "Unauthorized: Missing authorization header" },
        { status: 401 }
      ),
    };
  }

  const expectedBuffer = Buffer.from(cronSecret);
  const actualBuffer = Buffer.from(providedSecret);

  // Timing safe equality check
  if (
    actualBuffer.length !== expectedBuffer.length ||
    !crypto.timingSafeEqual(actualBuffer, expectedBuffer)
  ) {
    return {
      authorized: false,
      response: NextResponse.json(
        { success: false, error: "Unauthorized: Invalid cron secret" },
        { status: 401 }
      ),
    };
  }

  return { authorized: true };
}
