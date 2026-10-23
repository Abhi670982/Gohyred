/**
 * POST /api/admin/security/prune
 *
 * Retention enforcement for the security trail and for admin MFA artifacts.
 * Step-up (MFA) protected and CSRF-checked.
 *
 * Retention policy
 *   - security events:  SECURITY_EVENT_RETENTION_DAYS (default 90)
 *   - MFA sessions / used recovery codes: MFA_ARTIFACT_RETENTION_DAYS
 *     (default 30) — they are only useful for live forensic windows.
 *
 * Schedule this from the platform's cron (Vercel Cron / GitHub Actions); the
 * route is idempotent and safe to call repeatedly.
 */

import { NextRequest, NextResponse } from "next/server";
import { requireAdminWithStepUp, pruneMfaArtifacts } from "@/lib/admin-auth";
import { assertTrustedOrigin } from "@/lib/security/origin";
import { getTrustedClientIp } from "@/lib/security/client-ip";
import {
  pruneSecurityEvents,
  recordSecurityEvent,
  securityEventRetentionDays,
  SecurityEventType,
} from "@/lib/security/security-events";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const csrf = assertTrustedOrigin(req);
  if (csrf) return csrf;

  const { admin, errorResponse } = await requireAdminWithStepUp(req);
  if (errorResponse) return errorResponse;

  const events = await pruneSecurityEvents();
  const retentionDays = parseInt(process.env.MFA_ARTIFACT_RETENTION_DAYS || "30", 10) || 30;
  const mfa = await pruneMfaArtifacts(retentionDays);

  await recordSecurityEvent({
    type: SecurityEventType.SECURITY_EVENTS_PRUNED,
    outcome: "success",
    userId: admin.id,
    clerkUserId: admin.clerkId,
    ip: getTrustedClientIp(req),
    metadata: {
      events,
      mfaSessions: mfa.sessions,
      recoveryCodes: mfa.recoveryCodes,
      eventRetentionDays: securityEventRetentionDays(),
      mfaRetentionDays: retentionDays,
    },
  });

  return NextResponse.json({
    success: true,
    pruned: { securityEvents: events, ...mfa },
    retention: {
      securityEventDays: securityEventRetentionDays(),
      mfaArtifactDays: retentionDays,
    },
  });
}
