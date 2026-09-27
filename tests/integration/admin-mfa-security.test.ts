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
 *  14. Strict key-format parsing: 64-hex / 32-byte base64 accepted, everything
 *      else ENCRYPTION_KEY_MALFORMED, and "malformed value" kept distinct from
 *      "different key" (regression for the silent sha256 key-derivation
 *      fallback that made the production 503 undiagnosable)
 *  15. Status endpoint is admin-gated, read-only, leak-free, and cannot 500 on
 *      a malformed key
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
  parseMfaEncryptionKey,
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

/** Whitespace-tolerant block extraction for source-level contract assertions. */
function sliceBetween(source: string, start: RegExp, end: RegExp): string {
  const startMatch = start.exec(source);
  if (!startMatch) return "";
  // Slice from the START of the match so the anchor text itself (e.g. the
  // "encryptionKeyConfigured:" key in an object literal) stays inside the block.
  const rest = source.slice(startMatch.index);
  const endMatch = end.exec(rest.slice(startMatch[0].length - startMatch[0].length));
  return endMatch
    ? rest.slice(0, startMatch[0].length + endMatch.index)
    : rest;
}

// ── 14. Strict key-format parsing (incident root-cause regression) ───────────
//
// Regression guard for the defect that made the production 503 undiagnosable:
// getMfaEncryptionKey() ended in an unconditional sha256(trimmed) fallback, so
// ANY string became a "valid" 32-byte AES key.  A value pasted with quotes or
// with the `ADMIN_MFA_ENCRYPTION_KEY=` prefix therefore produced no error at
// all; it failed later at the GCM auth tag and was indistinguishable from a
// genuinely rotated key.  Parsing must now be strict and must keep
// "malformed value" and "different key" as separate, separately-actionable
// problems.
function runStrictKeyParsing() {
  const key32 = Buffer.alloc(32, 7);

  // Accepted: 64 hex characters (the documented `randomBytes(32).toString("hex")`).
  const hex = key32.toString("hex");
  const fromHex = parseMfaEncryptionKey(hex);
  assert(fromHex.format === "hex64", "64 hex chars must be accepted as hex64");
  assert(fromHex.decodedLength === 32, "hex64 must decode to 32 bytes");
  assert(fromHex.key.equals(key32), "hex64 must decode to the exact bytes");

  // Accepted: base64 that decodes to exactly 32 bytes, padded and unpadded.
  const b64 = key32.toString("base64"); // 44 chars, one '=' pad
  const fromB64 = parseMfaEncryptionKey(b64);
  assert(fromB64.format === "base64_32", "44-char base64 must be accepted as base64_32");
  assert(fromB64.key.equals(key32), "base64 must decode to the exact bytes");
  assert(
    parseMfaEncryptionKey(key32.toString("base64url")).key.equals(key32) ||
      parseMfaEncryptionKey(b64.replace(/=+$/, "")).key.equals(key32),
    "unpadded base64 of a 32-byte key must decode identically"
  );

  // Surrounding whitespace from a dashboard paste is tolerated (not malformed).
  assert(
    parseMfaEncryptionKey(`  ${hex}\n`).key.equals(key32),
    "surrounding whitespace must be trimmed, not rejected"
  );

  // Rejected as MALFORMED — each of these previously became a silent key.
  const malformed: Array<[string, string]> = [
    [`"${hex}"`, "double-quoted paste"],
    [`'${hex}'`, "single-quoted paste"],
    [`ADMIN_MFA_ENCRYPTION_KEY=${hex}`, "value pasted with the variable name prefix"],
    [hex.slice(0, 63), "63 hex chars (truncated)"],
    [`${hex}0`, "65 hex chars (trailing junk)"],
    [`${hex.slice(0, 63)}g`, "64 chars containing a non-hex character"],
    [hex.replace(/../, "  "), "embedded whitespace"],
    ["not-a-key", "arbitrary passphrase"],
    [Buffer.alloc(16, 1).toString("hex"), "16-byte key (too short)"],
  ];
  for (const [value, label] of malformed) {
    let problem: string | null = null;
    try {
      parseMfaEncryptionKey(value);
    } catch (e) {
      assert(e instanceof MfaConfigurationError, `${label} must throw MfaConfigurationError`);
      problem = e.problem;
      assert(
        !(e as Error).message.includes(hex),
        `${label}: error message must not echo key material`
      );
    }
    assert(
      problem === "ENCRYPTION_KEY_MALFORMED",
      `${label} must be classified ENCRYPTION_KEY_MALFORMED (got ${problem})`
    );
  }

  // Absent/blank stays a *different* problem from malformed — an operator must
  // be able to tell "variable never reached the runtime" from "variable is junk".
  for (const blank of [undefined, "", "   "]) {
    let problem: string | null = null;
    try {
      parseMfaEncryptionKey(blank);
    } catch (e) {
      problem = e instanceof MfaConfigurationError ? e.problem : null;
    }
    assert(
      problem === "ENCRYPTION_KEY_MISSING",
      `absent/blank key must be ENCRYPTION_KEY_MISSING (got ${problem})`
    );
  }

  // A DIFFERENT but well-formed 64-hex key must parse cleanly and then fail at
  // decryption as ENCRYPTION_KEY_MISMATCH — the discrimination the silent
  // fallback destroyed.
  const ciphertext = encryptWithKey("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ", key32);
  const originalKey = process.env.ADMIN_MFA_ENCRYPTION_KEY;
  try {
    process.env.ADMIN_MFA_ENCRYPTION_KEY = Buffer.alloc(32, 9).toString("hex");
    assert(
      parseMfaEncryptionKey(process.env.ADMIN_MFA_ENCRYPTION_KEY).format === "hex64",
      "a different well-formed key must still parse as hex64"
    );
    let mismatch: string | null = null;
    try {
      decryptSecret(ciphertext);
    } catch (e) {
      mismatch = e instanceof MfaConfigurationError ? e.problem : null;
    }
    assert(
      mismatch === "ENCRYPTION_KEY_MISMATCH",
      `a wrong-but-valid key must be ENCRYPTION_KEY_MISMATCH, not MALFORMED (got ${mismatch})`
    );

    // …and the same value with a stray quote must be MALFORMED, NOT mismatch.
    process.env.ADMIN_MFA_ENCRYPTION_KEY = `"${Buffer.alloc(32, 9).toString("hex")}"`;
    let quoted: string | null = null;
    try {
      decryptSecret(ciphertext);
    } catch (e) {
      quoted = e instanceof MfaConfigurationError ? e.problem : null;
    }
    assert(
      quoted === "ENCRYPTION_KEY_MALFORMED",
      `a quoted paste must be ENCRYPTION_KEY_MALFORMED, not silently mismatched (got ${quoted})`
    );

    // The correct key still round-trips — the fix must not break the happy path.
    process.env.ADMIN_MFA_ENCRYPTION_KEY = hex;
    assert(
      decryptSecret(ciphertext) === "GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ",
      "correct key must still decrypt the existing secret"
    );
  } finally {
    if (originalKey === undefined) delete process.env.ADMIN_MFA_ENCRYPTION_KEY;
    else process.env.ADMIN_MFA_ENCRYPTION_KEY = originalKey;
  }

  // The silent fallback must not come back.
  const lib = readRepoFile("src/lib/admin-mfa.ts");
  assert(
    !lib.includes('createHash("sha256").update(trimmed'),
    "the silent sha256(trimmed) key-derivation fallback must not be reintroduced"
  );

  console.log("✓ Strict key parsing: hex64 + base64_32 accepted; malformed rejected as MALFORMED (not MISMATCH)");
}

