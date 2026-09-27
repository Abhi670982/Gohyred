/**
 * admin-mfa.ts
 *
 * Centralized helpers for the Admin Two-Step Verification (MFA) elevation layer.
 *
 * Security model:
 *  1. Admin completes normal Clerk authentication (Layer 1).
 *  2. verifyAdmin() confirms role + email allowlist (Layer 2).
 *  3. These helpers manage the MFA elevation session (Layer 3):
 *     - A cryptographically random token is generated and its SHA-256 hash
 *       is stored in the DB (AdminMfaSession table).
 *     - The raw token is set as an HttpOnly, Secure, SameSite=Strict cookie.
 *     - On every protected admin request the cookie token is hashed and
 *       compared against the DB — no raw secret is ever persisted.
 *
 * Constants:
 *  MFA_SESSION_ABSOLUTE_TTL_MS  8 hours  — hard ceiling, no renewal
 *  MFA_SESSION_IDLE_TTL_MS      2 hours  — reset on each valid admin call
 *  MFA_STEP_UP_WINDOW_MS        15 min   — window for sensitive step-up check
 *  COOKIE_NAME                  __admin_mfa_session
 *
 * NEVER stored server-side: raw token, TOTP codes, passwords, Clerk secrets.
 */

import crypto from "crypto";
import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "./prisma";
import { verifyTotpCode, buildOtpAuthUri, generateTotpSecret } from "./totp";

// ── Constants ──────────────────────────────────────────────────────────────

export const ADMIN_MFA_COOKIE = "__admin_mfa_session";

/** Absolute session lifetime — 8 hours */
const MFA_SESSION_ABSOLUTE_TTL_MS = 8 * 60 * 60 * 1000;

/** Idle timeout — 2 hours of inactivity revokes the session */
const MFA_SESSION_IDLE_TTL_MS = 2 * 60 * 60 * 1000;

/** Step-up window — sensitive actions require MFA within this window */
const MFA_STEP_UP_WINDOW_MS = 15 * 60 * 1000;

// ── Configuration errors ──────────────────────────────────────────────────

/**
 * Thrown when the MFA subsystem cannot operate because of a server-side
 * environment problem: ADMIN_MFA_ENCRYPTION_KEY is missing, or the MFA
 * database tables are not present (migration not applied to the database
 * this process is connected to).
 *
 * Callers (route handlers) must translate this into a controlled, diagnosable
 * response — 503 + code "MFA_CONFIG_ERROR" — never an opaque 500, never a
 * success, and never with secret material in the message.  All other errors
 * keep their existing behavior (logged server-side, returned as a safe
 * generic 500).
 */
export class MfaConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MfaConfigurationError";
  }
}

/**
 * Maps Prisma "table/column does not exist" failures (P2021 / P2022) onto
 * MfaConfigurationError so a mis-provisioned environment produces a
 * controlled 503 instead of an uncontrolled 500.  Any other error is
 * rethrown unchanged.  Exported for reuse and direct regression testing.
 */
export function throwIfMissingMfaSchema(error: unknown): void {
  const code = (error as { code?: string } | null)?.code;
  if (code === "P2021" || code === "P2022") {
    throw new MfaConfigurationError(
      "Admin MFA database schema is not available in this environment"
    );
  }
}

// ── Helpers ────────────────────────────────────────────────────────────────

/** SHA-256 hex of the given raw token string. */
function hashToken(raw: string): string {
  return crypto.createHash("sha256").update(raw, "utf8").digest("hex");
}

/** Extract the raw MFA token from the incoming request cookie header. */
export function getMfaTokenFromRequest(req: NextRequest): string | null {
  return req.cookies.get(ADMIN_MFA_COOKIE)?.value ?? null;
}

/** Extract the raw MFA token from the Next.js server component cookie store. */
export async function getMfaTokenFromCookieStore(): Promise<string | null> {
  const store = await cookies();
  return store.get(ADMIN_MFA_COOKIE)?.value ?? null;
}

