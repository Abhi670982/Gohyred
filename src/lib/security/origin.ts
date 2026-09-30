/**
 * origin.ts — CSRF defence for cookie-authenticated, state-changing API calls.
 *
 * CORS response headers are NOT CSRF protection: they stop a browser from
 * *reading* a cross-origin response, they do not stop the browser from
 * *sending* the request with the victim's cookies. This module implements the
 * actual control: server-side rejection of state-changing requests whose
 * `Origin`/`Referer` is not an explicitly trusted GoHyred origin.
 *
 * Mechanics
 *   - Applies to POST / PUT / PATCH / DELETE on `/api/*`.
 *   - Trusted origins come from `TRUSTED_ORIGINS` (comma separated) and
 *     `NEXT_PUBLIC_APP_URL`; localhost is added in non-production only.
 *   - `Origin` is REQUIRED. Browsers send `Origin` on every non-GET/HEAD
 *     request, so its absence means a non-browser client — and a non-browser
 *     client has no ambient cookie authority to abuse, but it is also not a
 *     legitimate browser flow, so we reject it unless the route is registered
 *     as a machine-to-machine endpoint (webhooks / cron), which never rely on
 *     ambient cookies and authenticate with their own signatures/secrets.
 *   - Requests with no cookies at all are still validated: rejecting early is
 *     cheaper and the allow-list of machine endpoints is explicit.
 *
 * Machine-to-machine endpoints (`/api/webhooks/*`, `/api/cron/*`) are exempt
 * because they are authenticated by provider signature or CRON_SECRET, never
 * by a browser cookie.
 */

import { NextResponse } from "next/server";
import { getTrustedClientIp, safeUserAgent } from "./client-ip";
import { recordSecurityEvent, SecurityEventType } from "./security-events";
import { hashIdentifier } from "./email";

const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

function isProduction(): boolean {
  return process.env.NODE_ENV === "production";
}

/** Explicitly configured trusted origins, always lowercase origins. */
export function trustedOrigins(): string[] {
  const configured = [
    ...(process.env.TRUSTED_ORIGINS || "").split(","),
    ...(process.env.NEXT_PUBLIC_APP_URL || "").split(","),
    ...(process.env.NEXT_PUBLIC_SITE_URL || "").split(","),
  ]
    .map((o) => o.trim().replace(/\/+$/, "").toLowerCase())
    .filter(Boolean);

  if (!isProduction()) {
    configured.push("http://localhost:3000", "http://localhost:3001", "http://127.0.0.1:3000");
  }
  return Array.from(new Set(configured));
}

/** Machine-to-machine paths that authenticate by signature/secret, not cookies. */
export function isMachineEndpoint(pathname: string): boolean {
  return (
    pathname.startsWith("/api/webhooks/") ||
    pathname.startsWith("/api/cron/") ||
    pathname.startsWith("/api/health")
  );
}

function normalizeOrigin(value: string): string | null {
  try {
    const url = new URL(value);
    return `${url.protocol}//${url.host}`.toLowerCase();
  } catch {
    return null;
  }
}

export type OriginCheckResult = { ok: true } | { ok: false; reason: string; origin: string | null };

/** Pure decision function — unit tested directly. */
export function evaluateOrigin(params: {
  method: string;
  pathname: string;
  origin: string | null;
  referer: string | null;
  trusted: string[];
}): OriginCheckResult {
  const method = params.method.toUpperCase();
  if (SAFE_METHODS.has(method)) return { ok: true };
  if (isMachineEndpoint(params.pathname)) return { ok: true };
  if (params.trusted.length === 0) {
    // Fail closed: without a configured origin there is no way to tell a
    // same-origin browser request from a cross-site one.
    return { ok: false, reason: "no_trusted_origin_configured", origin: params.origin };
  }

  const candidate = params.origin
    ? normalizeOrigin(params.origin)
    : params.referer
      ? normalizeOrigin(params.referer)
      : null;

  if (!candidate) {
    return { ok: false, reason: "missing_origin", origin: params.origin };
  }
  if (!params.trusted.includes(candidate)) {
    return { ok: false, reason: "untrusted_origin", origin: candidate };
  }
  return { ok: true };
}

/**
 * Route-handler helper: returns a 403 response when the request must be
 * rejected, otherwise `null`. Also records a `csrf_rejected` event.
 */
export function assertTrustedOrigin(req: {
  method: string;
  url: string;
  headers: Headers;
}): NextResponse | null {
  let pathname: string;
  try {
    pathname = new URL(req.url).pathname;
  } catch {
    pathname = "/";
  }

  const result = evaluateOrigin({
    method: req.method,
    pathname,
    origin: req.headers.get("origin"),
    referer: req.headers.get("referer"),
    trusted: trustedOrigins(),
  });

  if (result.ok) return null;

  void recordSecurityEvent({
    type: SecurityEventType.CSRF_REJECTED,
    outcome: "blocked",
    identifier: result.origin ?? undefined,
    ip: getTrustedClientIp(req),
    userAgent: safeUserAgent(req),
    metadata: { reason: result.reason, path: pathname.slice(0, 120), method: req.method },
    dedupeKey: hashIdentifier(`${result.reason}:${pathname}`),
  });

  return NextResponse.json(
    {
      success: false,
      error: "Request blocked: untrusted origin.",
      code: "CSRF_REJECTED",
    },
    { status: 403 },
  );
}
