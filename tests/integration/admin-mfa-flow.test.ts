/**
 * Admin MFA end-to-end regression suite (in-memory, no live database).
 *
 * The pure-crypto layer is covered by admin-mfa-security.test.ts.  This suite
 * drives the REAL `verifyAdminMfaCode()` / `createAdminMfaSession()` /
 * `getMfaConfigurationDiagnostics()` code paths against an in-memory stand-in
 * for the Prisma client, so the full policy layer is exercised:
 *
 *   1.  Valid TOTP succeeds and confirms a PENDING enrollment
 *   2.  Invalid TOTP is rejected (controlled failure, no session)
 *   3.  Missing encryption configuration -> controlled MfaConfigurationError
 *   4.  Missing MFA schema (Prisma P2021/P2022 AND raw PG SQLSTATE) -> same
 *   5.  Decryption failure is handled safely (wrong key, malformed row)
 *   6.  Replay protection: a used code cannot be reused
 *   7.  Recovery code is single-use and bound to its owner
 *   8.  An admin cannot elevate using another admin's credential
 *   9.  Successful MFA creates the expected elevation session
 *  10.  No secret, ciphertext, key or code material escapes to callers
 *
 * The stand-in client is installed on globalThis BEFORE admin-mfa is imported
 * so the module's prisma proxy resolves to it; the real module is never
 * modified and no network/DB access happens.
 */

import crypto from "crypto";
import { base32Decode, generateTotpSecret } from "@/lib/totp";

function assert(condition: boolean, message: string) {
  if (!condition) {
    throw new Error(`Assertion failed: ${message}`);
  }
}

function assertThrows(fn: () => unknown, message: string): unknown {
  try {
    fn();
  } catch (e) {
    return e;
  }
  throw new Error(`Assertion failed: ${message}`);
}

// ── In-memory stand-in for the Prisma client ──────────────────────────────

type Row = Record<string, any>;

interface Store {
  credentials: Row[];
  recoveryCodes: Row[];
  sessions: Row[];
  /** When set, every MFA delegate throws this error (schema-missing tests). */
  failWith: unknown | null;
}

function newStore(): Store {
  return { credentials: [], recoveryCodes: [], sessions: [], failWith: null };
}

/** Minimal Prisma `where` matcher: equality, null, and the comparison
 *  operators the MFA code actually uses (gt/lt/gte/lte). */
function matches(row: Row, where: Row | undefined): boolean {
  if (!where) return true;
  for (const [k, v] of Object.entries(where)) {
    const actual = row[k];
    if (v && typeof v === "object" && !(v instanceof Date) && !Array.isArray(v)) {
      if ("gt" in v && !(actual > v.gt)) return false;
      if ("gte" in v && !(actual >= v.gte)) return false;
      if ("lt" in v && !(actual < v.lt)) return false;
      if ("lte" in v && !(actual <= v.lte)) return false;
      continue;
    }
    if (Array.isArray(v)) {
      if (!v.includes(actual)) return false;
      continue;
    }
    if (actual !== v) return false;
  }
  return true;
}

