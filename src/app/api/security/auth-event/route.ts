/**
 * POST /api/security/auth-event
 *
 * Client-reported authentication outcomes, converted into the durable security
 * trail.
 *
 * Threat model note: the caller is untrusted, so these events are treated as
 * SIGNALS, never as a security decision. They are rate-limited, de-duplicated
 * and stored with a `client_report` source marker so an analyst can tell
 * reported failures from server-observed ones (the admin MFA failures recorded
 * in `api/admin/mfa/verify` are server-observed).
 *
 * No credential, code or token is accepted or stored by this endpoint.
 */

import { NextRequest, NextResponse } from "next/server";
import { assertTrustedOrigin } from "@/lib/security/origin";
import { canonicalEmailOrNull, hashIdentifier } from "@/lib/security/email";
import { getTrustedClientIp, safeUserAgent } from "@/lib/security/client-ip";
import { consumeRateLimit, rateLimitResponse, rule } from "@/lib/security/rate-limit";
import {
  recordSecurityEvent,
  SecurityEventType,
  type SecurityEventTypeValue,
} from "@/lib/security/security-events";

export const dynamic = "force-dynamic";

const ALLOWED_EVENTS: SecurityEventTypeValue[] = [
  SecurityEventType.LOGIN_SUCCESS,
  SecurityEventType.LOGIN_FAILURE,
  SecurityEventType.SIGNUP_SUCCESS,
  SecurityEventType.SIGNUP_BLOCKED,
  SecurityEventType.VERIFICATION_COMPLETED,
  SecurityEventType.PASSWORD_RESET_COMPLETED,
  SecurityEventType.PASSWORD_CHANGED,
  SecurityEventType.LOGOUT,
];

export async function POST(req: NextRequest) {
  const csrf = assertTrustedOrigin(req);
  if (csrf) return csrf;

  const ip = getTrustedClientIp(req);
  const userAgent = safeUserAgent(req);

  const limiter = await consumeRateLimit({
    bucket: "auth-event",
    rule: rule("authIp"),
    identifier: `ip:${hashIdentifier(ip)}`,
    req,
  });
  if (!limiter.allowed) {
    return rateLimitResponse(limiter, "Too many requests.");
  }

  let body: { event?: unknown; email?: unknown; reason?: unknown };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ success: false, code: "BAD_REQUEST" }, { status: 400 });
  }

  const event = ALLOWED_EVENTS.find((e) => e === body.event);
  if (!event) {
    return NextResponse.json({ success: false, code: "UNSUPPORTED_EVENT" }, { status: 400 });
  }

  const canonical = canonicalEmailOrNull(body.email);
  const reason = typeof body.reason === "string" ? body.reason.slice(0, 60) : undefined;

  await recordSecurityEvent({
    type: event,
    outcome: outcomeForReportedEvent(event),
    identifier: canonical,
    ip,
    userAgent,
    metadata: { source: "client_report", ...(reason ? { reason } : {}) },
    dedupeKey: `${event}:${canonical ?? ip}`,
    dedupeWindowMs: 30_000,
  });

  return NextResponse.json({ success: true });
}

/**
 * Outcome for a client-reported event. Reported events are signals, not
 * decisions, so the mapping is explicit rather than inferred from the name.
 */
function outcomeForReportedEvent(event: SecurityEventTypeValue): "success" | "failure" | "blocked" {
  switch (event) {
    case "login_success":
    case "signup_success":
    case "verification_completed":
    case "password_reset_completed":
    case "password_changed":
      return "success";
    case "signup_blocked":
      return "blocked";
    default:
      return "failure";
  }
}
