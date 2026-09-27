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
 * Coarse, non-sensitive classification of a configuration fault.  Safe to
 * return to a caller that has already passed Layer-2 admin authorization: it
 * names *which* environment variable or migration is wrong, and never carries
 * key, secret, ciphertext or code material.
 */
export type MfaConfigurationProblem =
  | "ENCRYPTION_KEY_MISSING"
  | "ENCRYPTION_KEY_MALFORMED"
  | "ENCRYPTION_KEY_MISMATCH"
  | "SECRET_CIPHERTEXT_MALFORMED"
  | "SCHEMA_MISSING";

/**
 * Thrown when the MFA subsystem cannot operate because of a server-side
 * environment problem: ADMIN_MFA_ENCRYPTION_KEY is missing or does not match
 * the key the enrollment was encrypted with, or the MFA database tables are
 * not present (migration not applied to the database this process is
 * connected to).
 *
 * Callers (route handlers) must translate this into a controlled, diagnosable
 * response — 503 + code "MFA_CONFIG_ERROR" — never an opaque 500, never a
 * success, and never with secret material in the message.  All other errors
 * keep their existing behavior (logged server-side, returned as a safe
 * generic 500).
 */
export class MfaConfigurationError extends Error {
  /** Non-sensitive discriminator — safe to surface to an authorized admin. */
  readonly problem: MfaConfigurationProblem;

  constructor(message: string, problem: MfaConfigurationProblem) {
    super(message);
    this.name = "MfaConfigurationError";
    this.problem = problem;
  }
}

/**
 * Postgres SQLSTATEs for "relation does not exist" (42P01) and "column does
 * not exist" (42703).  With a driver adapter (@prisma/adapter-pg) a missing
 * table can surface as the raw driver error carrying only the SQLSTATE,
 * without a Prisma error code — which previously escaped as an opaque 500
 * instead of the controlled 503.
 */
const PG_UNDEFINED_TABLE = "42P01";
const PG_UNDEFINED_COLUMN = "42703";

/**
 * Maps "table/column does not exist" failures onto MfaConfigurationError so a
 * mis-provisioned environment produces a controlled 503 instead of an
 * uncontrolled 500.  Recognizes both Prisma error codes (P2021 / P2022) and
 * raw Postgres SQLSTATEs (42P01 / 42703).  Any other error is rethrown
 * unchanged.  Exported for reuse and direct regression testing.
 */