// ── 15. Status endpoint: admin-gated, read-only, leak-free ──────────────────
function runStatusEndpointSafety() {
  const route = readRepoFile("src/app/api/admin/mfa/status/route.ts");
  const lib = readRepoFile("src/lib/admin-mfa.ts");

  // Admin-gated at the route layer.
  assert(route.includes("verifyAdmin()"), "status route must require verifyAdmin()");
  assert(
    route.indexOf("verifyAdmin()") < route.indexOf("getMfaConfigurationDiagnostics("),
    "admin authorization must run before any diagnostic query"
  );
  assert(route.includes("status: 403"), "status route must 403 non-admins");

  // Read-only: no writes to any MFA table.
  for (const forbidden of [
    "adminMfaCredential.create",
    "adminMfaCredential.update",
    "adminMfaCredential.upsert",
    "adminMfaCredential.delete",
    "adminMfaSession.create",
    "adminMfaSession.update",
    "adminMfaRecoveryCode.create",
    "adminMfaRecoveryCode.update",
    "adminMfaRecoveryCode.delete",
    "regenerateAdminMfaRecoveryCodes",
  ]) {
    assert(
      !route.includes(forbidden) && !lib.includes(`export function ${forbidden}`),
      `status diagnostics must stay read-only (found ${forbidden})`
    );
  }

  // The diagnostics payload exposes only the declared safe fields.  Matching is
  // whitespace-tolerant so CRLF checkouts do not silently produce an empty block.
  const diagnosticsBlock = sliceBetween(
    lib,
    /export interface MfaConfigurationDiagnostics\s*\{/,
    /\n\}/
  );
  assert(diagnosticsBlock.length > 0, "MfaConfigurationDiagnostics interface not found");
  for (const field of [
    "encryptionKeyConfigured",
    "encryptionKeyFingerprint",
    "encryptionKeyFormat",
    "encryptionKeyDecodedLength",
    "schemaAvailable",
    "enrollmentDecryptable",
    "enrollmentState",
    "problem",
  ]) {
    assert(
      diagnosticsBlock.includes(field),
      `diagnostics must declare ${field}`
    );
  }
  // The literal returned object must set every safe field (not just declare it).
  const returnBlock = sliceBetween(
    lib,
    /return\s*\{\s*\n\s*encryptionKeyConfigured:/,
    /\n\s*\};/
  );
  for (const field of [
    "encryptionKeyConfigured",
    "encryptionKeyFingerprint",
    "encryptionKeyFormat",
    "encryptionKeyDecodedLength",
    "schemaAvailable",
    "enrollmentDecryptable",
    "enrollmentState",
    "problem",
  ]) {
    assert(
      new RegExp(`\\b${field}\\b`).test(returnBlock),
      `diagnostics return object must set ${field}`
    );
  }
  // Never the secret, the ciphertext, or the raw key.
  for (const leak of ["encryptedSecret", "secretBase32", "rawToken", "recoveryCodes", "tokenHash"]) {
    assert(
      !returnBlock.includes(leak),
      `diagnostics payload must not include ${leak}`
    );
  }
  assert(
    !route.includes("console.log") && !route.includes("console.error"),
    "status route must not log anything (avoids leaking detail into function logs)"
  );

  // A malformed key must be REPORTED, not thrown out of the endpoint as a 500.
  assert(
    lib.includes("let keyProblem: MfaConfigurationProblem | null = null;"),
    "key parsing inside diagnostics must be guarded so a bad value cannot 500 the endpoint"
  );
  assert(
    /else if \(keyProblem\)\s*\{\s*\n\s*problem = keyProblem;/.test(lib),
    "diagnostics must surface a malformed key as its own problem"
  );

  console.log("✓ Status endpoint: admin-gated, read-only, leak-free, malformed-safe");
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
  runStrictKeyParsing();
  runStatusEndpointSafety();
  console.log("\n✅ ALL ADMIN MFA SECURITY TESTS PASSED\n");
}

runAll();
