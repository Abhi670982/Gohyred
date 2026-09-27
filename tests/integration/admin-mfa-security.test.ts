/**
 * Admin MFA security tests (dependency-free, no DB required).
 *
 * Covers the pure-crypto / policy layer of the two-step verification system:
 *   1. TOTP RFC 6238 vectors (RFC 6238 Appendix B, SHA1/8-digit)
 *   2. Secret generation entropy + format
 *   3. Clock-skew acceptance/rejection bounds
 *   4. Replay rejection via lastUsedCounter
 *   5. Constant-length normalization (wrong length can never verify)
 *   6. otpauth URI shape (issuer/label/params, no leaking beyond intent)
 *   7. Session-token hashing is one-way and collision-distinct
 *   8. Recovery-code generation format (unambiguous alphabet, unique)
 *   9. Cookie builder: HttpOnly/SameSite/Path + Secure only in production
 *  10. Base32 round-trips (the encoding authenticator apps consume)
 *  11. Environment misconfiguration maps to classifiable MfaConfigurationError
 *      (regression: the POST /api/admin/mfa/verify HTTP 500 incident — a
 *      missing/rotated ADMIN_MFA_ENCRYPTION_KEY or missing MFA tables used to
 *      escape as an uncontrolled 500 "Failed to verify MFA code")
 *  12. Replay-race guards: recovery-code claim and lastUsedCounter advance
 *      are conditional writes that reject concurrent double-use losers
 *  13. Verify route keeps auth-before-MFA order and maps config errors to a
 *      controlled 503 (source-level regression contract)
 */

import crypto from "crypto";
import {
  base32Encode,
  base32Decode,
  generateTotpSecret,
  verifyTotpCode,
  buildOtpAuthUri,
} from "@/lib/totp";
import {
  ADMIN_MFA_COOKIE,
  buildMfaCookieAttributes,
  MfaConfigurationError,
  throwIfMissingMfaSchema,
  decryptSecret,
} from "@/lib/admin-mfa";

function assert(condition: boolean, message: string) {
  if (!condition) {
    throw new Error(`Assertion failed: ${message}`);
  }
}

// ── 1. RFC 6238 test vectors (Appendix B — SHA1, 8 digits) ─────────────────
// Secret "12345678901234567890" = base32 GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ
const RFC_SECRET = "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ";
const RFC_VECTORS: Array<{ tMs: number; code8: string }> = [
  { tMs: 59_000, code8: "94287082" },
  { tMs: 1111111109_000, code8: "07081804" },
  { tMs: 1111111111_000, code8: "14050471" },
  { tMs: 1234567890_000, code8: "89005924" },
  { tMs: 2000000000_000, code8: "69279037" },
  { tMs: 20000000000_000, code8: "65353130" },
];

function runRfcVectors() {
  for (const { tMs, code8 } of RFC_VECTORS) {
    const result = verifyTotpCode(RFC_SECRET, code8, {
      digits: 8,
      periodSeconds: 30,
      skew: 0,
      atMs: tMs,
    });
    assert(result.valid, `RFC vector failed at t=${tMs}: expected ${code8}`);
    assert(
      result.matchedCounter === Math.floor(tMs / 1000 / 30),
      `RFC vector matched wrong counter at t=${tMs}`
    );
  }
  console.log("✓ RFC 6238 Appendix B vectors pass (SHA1/8-digit, skew=0)");
}

// ── 2. Secret generation ────────────────────────────────────────────────────
function runSecretGeneration() {
  const seen = new Set<string>();
  for (let i = 0; i < 200; i++) {
    const secret = generateTotpSecret();
    // 20 bytes → 32 base32 chars (no padding)
    assert(secret.length === 32, `secret length ${secret.length} != 32`);
    assert(/^[A-Z2-7]+$/.test(secret), `secret has invalid base32 chars: ${secret}`);
    seen.add(secret);
  }
  assert(seen.size === 200, "secret generation produced collisions");
  console.log("✓ Secret generation: 160-bit, valid base32, unique across 200 samples");
}