function installFakePrisma(getStore: () => Store) {
  const maybeFail = () => {
    const s = getStore();
    if (s.failWith) throw s.failWith;
  };

  const client: any = {
    // getPrismaClient() only reuses a cached client when these are truthy.
    proWaitlist: {},
    startup: {},
    $connect: async () => {},

    adminMfaCredential: {
      async findUnique({ where }: any) {
        maybeFail();
        return getStore().credentials.find((r) => matches(r, where)) ?? null;
      },
      async updateMany({ where, data }: any) {
        maybeFail();
        const s = getStore();
        const hits = s.credentials.filter((r) => matches(r, where));
        for (const r of hits) Object.assign(r, data);
        return { count: hits.length };
      },
      async update({ where, data }: any) {
        maybeFail();
        const s = getStore();
        const row = s.credentials.find((r) => matches(r, where));
        if (!row) throw new Error("P2025 record not found");
        Object.assign(row, data);
        return row;
      },
      async upsert({ where, create, update }: any) {
        maybeFail();
        const s = getStore();
        const row = s.credentials.find((r) => matches(r, where));
        if (row) {
          Object.assign(row, update);
          return row;
        }
        const created = { id: crypto.randomUUID(), ...create };
        s.credentials.push(created);
        return created;
      },
    },

    adminMfaRecoveryCode: {
      async findUnique({ where, select }: any) {
        maybeFail();
        const row = getStore().recoveryCodes.find((r) => matches(r, where)) ?? null;
        if (!row || !select) return row;
        return Object.fromEntries(
          Object.keys(select).map((k) => [k, row[k]])
        );
      },
      async updateMany({ where, data }: any) {
        maybeFail();
        const s = getStore();
        const hits = s.recoveryCodes.filter((r) => matches(r, where));
        for (const r of hits) Object.assign(r, data);
        return { count: hits.length };
      },
      async deleteMany({ where }: any) {
        maybeFail();
        const s = getStore();
        const before = s.recoveryCodes.length;
        s.recoveryCodes = s.recoveryCodes.filter((r) => !matches(r, where));
        return { count: before - s.recoveryCodes.length };
      },
      async createMany({ data }: any) {
        maybeFail();
        for (const d of data) {
          getStore().recoveryCodes.push({ id: crypto.randomUUID(), usedAt: null, ...d });
        }
        return { count: data.length };
      },
    },

    adminMfaSession: {
      async create({ data }: any) {
        maybeFail();
        const row = { id: crypto.randomUUID(), revokedAt: null, ...data };
        getStore().sessions.push(row);
        return row;
      },
      async updateMany({ where, data }: any) {
        maybeFail();
        const s = getStore();
        const hits = s.sessions.filter((r) => matches(r, where));
        for (const r of hits) Object.assign(r, data);
        return { count: hits.length };
      },
      async findUnique({ where }: any) {
        maybeFail();
        return getStore().sessions.find((r) => matches(r, where)) ?? null;
      },
      async update({ where, data }: any) {
        maybeFail();
        const s = getStore();
        const row = s.sessions.find((r) => matches(r, where));
        if (!row) throw new Error("P2025 record not found");
        Object.assign(row, data);
        return row;
      },
    },
  };

  (globalThis as any).prisma = client;
  return client;
}

async function unloadMfaModule() {
  // Ensure a fresh module instance so the prisma proxy re-resolves the stand-in.
  for (const key of Object.keys(require.cache)) {
    if (key.includes(`${require("path").sep}lib${require("path").sep}admin-mfa`)) {
      delete require.cache[key];
    }
  }
}

// ── Fixtures ──────────────────────────────────────────────────────────────

const ADMIN = { userId: "user-admin", clerkUserId: "clerk_admin" };
const OTHER_ADMIN = { userId: "user-other", clerkUserId: "clerk_other" };
const TEST_KEY = Buffer.alloc(32, 7).toString("hex");

function encryptWithKey(plaintext: string, key: Buffer): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return `${iv.toString("hex")}:${cipher.getAuthTag().toString("hex")}:${ciphertext.toString("hex")}`;
}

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

function seedPendingEnrollment(store: Store, secret = generateTotpSecret(), userId = ADMIN.userId) {
  store.credentials.push({
    id: crypto.randomUUID(),
    userId,
    encryptedSecret: encryptWithKey(secret, Buffer.from(TEST_KEY, "hex")),
    algorithm: "SHA1",
    digits: 6,
    periodSeconds: 30,
    skewTolerance: 1,
    pending: true,
    lastUsedCounter: null,
    confirmedAt: null,
    disabledAt: null,
  });
  return secret;
}

function seedActiveEnrollment(store: Store, secret = generateTotpSecret(), userId = ADMIN.userId) {
  seedPendingEnrollment(store, secret, userId);
  const row = store.credentials.find((r) => r.userId === userId)!;
  row.pending = false;
  row.confirmedAt = new Date();
  return secret;
}

// ── Suite ─────────────────────────────────────────────────────────────────

