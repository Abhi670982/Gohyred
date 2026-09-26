/**
 * totp.ts
 *
 * Minimal RFC 6238 (TOTP) / RFC 4226 (HOTP) implementation built directly on
 * node:crypto — zero additional dependencies.
 *
 * Parameters used (Google Authenticator compatible defaults):
 *   HMAC-SHA1, 6 digits, 30-second period, ±1 step clock skew.
 *
 * Security notes:
 *  - Secrets are 160-bit (20 random bytes), base32-encoded for provisioning.
 *  - Verification uses constant-time comparison (crypto.timingSafeEqual).
 *  - Callers enforce attempt limits / rate limiting and advance
 *    lastUsedCounter for replay protection (RFC 6238 §5.2).
 *  - Nothing in this module logs secrets or codes.
 */

import crypto from "crypto";

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

/** Base32 (RFC 4648, no padding) encode. */
export function base32Encode(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = "";
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

/** Base32 (RFC 4648, no padding) decode — throws on invalid characters. */
export function base32Decode(input: string): Buffer {
  const clean = input.replace(/=+$/, "").replace(/\s+/g, "").toUpperCase();
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const char of clean) {
    const idx = BASE32_ALPHABET.indexOf(char);
    if (idx === -1) {
      throw new Error("Invalid base32 character");
    }
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

/**
 * Generates a new 160-bit TOTP secret, base32-encoded.
 * Uses crypto.randomBytes (CSPRNG).
 */
export function generateTotpSecret(): string {
  return base32Encode(crypto.randomBytes(20));
}

/** Current Unix time divided by the period — the HOTP counter. */
function timeCounter(periodSeconds: number, atMs?: number): number {
  const nowMs = atMs ?? Date.now();
  return Math.floor(nowMs / 1000 / periodSeconds);
}

/** RFC 4226 HOTP truncation for a given counter. */
function hotp(key: Buffer, counter: number, digits: number): string {
  // 8-byte big-endian counter
  const counterBuf = Buffer.alloc(8);
  counterBuf.writeUInt32BE(Math.floor(counter / 0x100000000), 0);
  counterBuf.writeUInt32BE(counter % 0x100000000, 4);

  const hmac = crypto.createHmac("sha1", key).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);

  return (binary % 10 ** digits).toString().padStart(digits, "0");
}

export interface TotpVerifyResult {
  valid: boolean;
  /** Matched counter when valid — persist it for replay rejection. */
  matchedCounter: number | null;
}

/**
 * Verifies a TOTP code against a base32 secret.
 *
 * Checks the current step and ±skew adjacent steps (bounded clock-skew
 * handling, default ±1 = ±30s). Comparison is constant-time. When
 * `lastUsedCounter` is provided, counters at or below it are rejected so a
 * captured code cannot be replayed within the skew window.
 */
export function verifyTotpCode(
  secretBase32: string,
  code: string,
  opts: { digits?: number; periodSeconds?: number; skew?: number; lastUsedCounter?: number | null; atMs?: number } = {}
): TotpVerifyResult {
  const digits = opts.digits ?? 6;
  const periodSeconds = opts.periodSeconds ?? 30;
  const skew = opts.skew ?? 1;

  // Normalize: strip whitespace, digits only, exact length required.
  const normalized = (code ?? "").replace(/\D+/g, "");
  if (normalized.length !== digits) {
    return { valid: false, matchedCounter: null };
  }

  let key: Buffer;
  try {
    key = base32Decode(secretBase32);
  } catch {
    return { valid: false, matchedCounter: null };
  }
  if (key.length === 0) {
    return { valid: false, matchedCounter: null };
  }

  const current = timeCounter(periodSeconds, opts.atMs);
  const expected = Buffer.from(normalized, "utf8");

  for (let delta = -skew; delta <= skew; delta++) {
    const counter = current + delta;
    if (opts.lastUsedCounter != null && counter <= opts.lastUsedCounter) {
      continue; // replay guard (also rejects past counters)
    }
    const candidate = Buffer.from(hotp(key, counter, digits), "utf8");
    if (expected.length === candidate.length && crypto.timingSafeEqual(expected, candidate)) {
      return { valid: true, matchedCounter: counter };
    }
  }

  return { valid: false, matchedCounter: null };
}

/**
 * Builds the otpauth:// provisioning URI for authenticator apps.
 * Labels are URI-encoded; the issuer appears once (newer format) to keep the
 * entry readable across Google Authenticator / Authy / 1Password.
 */
export function buildOtpAuthUri(params: {
  secretBase32: string;
  accountLabel: string;
  issuer: string;
  digits?: number;
  periodSeconds?: number;
}): string {
  const { secretBase32, accountLabel, issuer } = params;
  const digits = params.digits ?? 6;
  const periodSeconds = params.periodSeconds ?? 30;
  const label = encodeURIComponent(`${issuer}:${accountLabel}`);
  const query = new URLSearchParams({
    secret: secretBase32,
    issuer,
    algorithm: "SHA1",
    digits: String(digits),
    period: String(periodSeconds),
  });
  return `otpauth://totp/${label}?${query.toString()}`;
}