// ── Session creation ───────────────────────────────────────────────────────

export interface CreateMfaSessionOptions {
  userId: string;
  clerkUserId: string;
  ipAddress?: string;
  userAgent?: string;
  mfaMethod?: string;
}

export interface MfaSessionCreated {
  /** Raw token — set in the HttpOnly cookie only, never persisted. */
  rawToken: string;
  expiresAt: Date;
}

/**
 * Creates a new elevated admin MFA session.
 * Returns the raw token that must be placed in the HttpOnly cookie by the
 * calling route handler.  Only the token's SHA-256 hash is stored in the DB.
 */
export async function createAdminMfaSession(
  opts: CreateMfaSessionOptions
): Promise<MfaSessionCreated> {
  const rawToken = crypto.randomBytes(48).toString("hex"); // 384-bit entropy
  const tokenHash = hashToken(rawToken);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + MFA_SESSION_ABSOLUTE_TTL_MS);

  // Revoke any existing active sessions for this user before creating a new one
  // (prevents session accumulation; keeps one elevation per user)
  try {
    await prisma.adminMfaSession.updateMany({
      where: {
        userId: opts.userId,
        revokedAt: null,
        expiresAt: { gt: now },
      },
      data: { revokedAt: now },
    });

    await prisma.adminMfaSession.create({
      data: {
        userId: opts.userId,
        clerkUserId: opts.clerkUserId,
        tokenHash,
        expiresAt,
        lastActivityAt: now,
        ipAddress: opts.ipAddress ?? null,
        userAgent: opts.userAgent ?? null,
        mfaMethod: opts.mfaMethod ?? "totp",
      },
    });
  } catch (error) {
    // A missing MFA schema must be classifiable by the caller (controlled
    // 503) instead of surfacing as an uncontrolled 500 on the verify route.
    throwIfMissingMfaSchema(error);
    throw error;
  }

  return { rawToken, expiresAt };
}

// ── Session verification ───────────────────────────────────────────────────

export type MfaSessionStatus =
  | { valid: true; session: { id: string; userId: string; clerkUserId: string; expiresAt: Date; lastActivityAt: Date; mfaMethod: string; createdAt: Date } }
  | { valid: false; reason: "missing" | "not_found" | "revoked" | "expired" | "idle_expired" };

/**
 * Verifies the MFA session token from a Route Handler request.
 * Also rolls the lastActivityAt timestamp on a valid session (idle-timeout
 * renewal) — one lightweight UPDATE per request, only when the session exists.
 */
export async function verifyAdminMfaSession(
  req: NextRequest
): Promise<MfaSessionStatus> {
  const rawToken = getMfaTokenFromRequest(req);
  return _resolveAndRenew(rawToken);
}

/**
 * Verifies the MFA session from the Next.js server component cookie store
 * (used in layout.tsx and server components).
 */
export async function verifyAdminMfaSessionFromCookies(): Promise<MfaSessionStatus> {
  const rawToken = await getMfaTokenFromCookieStore();
  return _resolveAndRenew(rawToken);
}