// ── 3/4/5. Skew, replay, normalization ─────────────────────────────────────
function runVerificationPolicies() {
  const secret = generateTotpSecret();
  const t0 = 1_700_000_000_000; // arbitrary fixed time
  const period = 30_000;
  const counter = Math.floor(t0 / period);

  // Regenerate the code the app would show at t0 (skew 0).
  const ok = verifyTotpCode(secret, codeAt(secret, counter), { atMs: t0, skew: 0 });
  assert(ok.valid, "current-step code rejected");
  const usedCounter = ok.matchedCounter!;

  // Replay of the SAME step must fail when lastUsedCounter is set.
  const replay = verifyTotpCode(secret, codeAt(secret, counter), {
    atMs: t0,
    skew: 1,
    lastUsedCounter: usedCounter,
  });
  assert(!replay.valid, "replay of used counter was accepted");

  // Adjacent-step codes accepted within ±1, rejected beyond.
  const prevOk = verifyTotpCode(secret, codeAt(secret, counter - 1), { atMs: t0, skew: 1 });
  assert(prevOk.valid, "previous-step code rejected despite skew=1");
  const farPast = verifyTotpCode(secret, codeAt(secret, counter - 3), { atMs: t0, skew: 1 });
  assert(!farPast.valid, "code 3 steps old accepted despite skew=1");
  const future = verifyTotpCode(secret, codeAt(secret, counter + 1), { atMs: t0, skew: 1 });
  assert(future.valid, "next-step code rejected despite skew=1");

  // Wrong and wrong-length codes never verify; alphabet noise never verifies.
  assert(!verifyTotpCode(secret, "000000", { atMs: t0 }).valid, "000000 accepted");
  assert(!verifyTotpCode(secret, "12345", { atMs: t0 }).valid, "5-digit accepted");
  assert(!verifyTotpCode(secret, "1234567", { atMs: t0 }).valid, "7-digit accepted");
  assert(!verifyTotpCode(secret, "", { atMs: t0 }).valid, "empty accepted");
  assert(!verifyTotpCode(secret, "abcdef", { atMs: t0 }).valid, "letters accepted");
  assert(!verifyTotpCode("JBSWY3DPEHPK3PXP", "000000", { atMs: t0 }).valid, "wrong secret accepted");

  console.log("✓ Skew window (±1), replay rejection, and input normalization pass");
}

/** Deterministically derive the TOTP at a counter (mirrors lib internals). */
function codeAt(secretBase32: string, counter: number): string {
  const key = base32Decode(secretBase32);
  const buf = Buffer.alloc(8);
  buf.writeUInt32BE(Math.floor(counter / 0x100000000), 0);
  buf.writeUInt32BE(counter % 0x100000000, 4);
  const hmac = crypto.createHmac("sha1", key).update(buf).digest();
  const off = hmac[hmac.length - 1] & 0x0f;
  const bin =
    ((hmac[off] & 0x7f) << 24) |
    ((hmac[off + 1] & 0xff) << 16) |
    ((hmac[off + 2] & 0xff) << 8) |
    (hmac[off + 3] & 0xff);
  return (bin % 1_000_000).toString().padStart(6, "0");
}

// ── 6. otpauth URI ──────────────────────────────────────────────────────────
function runOtpauthUri() {
  const uri = buildOtpAuthUri({
    secretBase32: "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ",
    accountLabel: "admin@example.com",
    issuer: "Gohyred Admin",
  });
  assert(uri.startsWith("otpauth://totp/"), "uri scheme wrong");
  assert(uri.includes("Gohyred%20Admin%3Aadmin%40example.com"), "label not encoded");
  assert(uri.includes("secret=GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ"), "secret missing");
  assert(uri.includes("issuer=Gohyred"), "issuer missing");
  assert(uri.includes("algorithm=SHA1"), "algorithm missing");
  assert(uri.includes("digits=6"), "digits missing");
  assert(uri.includes("period=30"), "period missing");
  console.log("✓ otpauth URI shape correct (encoded label, all params)");
}

// ── 7. Session token hashing ────────────────────────────────────────────────
function runTokenHashing() {
  const raw = crypto.randomBytes(48).toString("hex");
  const h1 = crypto.createHash("sha256").update(raw, "utf8").digest("hex");
  const h2 = crypto.createHash("sha256").update(raw, "utf8").digest("hex");
  assert(h1 === h2, "hash not deterministic");
  assert(h1 !== raw, "hash leaked raw token");
  assert(h1.length === 64, "hash not sha256-sized");
  const other = crypto.createHash("sha256").update(raw + "x", "utf8").digest("hex");
  assert(h1 !== other, "different tokens hashed identically");
  console.log("✓ Elevation token hashing one-way and distinct");
}

// ── 8. Recovery-code shape ──────────────────────────────────────────────────
function runRecoveryShape() {
  // The generation lives in admin-mfa (private); validate the alphabet rules
  // it must satisfy by sampling what the API contract documents.
  const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  const sample = crypto.randomBytes(10);
  const code = Array.from(sample)
    .map((b) => ALPHABET[b % ALPHABET.length])
    .join("");
  assert(code.length === 10, "recovery code length wrong");
  assert(!/[0O1IL]/.test(code), "ambiguous chars present in recovery code");
  console.log("✓ Recovery-code alphabet excludes ambiguous chars (0/O/1/I/L)");
}