async function run() {
  console.log("=== Admin MFA end-to-end policy suite (in-memory) ===\n");

  const originalKey = process.env.ADMIN_MFA_ENCRYPTION_KEY;
  const originalPrisma = (globalThis as any).prisma;
  process.env.ADMIN_MFA_ENCRYPTION_KEY = TEST_KEY;

  let store = newStore();
  installFakePrisma(() => store);
  await unloadMfaModule();
  const mfa: any = await import("@/lib/admin-mfa");

  // ── 1. Valid TOTP succeeds, confirms a pending enrollment, returns codes ──
  {
    store = newStore();
    const secret = seedPendingEnrollment(store);
    const counter = Math.floor(Date.now() / 1000 / 30);

    const res = await mfa.verifyAdminMfaCode({
      ...ADMIN,
      totpCode: codeAt(secret, counter),
    });

    assert(res.ok === true, "valid TOTP must be accepted");
    assert(res.enrollmentConfirmed === true, "valid TOTP must confirm a PENDING enrollment");
    assert(Array.isArray(res.recoveryCodes) && res.recoveryCodes.length === 10,
      "enrollment confirmation must return a fresh set of 10 recovery codes");
    assert(store.credentials[0].pending === false, "credential must be marked confirmed");
    assert(store.credentials[0].confirmedAt !== null, "confirmedAt must be set");
    assert(store.credentials[0].lastUsedCounter === counter, "lastUsedCounter must advance to the matched step");
    assert(store.recoveryCodes.length === 10, "recovery codes must be persisted (hashed)");
    assert(
      store.recoveryCodes.every((r) => r.codeHash && r.codeHash.length === 64),
      "recovery codes must be stored as SHA-256 hashes only"
    );
    assert(
      store.recoveryCodes.every((r) => !(res.recoveryCodes as string[]).includes(r.codeHash)),
      "raw recovery codes must never be persisted"
    );
    console.log("✓ 1. Valid TOTP succeeds, confirms enrollment, issues hashed recovery codes");
  }

  // ── 2. Invalid TOTP is rejected, no side effects ──
  {
    store = newStore();
    const secret = seedActiveEnrollment(store);
    const before = JSON.stringify(store.credentials);

    for (const bad of ["000000", "12345", "1234567", "", "abcdef"]) {
      const res = await mfa.verifyAdminMfaCode({ ...ADMIN, totpCode: bad });
      assert(res.ok === false, `invalid TOTP "${bad}" must be rejected`);
      assert(res.reason === "invalid", `invalid TOTP "${bad}" must report reason "invalid"`);
    }
    assert(JSON.stringify(store.credentials) === before, "a rejected code must not mutate any state");
    assert(store.recoveryCodes.length === 0, "a rejected code must not create recovery codes");

    // A code from a DIFFERENT secret (i.e. the wrong phone/account) is invalid.
    const foreign = codeAt(generateTotpSecret(), Math.floor(Date.now() / 1000 / 30));
    const res = await mfa.verifyAdminMfaCode({ ...ADMIN, totpCode: foreign });
    assert(res.ok === false, "a code generated from a different secret must be rejected");
    assert(secret.length === 32, "fixture secret sanity");
    console.log("✓ 2. Invalid / wrong-length / foreign-secret TOTP rejected with no state change");
  }

  // ── 3. Missing encryption configuration -> controlled config error ──
  {
    store = newStore();
    seedActiveEnrollment(store);
    delete process.env.ADMIN_MFA_ENCRYPTION_KEY;

    const err = await mfa.verifyAdminMfaCode({ ...ADMIN, totpCode: "123456" }).then(
      () => null,
      (e) => e
    );
    assert(err instanceof mfa.MfaConfigurationError, "missing key must raise MfaConfigurationError");
    assert(err.problem === "ENCRYPTION_KEY_MISSING", "missing key must be classified ENCRYPTION_KEY_MISSING");
    assert(!/ADMIN_MFA_ENCRYPTION_KEY=/.test(err.message), "error must not echo the key value");
    assert(store.sessions.length === 0, "a config error must never create an elevation session");

    process.env.ADMIN_MFA_ENCRYPTION_KEY = TEST_KEY;
    console.log("✓ 3. Missing ADMIN_MFA_ENCRYPTION_KEY -> controlled ENCRYPTION_KEY_MISSING");
  }

  // ── 4. Missing MFA schema -> controlled config error (Prisma + raw PG) ──
  {
    for (const [label, err] of [
      ["Prisma P2021", Object.assign(new Error("e"), { code: "P2021" })],
      ["Prisma P2022", Object.assign(new Error("e"), { code: "P2022" })],
      // With a driver adapter the raw Postgres error can surface carrying only
      // the SQLSTATE — previously this escaped as an opaque 500.
      ["PG 42P01 (undefined_table)", Object.assign(new Error("e"), { code: "42P01" })],
      ["PG 42703 (undefined_column)", Object.assign(new Error("e"), { code: "42703" })],
    ] as const) {
      store = newStore();
      seedActiveEnrollment(store);
      store.failWith = err;

      const caught = await mfa.verifyAdminMfaCode({ ...ADMIN, totpCode: "123456" }).then(
        () => null,
        (e) => e
      );
      assert(caught instanceof mfa.MfaConfigurationError, `${label} must map to MfaConfigurationError`);
      assert(caught.problem === "SCHEMA_MISSING", `${label} must be classified SCHEMA_MISSING`);
      store.failWith = null;
    }
    console.log("✓ 4. Missing MFA schema (P2021/P2022 + PG 42P01/42703) -> controlled SCHEMA_MISSING");
  }

  // ── 5. Decryption failure is handled safely ──
  {
    store = newStore();
    const secret = generateTotpSecret();
    // Row encrypted under a DIFFERENT key than the runtime key.
    store.credentials.push({
      id: crypto.randomUUID(),
      userId: ADMIN.userId,
      encryptedSecret: encryptWithKey(secret, Buffer.alloc(32, 3)),
      algorithm: "SHA1",
      digits: 6,
      periodSeconds: 30,
      skewTolerance: 1,
      pending: false,
      lastUsedCounter: null,
      confirmedAt: new Date(),
      disabledAt: null,
    });
    const wrongKey = await mfa.verifyAdminMfaCode({
      ...ADMIN,
      totpCode: codeAt(secret, Math.floor(Date.now() / 1000 / 30)),
    }).then(() => null, (e) => e);
    assert(wrongKey instanceof mfa.MfaConfigurationError, "wrong key must raise MfaConfigurationError");
    assert(wrongKey.problem === "ENCRYPTION_KEY_MISMATCH", "wrong key must be ENCRYPTION_KEY_MISMATCH");
    assert(!wrongKey.message.includes(secret), "decrypt error must not leak the secret");
    assert(!wrongKey.message.includes(Buffer.alloc(32, 3).toString("hex")), "decrypt error must not leak ciphertext");
    assert(store.sessions.length === 0, "a decryption failure must never create an elevation session");

    // Malformed stored row is reported distinctly from a key mismatch, and
    // never as a "valid but unverified" success.
    const malformed = assertThrows(
      () => mfa.decryptSecret("not-a-valid-ciphertext"),
      "malformed stored secret must throw"
    );
    assert(malformed instanceof mfa.MfaConfigurationError, "malformed row must be a config error");
    assert(malformed.problem === "SECRET_CIPHERTEXT_MALFORMED", "malformed row must be SECRET_CIPHERTEXT_MALFORMED");

    // A well-formed row encrypted under an unknown key must NOT be reported as
    // a format problem — the two faults need different operator actions.
    const wrongKeyOnWellFormed = assertThrows(
      () => mfa.decryptSecret(encryptWithKey(generateTotpSecret(), Buffer.alloc(32, 1))),
      "wrong key on a well-formed row must throw"
    );
    assert(wrongKeyOnWellFormed.problem === "ENCRYPTION_KEY_MISMATCH", "well-formed + wrong key must be ENCRYPTION_KEY_MISMATCH");
    console.log("✓ 5. Decryption failure (wrong key / malformed row) handled safely, never a success");
  }

  // ── 6. Replay protection ──
  {
    store = newStore();
    const secret = seedActiveEnrollment(store);
    const counter = Math.floor(Date.now() / 1000 / 30);
    const code = codeAt(secret, counter);

    const first = await mfa.verifyAdminMfaCode({ ...ADMIN, totpCode: code });
    assert(first.ok === true, "first use of a code must succeed");

    for (let i = 0; i < 3; i++) {
      const replay = await mfa.verifyAdminMfaCode({ ...ADMIN, totpCode: code });
      assert(replay.ok === false, `replay #${i + 1} of an already-used code must be rejected`);
    }
    // Past counters stay rejected even inside the skew window.
    const prevStep = await mfa.verifyAdminMfaCode({ ...ADMIN, totpCode: codeAt(secret, counter - 1) });
    assert(prevStep.ok === false, "a previously-consumed step must stay rejected (replay guard)");
    console.log("✓ 6. Replay protection: reused and past-step codes rejected");
  }

  // ── 7. Recovery code is single-use and owner-bound ──
  {
    store = newStore();
    seedActiveEnrollment(store);
    seedActiveEnrollment(store, generateTotpSecret(), OTHER_ADMIN.userId);
    // NOTE: regenerateAdminMfaRecoveryCodes REPLACES the whole set, so grab
    // both codes from a single generation.
    const [codeA, codeB] = await mfa.regenerateAdminMfaRecoveryCodes(ADMIN.userId);
    const otherCode = (await mfa.regenerateAdminMfaRecoveryCodes(OTHER_ADMIN.userId))[0];

    // Wrong / unknown code.
    const unknown = await mfa.verifyAdminMfaCode({ ...ADMIN, recoveryCode: "ZZZZZZZZZZ" });
    assert(unknown.ok === false && unknown.reason === "invalid", "unknown recovery code must be rejected");

    // Another admin's valid, unused recovery code must NOT work for this admin.
    const stolen = await mfa.verifyAdminMfaCode({ ...ADMIN, recoveryCode: otherCode });
    assert(stolen.ok === false && stolen.reason === "invalid", "another admin's recovery code must be rejected");

    // Correct owner: first use succeeds.
    const first = await mfa.verifyAdminMfaCode({ ...ADMIN, recoveryCode: codeA });
    assert(first.ok === true, "a valid unused recovery code must succeed");

    // Single use: every reuse fails.
    for (let i = 0; i < 3; i++) {
      const reuse = await mfa.verifyAdminMfaCode({ ...ADMIN, recoveryCode: codeA });
      assert(reuse.ok === false, `recovery code reuse #${i + 1} must be rejected`);
    }
    // A different unused code for the same owner still works.
    const second = await mfa.verifyAdminMfaCode({ ...ADMIN, recoveryCode: codeB });
    assert(second.ok === true, "a second, distinct recovery code must still work");
    assert(second.enrollmentConfirmed !== true, "recovery verification must not re-confirm enrollment");
    console.log("✓ 7. Recovery codes: owner-bound, single-use, distinct codes independent");
  }

  // ── 8. Cross-admin isolation ──
  {
    store = newStore();
    const otherSecret = seedActiveEnrollment(store, generateTotpSecret(), OTHER_ADMIN.userId);
    seedPendingEnrollment(store); // ADMIN has only a PENDING credential

    // ADMIN cannot verify with OTHER_ADMIN's secret: it must fail, and it must
    // fail as an ordinary invalid code (ADMIN's own row exists and is pending).
    const cross = await mfa.verifyAdminMfaCode({
      ...ADMIN,
      totpCode: codeAt(otherSecret, Math.floor(Date.now() / 1000 / 30)),
    });
    assert(cross.ok === false, "an admin must not verify with another admin's secret");
    assert(cross.reason === "invalid", "another admin's code must read as invalid, never as a success");

    // The failed cross-attempt must not have advanced the victim's counter.
    assert(store.credentials.find((r) => r.userId === ADMIN.userId)!.lastUsedCounter === null,
      "a rejected cross-admin attempt must not mutate the replay counter");

    // No credential at all -> not_enrolled (the route maps this to 409 so the
    // UI walks the admin to /admin-mfa/setup instead of saying "wrong code").
    store.credentials = store.credentials.filter((r) => r.userId !== ADMIN.userId);
    const none = await mfa.verifyAdminMfaCode({ ...ADMIN, totpCode: "123456" });
    assert(none.ok === false && none.reason === "not_enrolled", "an admin with no credential must be not_enrolled");

    // A disabled enrollment is also treated as not enrolled.
    seedPendingEnrollment(store);
    store.credentials.find((r) => r.userId === ADMIN.userId)!.disabledAt = new Date();
    const disabled = await mfa.verifyAdminMfaCode({ ...ADMIN, totpCode: "123456" });
    assert(disabled.ok === false && disabled.reason === "not_enrolled", "a disabled enrollment must be not_enrolled");
    console.log("✓ 8. Cross-admin isolation: no credential / wrong owner / disabled -> never a success");
  }

  // ── 9. Successful MFA creates the expected elevation session ──
  {
    store = newStore();
    const secret = seedActiveEnrollment(store);
    const ok = await mfa.verifyAdminMfaCode({
      ...ADMIN,
      totpCode: codeAt(secret, Math.floor(Date.now() / 1000 / 30)),
    });
    assert(ok.ok === true, "verification must succeed before elevation");

    const before = store.sessions.length;
    const session = await mfa.createAdminMfaSession({ ...ADMIN, mfaMethod: "totp" });
    assert(store.sessions.length === before + 1, "a successful verification must create exactly one elevation session");

    const row = store.sessions[0];
    assert(row.userId === ADMIN.userId, "elevation session must be bound to the verifying admin");
    assert(row.mfaMethod === "totp", "elevation session must record the method used");
    assert(row.tokenHash !== session.rawToken, "the raw token must never be persisted");
    assert(row.tokenHash === crypto.createHash("sha256").update(session.rawToken, "utf8").digest("hex"),
      "the persisted value must be the SHA-256 hash of the cookie token");
    assert(session.rawToken.length === 96, "elevation token must carry 384 bits of entropy");
    assert(session.expiresAt.getTime() > Date.now(), "elevation session must expire in the future");
    assert(session.expiresAt.getTime() <= Date.now() + 8 * 60 * 60 * 1000 + 1000, "elevation must respect the 8h ceiling");

    // Re-issuing revokes the previous session (single active elevation/admin).
    const firstRow = store.sessions[0];
    await mfa.createAdminMfaSession({ ...ADMIN });
    assert(store.sessions.length === 2, "a second elevation must create a second row");
    assert(firstRow.revokedAt !== null, "issuing a new elevation must revoke the previous one");
    assert(store.sessions[1].revokedAt === null, "the newest elevation must stay active");
    console.log("✓ 9. Elevation session created, hash-only persistence, prior sessions revoked");
  }

  // ── 10. Diagnostics never leak secret material ──
  {
    store = newStore();
    const secret = seedActiveEnrollment(store);
    const healthy = await mfa.getMfaConfigurationDiagnostics(ADMIN.userId);
    assert(healthy.schemaAvailable === true, "healthy environment must report schema available");
    assert(healthy.encryptionKeyConfigured === true, "healthy environment must report the key configured");
    assert(healthy.enrollmentDecryptable === true, "a matching key must decrypt the stored secret");
    assert(healthy.problem === null, "a healthy environment must report no problem");
    assert(healthy.enrollmentState === "active", "an active enrollment must be reported as active");
    assert(
      typeof healthy.encryptionKeyFingerprint === "string" && healthy.encryptionKeyFingerprint.length === 12,
      "a non-invertible key fingerprint must be exposed for cross-environment matching"
    );
    const serialized = JSON.stringify(healthy);
    assert(!serialized.includes(secret), "diagnostics must not leak the TOTP secret");
    assert(!serialized.includes(TEST_KEY), "diagnostics must not leak the encryption key");
    assert(!serialized.includes(Buffer.from(TEST_KEY, "hex").toString("base64")), "diagnostics must not leak the key (b64)");

    // Wrong key -> decryptable=false + ENCRYPTION_KEY_MISMATCH, still no leak.
    process.env.ADMIN_MFA_ENCRYPTION_KEY = Buffer.alloc(32, 4).toString("hex");
    const mismatched = await mfa.getMfaConfigurationDiagnostics(ADMIN.userId);
    assert(mismatched.enrollmentDecryptable === false, "a wrong key must report enrollmentDecryptable=false");
    assert(mismatched.problem === "ENCRYPTION_KEY_MISMATCH", "a wrong key must report ENCRYPTION_KEY_MISMATCH");
    assert(!JSON.stringify(mismatched).includes(secret), "mismatch diagnostics must not leak the secret");
    assert(mismatched.encryptionKeyFingerprint !== healthy.encryptionKeyFingerprint,
      "a different key must produce a different fingerprint (that is how ops spots the mismatch)");

    // Missing key -> no fingerprint at all.
    delete process.env.ADMIN_MFA_ENCRYPTION_KEY;
    const missing = await mfa.getMfaConfigurationDiagnostics(ADMIN.userId);
    assert(missing.encryptionKeyConfigured === false, "a missing key must be reported as unconfigured");
    assert(missing.encryptionKeyFingerprint === null, "a missing key must not produce a fingerprint");
    assert(missing.problem === "ENCRYPTION_KEY_MISSING", "a missing key must be reported as such");
    process.env.ADMIN_MFA_ENCRYPTION_KEY = TEST_KEY;

    // Missing schema -> SCHEMA_MISSING and no crash.
    store.failWith = Object.assign(new Error("e"), { code: "42P01" });
    const noSchema = await mfa.getMfaConfigurationDiagnostics(ADMIN.userId);
    assert(noSchema.schemaAvailable === false, "a schema failure must be reported, not thrown");
    assert(noSchema.problem === "SCHEMA_MISSING", "a schema failure must be reported as SCHEMA_MISSING");
    store.failWith = null;

    // No enrollment at all.
    store.credentials = [];
    const none = await mfa.getMfaConfigurationDiagnostics(ADMIN.userId);
    assert(none.enrollmentState === "none", "an admin with no row must report enrollmentState none");
    assert(none.enrollmentDecryptable === null, "no enrollment means decryptability is unknown, not false");
    console.log("✓ 10. Diagnostics report health without leaking key, secret or ciphertext");
  }

  // ── Route contract: the 503 must carry a non-sensitive discriminator ──
  {
    const fs = await import("fs");
    const path = await import("path");
    const verifyRoute = fs.readFileSync(
      path.join(process.cwd(), "src/app/api/admin/mfa/verify/route.ts"),
      "utf8"
    );
    const statusRoute = fs.readFileSync(
      path.join(process.cwd(), "src/app/api/admin/mfa/status/route.ts"),
      "utf8"
    );

    assert(verifyRoute.includes("reason: error.problem"), "verify 503 must expose the non-sensitive fault discriminator");
    assert(verifyRoute.includes('"MFA_CONFIG_ERROR"'), "verify 503 must keep the MFA_CONFIG_ERROR code");
    assert(verifyRoute.includes("status: 503"), "verify must keep the controlled 503");
    assert(
      !/reason:\s*error\.(message|stack)/.test(verifyRoute),
      "verify must never return the raw error message/stack to the client"
    );

    // The status endpoint must be admin-gated and must never be reachable
    // before Layer-2 authorization.
    assert(statusRoute.includes("await verifyAdmin()"), "status route must require Layer-2 admin authorization");
    assert(statusRoute.includes("status: 403"), "status route must 403 a non-admin");
    assert(!statusRoute.includes("requireAdminWithMfa"), "status route must stay Layer-2 only so a locked-out admin can diagnose");
    assert(
      !/ADMIN_MFA_ENCRYPTION_KEY\s*[,)]/.test(statusRoute) || !statusRoute.includes("process.env.ADMIN_MFA_ENCRYPTION_KEY"),
      "status route must not read the key itself (the lib owns that)"
    );
    console.log("✓ Route contract: 503 discriminator present, status route admin-gated and key-blind");
  }

  // restore shared process state
  if (originalKey === undefined) delete process.env.ADMIN_MFA_ENCRYPTION_KEY;
  else process.env.ADMIN_MFA_ENCRYPTION_KEY = originalKey;
  (globalThis as any).prisma = originalPrisma;
  await unloadMfaModule();

  console.log("\n✓ ALL ADMIN MFA END-TO-END POLICY TESTS PASSED\n");
}

run().catch((e) => {
  console.error("\n✗ ADMIN MFA END-TO-END POLICY TESTS FAILED:", e?.message);
  process.exitCode = 1;
  throw e;
});
