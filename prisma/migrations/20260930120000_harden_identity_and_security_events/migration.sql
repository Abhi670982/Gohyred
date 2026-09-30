-- Security hardening: canonical identity key + durable security audit trail.
--
-- Purpose
--   1. Add `users.emailNormalized` (canonical identity: trimmed + lowercased
--      email) and enforce uniqueness at the DATABASE level so case/whitespace
--      variants can never create duplicate accounts.
--   2. Add `users.emailVerifiedAt` — application mirror of Clerk's verified
--      claim, so "verified" becomes durable application state.
--   3. Add `users.suspendedAt` / `users.suspendedReason` — explicit,
--      auditable suspension stamps that are never cleared as a side effect of
--      an authentication lookup.
--   4. Create `security_events` — append-only security audit trail.
--
-- Safety notes
--   * No data is deleted or rewritten except the deterministic backfill of
--     `emailNormalized` (lower(btrim(email))), which is derived from existing
--     data and is idempotent.
--   * The unique index is created AFTER the backfill, so a clean database gets
--     the constraint in a single statement. If pre-existing rows contain
--     case-variant duplicates the index creation FAILS LOUDLY and the
--     migration halts — it never silently drops or rewrites a user row.
--     Pre-flight (run before deploying this migration):
--
--       SELECT lower(btrim("email")) AS norm, count(*)
--         FROM "users"
--        GROUP BY 1
--       HAVING count(*) > 1;
--
--     Remediation for any collisions returned above is an operator decision
--     (merge or re-link the duplicate Clerk identity) — see
--     docs/security/identity-model.md. The duplicate rows are the two
--     identities that the previous case-sensitive unique index allowed in.
--   * `emailNormalized` is added as NULLABLE first so that the backfill can run
--     against existing rows without a NOT NULL violation; the subsequent
--     unique index guarantees one row per normalized address. Application code
--     (src/lib/security/email.ts) always writes a non-null canonical value.

-- AlterTable: users
ALTER TABLE "users" ADD COLUMN     "emailNormalized" TEXT;
ALTER TABLE "users" ADD COLUMN     "emailVerifiedAt" TIMESTAMP(3);
ALTER TABLE "users" ADD COLUMN     "suspendedAt" TIMESTAMP(3);
ALTER TABLE "users" ADD COLUMN     "suspendedReason" TEXT;

-- Deterministic backfill of the canonical identity key.
UPDATE "users"
   SET "emailNormalized" = lower(btrim("email"))
 WHERE "emailNormalized" IS NULL;

-- Fail loudly (rather than silently mutating user rows) if two identities
-- already collapse onto the same canonical email.
CREATE UNIQUE INDEX "users_emailNormalized_key" ON "users"("emailNormalized");

-- CreateTable: security_events
CREATE TABLE "security_events" (
    "id" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "outcome" TEXT NOT NULL DEFAULT 'info',
    "userId" TEXT,
    "clerkUserId" TEXT,
    "identifierHash" TEXT,
    "ipAddress" TEXT,
    "userAgent" TEXT,
    "riskScore" INTEGER,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "security_events_pkey" PRIMARY KEY ("id")
);

-- Indexes map to the real query patterns:
--   [type, createdAt]        per-type feed / alert evaluation
--   [identifierHash, createdAt] per-subject abuse investigation
--   [userId, createdAt]     per-user security timeline
--   [createdAt]              retention pruning
CREATE INDEX "security_events_type_createdAt_idx" ON "security_events"("type", "createdAt" DESC);
CREATE INDEX "security_events_identifierHash_createdAt_idx" ON "security_events"("identifierHash", "createdAt" DESC);
CREATE INDEX "security_events_userId_createdAt_idx" ON "security_events"("userId", "createdAt" DESC);
CREATE INDEX "security_events_createdAt_idx" ON "security_events"("createdAt" DESC);