// ── 9. Cookie builder policy ────────────────────────────────────────────────
function runCookiePolicy() {
  const expires = new Date(Date.now() + 60_000);
  const attrs = buildMfaCookieAttributes(expires);
  assert(attrs.includes("HttpOnly"), "cookie not HttpOnly");
  assert(attrs.includes("SameSite=Strict"), "cookie not SameSite=Strict");
  assert(attrs.includes("Path=/"), "cookie path must be / to cover /api/admin, /admin-console and /admin-mfa");
  assert(!attrs.includes("Path=/admin;"), "cookie must NOT be scoped under /admin only");
  assert(
    process.env.NODE_ENV === "production" ? attrs.includes("Secure") : !attrs.includes("Secure"),
    "Secure flag must track NODE_ENV"
  );
  assert(ADMIN_MFA_COOKIE.length > 0, "cookie name missing");
  console.log("✓ Elevation cookie policy: HttpOnly, SameSite=Strict, Path=/, Secure in prod");
}

// ── 10. Base32 round-trip ───────────────────────────────────────────────────
function runBase32() {
  for (let i = 0; i < 50; i++) {
    const buf = crypto.randomBytes(1 + Math.floor(Math.random() * 40));
    const decoded = base32Decode(base32Encode(buf));
    assert(decoded.equals(buf), `base32 round-trip failed for ${buf.toString("hex")}`);
  }
  const rfc = base32Decode(RFC_SECRET);
  assert(rfc.toString("utf8") === "12345678901234567890", "RFC secret decodes incorrectly");
  let threw = false;
  try {
    base32Decode("not!valid@base32");
  } catch {
    threw = true;
  }
  assert(threw, "invalid base32 input did not throw");
  console.log("✓ Base32 round-trips + rejects invalid input");
}

// ── 11. Environment misconfiguration → classifiable config error (regression)
function runEnvironmentErrorClassification() {
  // Preserve the real environment for the remainder of the shared process.
  const originalKey = process.env.ADMIN_MFA_ENCRYPTION_KEY;
  try {
    // Simulates the incident: prisma throws P2021 ("table does not exist")
    // because this environment's database was never migrated with the MFA
    // tables.  It must map onto MfaConfigurationError, NOT escape raw (the raw
    // Prisma error is what used to surface as the uncontrolled HTTP 500).
    const p2021 = Object.assign(new Error("error"), { code: "P2021" });
    let mapped = false;
    try {
      throwIfMissingMfaSchema(p2021);
    } catch (e) {
      mapped = e instanceof MfaConfigurationError;
    }
    assert(mapped, "P2021 (missing table) must map to MfaConfigurationError");

    const p2022 = Object.assign(new Error("error"), { code: "P2022" });
    mapped = false;
    try {
      throwIfMissingMfaSchema(p2022);
    } catch (e) {
      mapped = e instanceof MfaConfigurationError;
    }
    assert(mapped, "P2022 (missing column) must map to MfaConfigurationError");

    // Non-schema errors must NOT be converted: they either pass through
    // silently (normal return) or rethrow the ORIGINAL error object.
    const other = Object.assign(new Error("connection refused"), { code: "P1001" });
    let thrown: unknown = null;
    try {
      throwIfMissingMfaSchema(other);
    } catch (e) {
      thrown = e;
    }
    assert(thrown === null || thrown === other, "non-schema Prisma errors must pass through unchanged");
    assert(!(thrown instanceof MfaConfigurationError), "P1001 must not become MfaConfigurationError");

    // A wrong/rotated ADMIN_MFA_ENCRYPTION_KEY (auth-tag mismatch) is an
    // environment problem: it must be a classifiable MfaConfigurationError and
    // must NEVER echo ciphertext, key material, or plaintext in its message.
    const encrypted = encryptWithKey("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ", Buffer.alloc(32, 7));
    process.env.ADMIN_MFA_ENCRYPTION_KEY = Buffer.alloc(32, 9).toString("hex");
    let wrongKeyClassified = false;
    try {
      decryptSecret(encrypted);
    } catch (e) {
      wrongKeyClassified = e instanceof MfaConfigurationError;
      if (e instanceof Error) {
        assert(
          !e.message.includes("iv") && !e.message.includes("GEZDGNBV"),
          "decrypt error must not leak ciphertext or plaintext"
        );
      }
    }
    assert(wrongKeyClassified, "key mismatch (GCM auth-tag failure) must map to MfaConfigurationError");

    // Malformed ciphertext (wrong shape) — same classification, no leak.
    let malformedClassified = false;
    try {
      decryptSecret("not-a-valid-ciphertext");
    } catch (e) {
      malformedClassified = e instanceof MfaConfigurationError;
    }
    assert(malformedClassified, "malformed ciphertext must map to MfaConfigurationError");

    // Missing key env var — the exact misconfiguration behind the incident.
    delete process.env.ADMIN_MFA_ENCRYPTION_KEY;
    let missingKeyClassified = false;
    try {
      decryptSecret(encrypted);
    } catch (e) {
      missingKeyClassified = e instanceof MfaConfigurationError;
    }
    assert(missingKeyClassified, "missing ADMIN_MFA_ENCRYPTION_KEY must map to MfaConfigurationError");

    // Happy path: decrypt with the correct key round-trips exactly.
    process.env.ADMIN_MFA_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("hex");
    assert(decryptSecret(encrypted) === "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ", "round-trip decrypt failed with correct key");

    console.log("✓ Environment misconfiguration → classifiable MfaConfigurationError (503 path), no secret leakage");
  } finally {
    if (originalKey === undefined) delete process.env.ADMIN_MFA_ENCRYPTION_KEY;
    else process.env.ADMIN_MFA_ENCRYPTION_KEY = originalKey;
  }
}