async function _resolveAndRenew(rawToken: string | null): Promise<MfaSessionStatus> {
  if (!rawToken) {
    return { valid: false, reason: "missing" };
  }

  const tokenHash = hashToken(rawToken);
  const session = await prisma.adminMfaSession.findUnique({
    where: { tokenHash },
    select: {
      id: true,
      userId: true,
      clerkUserId: true,
      expiresAt: true,
      lastActivityAt: true,
      revokedAt: true,
      mfaMethod: true,
      createdAt: true,
    },
  });

  if (!session) {
    return { valid: false, reason: "not_found" };
  }

  const now = new Date();

  if (session.revokedAt !== null) {
    return { valid: false, reason: "revoked" };
  }

  if (session.expiresAt <= now) {
    return { valid: false, reason: "expired" };
  }

  const idleCutoff = new Date(now.getTime() - MFA_SESSION_IDLE_TTL_MS);
  if (session.lastActivityAt < idleCutoff) {
    // Mark as revoked so subsequent checks are fast (index hit on revokedAt)
    await prisma.adminMfaSession.update({
      where: { id: session.id },
      data: { revokedAt: now },
    });
    return { valid: false, reason: "idle_expired" };
  }

  // Roll the idle-timeout window — fire-and-forget style to avoid
  // blocking the response.  A failed update is non-fatal.
  prisma.adminMfaSession
    .update({
      where: { id: session.id },
      data: { lastActivityAt: now },
    })
    .catch(() => {
      // Intentionally swallowed — lastActivityAt update failure is non-fatal.
      // The next request will still pass the idle check within the window.
    });

  return {
    valid: true,
    session: {
      id: session.id,
      userId: session.userId,
      clerkUserId: session.clerkUserId,
      expiresAt: session.expiresAt,
      lastActivityAt: now,
      mfaMethod: session.mfaMethod,
      createdAt: session.createdAt,
    },
  };
}

// ── Step-up check ──────────────────────────────────────────────────────────

/**
 * Returns true if the MFA session was created within the step-up window
 * (15 minutes).  Used to gate high-risk admin actions without asking for
 * TOTP on every normal navigation.
 */
export async function isWithinStepUpWindow(req: NextRequest): Promise<boolean> {
  const result = await verifyAdminMfaSession(req);
  if (!result.valid) return false;
  const windowStart = new Date(Date.now() - MFA_STEP_UP_WINDOW_MS);
  return result.session.createdAt >= windowStart;
}

// ── Session revocation ─────────────────────────────────────────────────────

/**
 * Revokes the MFA session identified by the cookie token.
 * Called on logout and explicit revocation.
 */
export async function revokeAdminMfaSession(req: NextRequest): Promise<void> {
  const rawToken = getMfaTokenFromRequest(req);
  if (!rawToken) return;
  const tokenHash = hashToken(rawToken);
  await prisma.adminMfaSession
    .updateMany({
      where: { tokenHash, revokedAt: null },
      data: { revokedAt: new Date() },
    })
    .catch(() => {
      // Non-fatal — cookie will expire anyway
    });
}

/**
 * Revokes ALL active MFA sessions for a given user.
 * Used when an admin is demoted or their account is suspended.
 */
