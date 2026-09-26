-- CreateTable: admin_mfa_sessions
-- Server-side elevation sessions: an admin must complete Two-Step Verification
-- before any row here is created. Only the SHA-256 hash of the raw session
-- token (HttpOnly cookie) is stored — never the raw token.

CREATE TABLE "admin_mfa_sessions" (
    "id"             TEXT NOT NULL,
    "userId"         TEXT NOT NULL,
    "clerkUserId"    TEXT NOT NULL,
    "tokenHash"      TEXT NOT NULL,
    "expiresAt"      TIMESTAMP(3) NOT NULL,
    "lastActivityAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt"      TIMESTAMP(3),
    "ipAddress"      TEXT,
    "userAgent"      TEXT,
    "mfaMethod"      TEXT NOT NULL DEFAULT 'totp',
    "createdAt"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"      TIMESTAMP(3) NOT NULL,

    CONSTRAINT "admin_mfa_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable: admin_mfa_credentials
-- One TOTP credential per admin. The TOTP secret is stored AES-256-GCM
-- encrypted (ADMIN_MFA_ENCRYPTION_KEY); plaintext secrets are never persisted.

CREATE TABLE "admin_mfa_credentials" (
    "id"              TEXT NOT NULL,
    "userId"          TEXT NOT NULL,
    "encryptedSecret" TEXT NOT NULL,
    "algorithm"       TEXT NOT NULL DEFAULT 'SHA1',
    "digits"          INTEGER NOT NULL DEFAULT 6,
    "periodSeconds"   INTEGER NOT NULL DEFAULT 30,
    "skewTolerance"   INTEGER NOT NULL DEFAULT 1,
    "pending"         BOOLEAN NOT NULL DEFAULT true,
    "lastUsedCounter" INTEGER,
    "confirmedAt"     TIMESTAMP(3),
    "disabledAt"      TIMESTAMP(3),
    "createdAt"       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"       TIMESTAMP(3) NOT NULL,

    CONSTRAINT "admin_mfa_credentials_pkey" PRIMARY KEY ("id")
);

-- CreateTable: admin_mfa_recovery_codes
-- Single-use fallback codes generated at enrollment. Only the SHA-256 hash is
-- stored; a raw code is shown exactly once in the enrollment response.

CREATE TABLE "admin_mfa_recovery_codes" (
    "id"        TEXT NOT NULL,
    "userId"    TEXT NOT NULL,
    "codeHash"  TEXT NOT NULL,
    "usedAt"    TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "admin_mfa_recovery_codes_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "admin_mfa_sessions_tokenHash_key" ON "admin_mfa_sessions"("tokenHash");

-- CreateIndex
CREATE INDEX "admin_mfa_sessions_userId_idx" ON "admin_mfa_sessions"("userId");

-- CreateIndex
CREATE INDEX "admin_mfa_sessions_expiresAt_idx" ON "admin_mfa_sessions"("expiresAt");

-- CreateIndex
CREATE INDEX "admin_mfa_sessions_userId_revokedAt_expiresAt_idx" ON "admin_mfa_sessions"("userId", "revokedAt", "expiresAt");

-- CreateIndex
CREATE UNIQUE INDEX "admin_mfa_credentials_userId_key" ON "admin_mfa_credentials"("userId");

-- CreateIndex
CREATE INDEX "admin_mfa_credentials_userId_pending_idx" ON "admin_mfa_credentials"("userId", "pending");

-- CreateIndex
CREATE UNIQUE INDEX "admin_mfa_recovery_codes_codeHash_key" ON "admin_mfa_recovery_codes"("codeHash");

-- CreateIndex
CREATE INDEX "admin_mfa_recovery_codes_userId_usedAt_idx" ON "admin_mfa_recovery_codes"("userId", "usedAt");

-- AddForeignKey
ALTER TABLE "admin_mfa_sessions" ADD CONSTRAINT "admin_mfa_sessions_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "admin_mfa_credentials" ADD CONSTRAINT "admin_mfa_credentials_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "admin_mfa_recovery_codes" ADD CONSTRAINT "admin_mfa_recovery_codes_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "admin_mfa_recovery_codes" ADD CONSTRAINT "admin_mfa_recovery_codes_userId_fkey1" FOREIGN KEY ("userId") REFERENCES "admin_mfa_credentials"("userId") ON DELETE CASCADE ON UPDATE CASCADE;