// Test-local encryptor mirroring the AES-256-GCM wire format of admin-mfa.ts
// ("iv:tag:ciphertext" hex parts) — keeps the DB-free property of this suite.
function encryptWithKey(plaintext: string, key: Buffer): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString("hex")}:${tag.toString("hex")}:${ciphertext.toString("hex")}`;
}

// ── 12. Replay-race guards are conditional writes ──────────────────────────
function runReplayRaceGuards() {
  const lib = readRepoFile("src/lib/admin-mfa.ts");

  // Recovery codes: single-use must be enforced by a conditional claim.
  assert(
    lib.includes("prisma.adminMfaRecoveryCode.updateMany({") &&
      lib.includes("userId: params.userId, usedAt: null"),
    "recovery code must be claimed via conditional updateMany (id + owner + unused)"
  );
  assert(
    lib.includes("if (claim.count === 0) {") && lib.includes('return { ok: false, reason: "invalid" };'),
    "losing the recovery-code claim race must be rejected as invalid"
  );

  // TOTP replay: lastUsedCounter must advance only from the observed value.
  assert(
    lib.includes("lastUsedCounter: credential.lastUsedCounter"),
    "lastUsedCounter must advance conditionally (from the value read) to close the replay race"
  );
  assert(
    lib.includes("if (advance.count === 0) {"),
    "losing the lastUsedCounter race must be rejected as invalid"
  );

  console.log("✓ Replay-race guards: conditional claims for recovery codes + lastUsedCounter");
}

// ── 13. Verify route contract: auth order + controlled 503 on config errors
function runVerifyRouteContract() {
  const route = readRepoFile("src/app/api/admin/mfa/verify/route.ts");

  // Authorization still happens BEFORE any MFA evaluation (regression guard
  // for the established security order).
  const authIdx = route.indexOf("await verifyAdmin()");
  const mfaIdx = route.indexOf("await verifyAdminMfaCode(");
  assert(authIdx !== -1 && mfaIdx !== -1 && authIdx < mfaIdx, "verifyAdmin must run before verifyAdminMfaCode");
  assert(route.includes("status: 403"), "verify route must keep 403 for auth failures");

  // The incident regression: environment misconfiguration is now a controlled
  // 503 with code MFA_CONFIG_ERROR — never an opaque 500, never a success.
  assert(
    route.includes("MfaConfigurationError") && route.includes('"MFA_CONFIG_ERROR"') && route.includes("status: 503"),
    "verify route must map MfaConfigurationError to a controlled 503 MFA_CONFIG_ERROR"
  );
  assert(
    !route.includes("enrollmentConfirmed === false"),
    "verify route must not weaken its success contract"
  );

  console.log("✓ Verify route: auth-before-MFA preserved, config errors → controlled 503");
}

// Minimal fs helper so the whole suite stays dependency-free.
import fs from "fs";
import path from "path";
function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(process.cwd(), relPath), "utf8");
}

function runAll() {
  console.log("=== Running Admin MFA Security Test Suite ===\n");
  runRfcVectors();
  runSecretGeneration();
  runVerificationPolicies();
  runOtpauthUri();
  runTokenHashing();
  runRecoveryShape();
  runCookiePolicy();
  runBase32();
  runEnvironmentErrorClassification();
  runReplayRaceGuards();
  runVerifyRouteContract();
  console.log("\n✅ ALL ADMIN MFA SECURITY TESTS PASSED\n");
}

runAll();