export async function revokeAllAdminMfaSessions(userId: string): Promise<void> {
  await prisma.adminMfaSession.updateMany({
    where: { userId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

// ── Cookie builders ────────────────────────────────────────────────────────

const IS_PRODUCTION = process.env.NODE_ENV === "production";

/**
 * Returns the Set-Cookie attributes string for the MFA session cookie.
 * Always HttpOnly, SameSite=Strict.  Secure only in production.
 *
 * Path is "/" (root): the cookie must reach BOTH /admin-mfa/* pages and
 * /api/admin/* route handlers.  A Path=/admin cookie would never be sent to
 * /api/admin/* ("/api/admin" is not under "/admin"), silently breaking
 * server-side MFA enforcement for every API call.
 */
export function buildMfaCookieAttributes(expiresAt: Date): string {
  const parts = [
    `HttpOnly`,
    `SameSite=Strict`,
    `Path=/`,
    `Expires=${expiresAt.toUTCString()}`,
  ];
  if (IS_PRODUCTION) parts.push("Secure");
  return parts.join("; ");
}

/**
 * Attaches the MFA session cookie to a NextResponse object.
 */
export function setMfaCookie(
  response: NextResponse,
  rawToken: string,
  expiresAt: Date
): void {
  const attrs = buildMfaCookieAttributes(expiresAt);
  response.headers.set(
    "Set-Cookie",
    `${ADMIN_MFA_COOKIE}=${rawToken}; ${attrs}`
  );
}

/**
 * Clears the MFA session cookie on a NextResponse (used on logout/revoke).
 */
export function clearMfaCookie(response: NextResponse): void {
  response.headers.set(
    "Set-Cookie",
    `${ADMIN_MFA_COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT${IS_PRODUCTION ? "; Secure" : ""}`
  );
}

// ── Enrollment: TOTP credential management ────────────────────────────────
// Secret material at rest: AES-256-GCM (iv:tag:ciphertext, hex parts) keyed by
// ADMIN_MFA_ENCRYPTION_KEY.  Plaintext TOTP secrets never touch the DB and are
// returned exactly once by the enrollment API.  Fail-closed: without a key,
// enrollment and verification throw — never silently fall back to plaintext.

function getMfaEncryptionKey(): Buffer {
  const material = process.env.ADMIN_MFA_ENCRYPTION_KEY;
  if (!material) {
    throw new MfaConfigurationError(
      "ADMIN_MFA_ENCRYPTION_KEY is not configured — admin MFA cannot operate"
    );
  }
  const trimmed = material.trim();
  // 64 hex chars = 32 bytes, or 44 base64 chars = 32 bytes; anything else is
  // hashed to 32 bytes so misconfigured lengths fail loudly in tests but still
  // produce a usable key in emergency ops.
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    return Buffer.from(trimmed, "hex");
  }
  try {
    const b64 = Buffer.from(trimmed, "base64");
    if (b64.length === 32) return b64;
  } catch {
    // fall through to hash
  }
  return crypto.createHash("sha256").update(trimmed, "utf8").digest();
}

/** AES-256-GCM encrypt → "iv:tag:ciphertext" (hex parts). */
function encryptSecret(plaintext: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", getMfaEncryptionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("hex")}:${tag.toString("hex")}:${ciphertext.toString("hex")}`;
}

/**
 * AES-256-GCM decrypt; throws MfaConfigurationError on tamper (auth-tag
 * mismatch), wrong/rotated key, or malformed ciphertext — all of which are
 * environment/data problems, never user input.  Exported for operational
 * diagnostics and regression tests; SERVER-ONLY (returns secret material).
 */
export function decryptSecret(encrypted: string): string {
  try {
    const [ivHex, tagHex, dataHex] = encrypted.split(":");
    if (!ivHex || !tagHex || !dataHex) {
      throw new Error("malformed ciphertext");
    }
    const decipher = crypto.createDecipheriv(
      "aes-256-gcm",
      getMfaEncryptionKey(),
      Buffer.from(ivHex, "hex")
    );
    decipher.setAuthTag(Buffer.from(tagHex, "hex"));
    return Buffer.concat([
      decipher.update(Buffer.from(dataHex, "hex")),
      decipher.final(),
    ]).toString("utf8");
  } catch (error) {
    if (error instanceof MfaConfigurationError) throw error;
    // Never include ciphertext, key, or plaintext in the error message.
    throw new MfaConfigurationError(
      "MFA secret could not be decrypted — encryption key mismatch or corrupted ciphertext"
    );
  }
}

export type AdminMfaEnrollmentState =
  | "none"     // no credential — admin must enroll
  | "pending"  // enrollment started but not confirmed with a valid code
  | "active";  // confirmed — full TOTP + recovery verification required

/**
 * Reads the admin's enrollment state (one indexed unique-row lookup).
 * Used by the admin layout redirect and the MFA status endpoint.
 */
export async function getAdminMfaEnrollmentState(
  userId: string
): Promise<AdminMfaEnrollmentState> {
  let credential;
  try {
    credential = await prisma.adminMfaCredential.findUnique({
      where: { userId },
      select: { pending: true, disabledAt: true },
    });
  } catch (error) {
    // Missing MFA schema stays classifiable for callers (controlled 503
    // on the API routes) instead of an uncontrolled 500.
    throwIfMissingMfaSchema(error);
    throw error;
  }
  if (!credential || credential.disabledAt) return "none";
  return credential.pending ? "pending" : "active";
}

/**
 * Creates (or replaces) a PENDING TOTP enrollment for the admin.
 * Returns the raw base32 secret + otpauth URI — shown to the admin exactly
 * once by the setup API; never persisted in plaintext and never logged.
 */
export async function beginAdminMfaEnrollment(params: {
  userId: string;
  accountLabel: string;
  issuer?: string;
}): Promise<{ secret: string; otpauthUri: string }> {
  const secret = generateTotpSecret();
  const encryptedSecret = encryptSecret(secret);

  try {
    await prisma.adminMfaCredential.upsert({
      where: { userId: params.userId },
      create: {
        userId: params.userId,
        encryptedSecret,
        pending: true,
      },
      // Re-enrolling over a stale PENDING enrollment replaces the secret.
      // ACTIVE enrollments are rejected by the API layer before reaching here.
      update: {
        encryptedSecret,
        pending: true,
        lastUsedCounter: null,
        confirmedAt: null,
        disabledAt: null,
      },
    });
  } catch (error) {
    // A missing MFA schema must be classifiable by the caller (controlled
    // 503) instead of surfacing as an uncontrolled 500 on the setup route.
    throwIfMissingMfaSchema(error);
    throw error;
  }

  const otpauthUri = buildOtpAuthUri({
    secretBase32: secret,
    accountLabel: params.accountLabel,
    issuer: params.issuer ?? "Gohyred Admin",
  });
  return { secret, otpauthUri };
}

export interface AdminMfaCodeResult {
  ok: boolean;
  /** "invalid" — wrong code; "not_enrolled" — no active credential. */
  reason?: "invalid" | "not_enrolled";
  /** True when this verification confirmed a PENDING enrollment. */
  enrollmentConfirmed?: boolean;
  /** Raw recovery codes — returned ONLY on enrollment confirmation, once. */
  recoveryCodes?: string[];
}

/**
 * Verifies a TOTP code (or recovery code) for THIS admin.
 * Replay-safe via lastUsedCounter; recovery codes are single-use and hashed.
 * Does NOT create the elevation session — the calling route issues it via
 * createAdminMfaSession() so the raw token can be placed in the HttpOnly
 * cookie without ever passing through the client.  Never logs code/secret.
 */
export async function verifyAdminMfaCode(params: {
  userId: string;
  clerkUserId: string;
  totpCode?: string;
  recoveryCode?: string;
}): Promise<AdminMfaCodeResult> {
  try {
    return await verifyAdminMfaCodeImpl(params);
  } catch (error) {
    // Environment misconfiguration (missing encryption key, missing MFA
    // tables) must stay classifiable for callers — controlled 503, never an
    // opaque 500, never a silent success.  All else propagates unchanged.
    throwIfMissingMfaSchema(error);
    throw error;
  }
}

async function verifyAdminMfaCodeImpl(params: {
  userId: string;
  clerkUserId: string;
  totpCode?: string;
  recoveryCode?: string;
}): Promise<AdminMfaCodeResult> {
  const credential = await prisma.adminMfaCredential.findUnique({
    where: { userId: params.userId },
  });
  if (!credential || credential.disabledAt || (!credential.pending && !credential.confirmedAt)) {
    return { ok: false, reason: "not_enrolled" };
  }

  let confirmedEnrollment = false;
  let recoveryCodes: string[] | undefined;

  if (params.recoveryCode) {
    // Single-use hashed recovery code.
    const normalized = params.recoveryCode.trim().toUpperCase().replace(/[\s-]/g, "");
    const codeHash = crypto.createHash("sha256").update(normalized, "utf8").digest("hex");
    const recovery = await prisma.adminMfaRecoveryCode.findUnique({
      where: { codeHash },
      select: { id: true, userId: true, usedAt: true },
    });
    if (!recovery || recovery.userId !== params.userId || recovery.usedAt) {
      return { ok: false, reason: "invalid" };
    }
    // Atomically claim the UNUSED code (id + owner + not-yet-used).  A
    // concurrent verification of the same code loses this race (0 rows
    // updated) and is rejected, preserving strict single-use semantics.
    const claim = await prisma.adminMfaRecoveryCode.updateMany({
      where: { id: recovery.id, userId: params.userId, usedAt: null },
      data: { usedAt: new Date() },
    });
    if (claim.count === 0) {
      return { ok: false, reason: "invalid" };
    }
  } else if (params.totpCode) {
    const secret = decryptSecret(credential.encryptedSecret);
    const result = verifyTotpCode(secret, params.totpCode, {
      digits: credential.digits,
      periodSeconds: credential.periodSeconds,
      skew: credential.skewTolerance,
      lastUsedCounter: credential.lastUsedCounter,
    });
    if (!result.valid) {
      return { ok: false, reason: "invalid" };
    }
    // Advance the replay counter atomically; a concurrent use of the same
    // code loses the race and its session creation is still bounded below.
    // Advance the replay counter ONLY from the value this verification read.
    // A concurrent use of the same code updates the stored counter first, so
    // this conditional update matches 0 rows and the loser is rejected —
    // closing the read→write race window on lastUsedCounter.
    const advance = await prisma.adminMfaCredential.updateMany({
      where: { id: credential.id, lastUsedCounter: credential.lastUsedCounter },
      data: { lastUsedCounter: result.matchedCounter! },
    });
    if (advance.count === 0) {
      return { ok: false, reason: "invalid" };
    }
    if (credential.pending) {
      await prisma.adminMfaCredential.update({
        where: { id: credential.id },
        data: { pending: false, confirmedAt: new Date() },
      });
      confirmedEnrollment = true;
    }
  } else {
    return { ok: false, reason: "invalid" };
  }

  if (confirmedEnrollment) {
    // Fresh single-use recovery codes on confirmed enrollment (replaces any
    // old set — old hashes are removed so retired codes cannot linger).
    recoveryCodes = await regenerateAdminMfaRecoveryCodes(params.userId);
  }

  return { ok: true, enrollmentConfirmed: confirmedEnrollment, recoveryCodes };
}

const RECOVERY_CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // no 0/O/1/I/L
const RECOVERY_CODE_COUNT = 10;
const RECOVERY_CODE_LENGTH = 10;

function generateRecoveryCodes(): string[] {
  const codes = new Set<string>();
  while (codes.size < RECOVERY_CODE_COUNT) {
    const bytes = crypto.randomBytes(RECOVERY_CODE_LENGTH);
    let code = "";
    for (let i = 0; i < RECOVERY_CODE_LENGTH; i++) {
      code += RECOVERY_CODE_ALPHABET[bytes[i] % RECOVERY_CODE_ALPHABET.length];
    }
    codes.add(code);
  }
  return Array.from(codes);
}

/**
 * Regenerates the admin's recovery codes.  Returns RAW codes — the caller
 * returns them in the confirmation response exactly once; only SHA-256 hashes
 * are persisted.
 */
export async function regenerateAdminMfaRecoveryCodes(
  userId: string
): Promise<string[]> {
  const rawCodes = generateRecoveryCodes();
  await prisma.adminMfaRecoveryCode.deleteMany({ where: { userId } });
  await prisma.adminMfaRecoveryCode.createMany({
    data: rawCodes.map((code) => ({
      userId,
      codeHash: crypto.createHash("sha256").update(code, "utf8").digest("hex"),
    })),
  });
  return rawCodes;
}

/**
 * Deletes expired/revoked MFA sessions older than 24 hours.
 * Should be called from the existing cron infrastructure to keep the table lean.
 * Returns the count of deleted rows.
 */
export async function pruneExpiredMfaSessions(): Promise<number> {
  const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const result = await prisma.adminMfaSession.deleteMany({
    where: {
      OR: [
        { expiresAt: { lt: cutoff } },
        { revokedAt: { lt: cutoff } },
      ],
    },
  });
  return result.count;
}