export function throwIfMissingMfaSchema(error: unknown): void {
  const code = (error as { code?: string } | null)?.code;
  if (code === "P2021" || code === "P2022" || code === PG_UNDEFINED_TABLE || code === PG_UNDEFINED_COLUMN) {
    throw new MfaConfigurationError(
      "Admin MFA database schema is not available in this environment",
      "SCHEMA_MISSING"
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

/** Recognized on-the-wire encodings for ADMIN_MFA_ENCRYPTION_KEY. */
export type MfaKeyFormat = "hex64" | "base64_32";

/**
 * Parsed view of the configured key.  Carries only non-secret metadata.
 */
export interface MfaKeyDescriptor {
  key: Buffer;
  format: MfaKeyFormat;
  /** Byte length of the derived key.  Always 32 for a valid key. */
  decodedLength: number;
}

/**
 * Strictly parses ADMIN_MFA_ENCRYPTION_KEY into a 32-byte AES-256 key.
 *
 * Accepted formats (exactly two, both unambiguous):
 *   - 64 hexadecimal characters      -> 32 bytes   (openssl rand -hex 32)
 *   - base64 decoding to 32 bytes    -> 32 bytes   (44 chars, padded or not)
 *
 * Anything else is rejected as ENCRYPTION_KEY_MALFORMED.
 *
 * WHY THIS IS STRICT — this is a security fix, not a preference.
 * The previous implementation ended with an unconditional
 * `sha256(trimmed)` fallback.  That silently turned *any* string into a
 * plausible-looking 32-byte AES key, so a value pasted with surrounding
 * quotes, with the `ADMIN_MFA_ENCRYPTION_KEY=` prefix, with a stray
 * character, or of any unexpected length produced NO error at all.  Decryption
 * then failed later at the GCM auth tag and was reported as
 * ENCRYPTION_KEY_MISMATCH — indistinguishable from a genuinely rotated key.
 *
 * That is exactly the failure signature that made this undiagnosable: an
 * operator adds the variable to the deployment, redeploys, and the request
 * still returns 503 with no indication that the value was never a usable key.
 * Rejecting malformed material makes the fault loud and, critically, keeps
 * "this environment has a broken value" separable from "this environment has
 * a different key" — the two cases that need opposite operator actions.
 *
 * Fail-closed is preserved: an unusable key still throws, and the caller still
 * returns a controlled 503.  Nothing here weakens verification, and no key is
 * ever generated, logged, or included in an error message.
 */
export function parseMfaEncryptionKey(material: string | undefined): MfaKeyDescriptor {
  if (!material || !material.trim()) {
    throw new MfaConfigurationError(
      "ADMIN_MFA_ENCRYPTION_KEY is not configured — admin MFA cannot operate",
      "ENCRYPTION_KEY_MISSING"
    );
  }
  const trimmed = material.trim();

  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    const key = Buffer.from(trimmed, "hex");
    return { key, format: "hex64", decodedLength: key.length };
  }

  // Guard the base64 attempt with an explicit alphabet check.  Buffer.from(..,
  // "base64") is lenient and silently skips characters it does not recognise,
  // so without this guard a value like "ADMIN_MFA_ENCRYPTION_KEY=abc.." or a
  // quoted paste would decode to *some* byte length and be accepted.
  if (/^[A-Za-z0-9+/]+={0,2}$/.test(trimmed)) {
    const key = Buffer.from(trimmed, "base64");
    if (key.length === 32) {
      return { key, format: "base64_32", decodedLength: key.length };
    }
  }

  throw new MfaConfigurationError(
    "ADMIN_MFA_ENCRYPTION_KEY is present but is not a supported key format " +
      "(expected 64 hex characters, or base64 decoding to 32 bytes)",
    "ENCRYPTION_KEY_MALFORMED"
  );
}

function getMfaEncryptionKey(): Buffer {
  return parseMfaEncryptionKey(process.env.ADMIN_MFA_ENCRYPTION_KEY).key;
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
 * environment/data problems, never user input.  The two cases are reported
 * separately ("ENCRYPTION_KEY_MISMATCH" vs "SECRET_CIPHERTEXT_MALFORMED") so
 * an operator can tell "this environment has the wrong key" apart from "this
 * row is corrupt" without any secret material being exposed.
 * Exported for operational diagnostics and regression tests; SERVER-ONLY
 * (returns secret material).
 */
export function decryptSecret(encrypted: string): string {
  const parts = typeof encrypted === "string" ? encrypted.split(":") : [];
  const [ivHex, tagHex, dataHex] = parts;
  if (parts.length !== 3 || !ivHex || !tagHex || !dataHex) {
    // Shape failure is decided before any crypto so a malformed row is never
    // misreported as a key problem.
    throw new MfaConfigurationError(
      "Stored MFA secret is not in the expected encrypted format",
      "SECRET_CIPHERTEXT_MALFORMED"
    );
  }
  try {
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
      "MFA secret could not be decrypted — encryption key mismatch or corrupted ciphertext",
      "ENCRYPTION_KEY_MISMATCH"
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

export interface MfaConfigurationDiagnostics {
  /** True when ADMIN_MFA_ENCRYPTION_KEY is present and non-empty. */
  encryptionKeyConfigured: boolean;
  /**
   * SHA-256 of the derived key, first 12 hex chars.  This is a *verification
   * id*, not the key: a truncated hash of a 256-bit random value cannot be
   * inverted, and it is the only safe way to confirm two environments are
   * using the same key (e.g. local .env vs the deployed runtime).
   * Null when no key is configured.
   */
  encryptionKeyFingerprint: string | null;
  /**
   * Encoding the runtime key was accepted in, or null when the variable is
   * absent / unparseable.  Lets an operator confirm the value in the hosting
   * dashboard was entered in a format this code actually supports — the single
   * most common silent cause of a persistent 503.
   */
  encryptionKeyFormat: MfaKeyFormat | null;
  /**
   * Byte length of the parsed key (32 when valid).  Non-secret: it reports the
   * size of the decoded buffer, never its contents.
   */
  encryptionKeyDecodedLength: number | null;
  /** True when the admin_mfa_* tables answer a query in this environment. */
  schemaAvailable: boolean;
  /**
   * True/False when a stored secret exists and could/could not be decrypted
   * with the runtime key; null when this admin has no enrollment yet.
   * Never returns the secret itself.
   */
  enrollmentDecryptable: boolean | null;
  enrollmentState: AdminMfaEnrollmentState;
  /** Non-sensitive fault discriminator, or null when healthy. */
  problem: MfaConfigurationProblem | null;
}

/**
 * Read-only health report for the MFA subsystem *in the environment that is
 * actually serving the request*.
 *
 * This exists because the two production failure modes are indistinguishable
 * from the outside: a missing/wrong ADMIN_MFA_ENCRYPTION_KEY and an
 * un-migrated database both surface as a bare 503.  Without this, an operator
 * can only guess which environment variable or migration to fix.
 *
 * NEVER returns key material, secret material, ciphertext or codes — only
 * booleans, a non-invertible key fingerprint, and the admin's own enrollment
 * state.  Requires Layer-2 admin authorization at the route layer.
 */
export async function getMfaConfigurationDiagnostics(
  userId: string
): Promise<MfaConfigurationDiagnostics> {
  const material = process.env.ADMIN_MFA_ENCRYPTION_KEY;
  const keyConfigured = Boolean(material && material.trim());

  // Never let key inspection throw out of a diagnostic endpoint: a malformed
  // value must be REPORTED as a problem, not turn the status route into a 500.
  let keyFingerprint: string | null = null;
  let keyFormat: MfaKeyFormat | null = null;
  let keyDecodedLength: number | null = null;
  let keyProblem: MfaConfigurationProblem | null = null;
  if (keyConfigured) {
    try {
      const parsed = parseMfaEncryptionKey(material);
      keyFingerprint = crypto
        .createHash("sha256")
        .update(parsed.key)
        .digest("hex")
        .slice(0, 12);
      keyFormat = parsed.format;
      keyDecodedLength = parsed.decodedLength;
    } catch (error) {
      keyProblem =
        error instanceof MfaConfigurationError
          ? error.problem
          : "ENCRYPTION_KEY_MALFORMED";
    }
  }

  let schemaAvailable = true;
  let credential: {
    encryptedSecret: string;
    pending: boolean;
    confirmedAt: Date | null;
    disabledAt: Date | null;
  } | null = null;

  try {
    credential = await prisma.adminMfaCredential.findUnique({
      where: { userId },
      select: {
        encryptedSecret: true,
        pending: true,
        confirmedAt: true,
        disabledAt: true,
      },
    });
  } catch (error) {
    schemaAvailable = false;
    void error;
  }

  const enrollmentState: AdminMfaEnrollmentState = !credential
    ? "none"
    : credential.disabledAt
      ? "none"
      : credential.pending
        ? "pending"
        : "active";

  // Decryptability check — the decisive signal for "this environment cannot
  // read the enrolled secret".  The plaintext is produced and immediately
  // discarded; it is never returned, logged or compared against anything.
  let enrollmentDecryptable: boolean | null = null;
  let problem: MfaConfigurationProblem | null = null;

  if (!schemaAvailable) {
    problem = "SCHEMA_MISSING";
  } else if (!keyConfigured) {
    problem = "ENCRYPTION_KEY_MISSING";
  } else if (keyProblem) {
    problem = keyProblem;
  } else if (credential) {
    try {
      decryptSecret(credential.encryptedSecret);
      enrollmentDecryptable = true;
    } catch (error) {
      enrollmentDecryptable = false;
      problem =
        error instanceof MfaConfigurationError
          ? error.problem
          : "ENCRYPTION_KEY_MISMATCH";
    }
  }

  return {
    encryptionKeyConfigured: keyConfigured,
    encryptionKeyFingerprint: keyFingerprint,
    encryptionKeyFormat: keyFormat,
    encryptionKeyDecodedLength: keyDecodedLength,
    schemaAvailable,
    enrollmentDecryptable,
    enrollmentState,
    problem,
  };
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
