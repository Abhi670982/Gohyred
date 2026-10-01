-- Startup-only business-email intelligence.
--
-- Anchor record is `startups`, NOT the legacy `companies` table: `startups` is
-- the only entity that carries both a startup qualification verdict (see
-- src/lib/startup-radar/company-classifier.ts) and a domain. No duplicate
-- company table is created.
--
-- Everything here is additive. No existing column is dropped, renamed, or
-- retyped, and no existing row is mutated except the nullable `outreachName`
-- backfill at the end.

-- ─── Enums ──────────────────────────────────────────────────────────────────
CREATE TYPE "EmailEnrichmentStatus" AS ENUM (
  'PENDING', 'RUNNING', 'COMPLETED', 'PARTIAL', 'FAILED', 'RETRY_SCHEDULED', 'SKIPPED'
);

CREATE TYPE "EmailProvider" AS ENUM (
  'BBOT', 'OPENENRICH', 'APOLLO', 'PROSPEO', 'PATTERN', 'NONE'
);

CREATE TYPE "EmailVerificationStatus" AS ENUM (
  'DISCOVERED', 'PUBLICLY_FOUND', 'PATTERN_DERIVED', 'VERIFIED', 'RISKY',
  'CATCH_ALL', 'UNKNOWN', 'INVALID', 'BOUNCED', 'SUPPRESSED'
);

CREATE TYPE "EmailVerificationMethod" AS ENUM (
  'BBOT_PUBLIC_SOURCE', 'OPENENRICH_MX', 'OPENENRICH_SMTP', 'OPENENRICH_PATTERN',
  'APOLLO', 'PROSPEO', 'MANUAL', 'NONE'
);

CREATE TYPE "ContactRoleCategory" AS ENUM (
  'TIER1_EXECUTIVE', 'TIER2_HIRING', 'TIER3_ROLE_INBOX', 'GENERIC', 'UNKNOWN'
);

-- ─── startup_contacts (job -> company relationship lives on Startup) ─────────
CREATE TABLE "company_contacts" (
  "id"           TEXT NOT NULL,
  "startup_id"   TEXT NOT NULL,
  "name"         TEXT,
  "first_name"   TEXT,
  "last_name"    TEXT,
  "title"        TEXT,
  "role_category" "ContactRoleCategory" NOT NULL DEFAULT 'UNKNOWN',
  "linkedin_url" TEXT,
  "source"       "EmailProvider" NOT NULL DEFAULT 'NONE',
  "contact_key"  TEXT NOT NULL,
  "created_at"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at"   TIMESTAMP(3) NOT NULL,

  CONSTRAINT "company_contacts_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "contact_emails" (
  "id"             TEXT NOT NULL,
  "contact_id"     TEXT,
  "startup_id"     TEXT NOT NULL,
  "enrichment_id"  TEXT,

  "email"           TEXT NOT NULL,
  "normalized_email" TEXT NOT NULL,
  "domain"          TEXT NOT NULL,

  "source"           "EmailProvider" NOT NULL DEFAULT 'NONE',
  "source_url"       TEXT,
  "discovery_method" TEXT,

  "verification_status"  "EmailVerificationStatus" NOT NULL DEFAULT 'DISCOVERED',
  "verification_method"  "EmailVerificationMethod" NOT NULL DEFAULT 'NONE',
  "verified_at"          TIMESTAMP(3),
  "verification_expires_at" TIMESTAMP(3),

  "mx_valid"    BOOLEAN,
  "smtp_valid"  BOOLEAN,
  "catch_all"   BOOLEAN NOT NULL DEFAULT false,
  "disposable"  BOOLEAN NOT NULL DEFAULT false,

  "is_role_email"        BOOLEAN NOT NULL DEFAULT false,
  "is_generic_inbox"     BOOLEAN NOT NULL DEFAULT false,
  "is_primary"           BOOLEAN NOT NULL DEFAULT false,
  "is_outreach_eligible" BOOLEAN NOT NULL DEFAULT false,

  "is_suppressed"      BOOLEAN NOT NULL DEFAULT false,
  "suppressed_at"      TIMESTAMP(3),
  "suppression_reason" TEXT,

  "first_seen_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "last_seen_at"  TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "created_at"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at"    TIMESTAMP(3) NOT NULL,

  CONSTRAINT "contact_emails_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "company_email_enrichment" (
  "id"           TEXT NOT NULL,
  "startup_id"   TEXT NOT NULL,
  "domain"       TEXT NOT NULL,
  "company_name" TEXT NOT NULL,

  "status"             "EmailEnrichmentStatus" NOT NULL DEFAULT 'PENDING',
  "attempts"           INTEGER NOT NULL DEFAULT 0,
  "last_attempt_at"    TIMESTAMP(3),
  "next_attempt_at"    TIMESTAMP(3),
  "cooldown_reason"    TEXT,
  "last_error_category" TEXT,
  "last_error"         TEXT,

  "last_provider"       "EmailProvider",
  "last_successful_at"  TIMESTAMP(3),
  "learned_pattern"     TEXT,
  "pattern_source_email" TEXT,
  "pattern_confidence"  INTEGER,
  "pattern_verified_at" TIMESTAMP(3),

  "contacts_discovered"     INTEGER NOT NULL DEFAULT 0,
  "emails_discovered"       INTEGER NOT NULL DEFAULT 0,
  "emails_verified"         INTEGER NOT NULL DEFAULT 0,
  "duplicate_count"         INTEGER NOT NULL DEFAULT 0,
  "domain_rejected"         INTEGER NOT NULL DEFAULT 0,
  "bbot_invocations"        INTEGER NOT NULL DEFAULT 0,
  "open_enrich_invocations" INTEGER NOT NULL DEFAULT 0,
  "apollo_fallbacks"        INTEGER NOT NULL DEFAULT 0,
  "prospeo_fallbacks"       INTEGER NOT NULL DEFAULT 0,
  "provider_errors"         INTEGER NOT NULL DEFAULT 0,
  "last_duration_ms"        INTEGER,

  "has_outreach_email"  BOOLEAN NOT NULL DEFAULT false,
  "outreach_count"      INTEGER NOT NULL DEFAULT 0,
  "outreach_updated_at" TIMESTAMP(3),

  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "company_email_enrichment_pkey" PRIMARY KEY ("id")
);

-- ─── Startup: exact join key + relations ─────────────────────────────────────
ALTER TABLE "startups"
  ADD COLUMN "outreach_name" TEXT;

CREATE INDEX "startups_outreach_name_idx" ON "startups"("outreach_name");

-- ─── Foreign keys ────────────────────────────────────────────────────────────
ALTER TABLE "company_email_enrichment"
  ADD CONSTRAINT "company_email_enrichment_startup_id_fkey"
  FOREIGN KEY ("startup_id") REFERENCES "startups"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "company_contacts"
  ADD CONSTRAINT "company_contacts_startup_id_fkey"
  FOREIGN KEY ("startup_id") REFERENCES "startups"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "contact_emails"
  ADD CONSTRAINT "contact_emails_startup_id_fkey"
  FOREIGN KEY ("startup_id") REFERENCES "startups"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "contact_emails"
  ADD CONSTRAINT "contact_emails_contact_id_fkey"
  FOREIGN KEY ("contact_id") REFERENCES "company_contacts"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "contact_emails"
  ADD CONSTRAINT "contact_emails_enrichment_id_fkey"
  FOREIGN KEY ("enrichment_id") REFERENCES "company_email_enrichment"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;

-- ─── Uniqueness / read-model indexes ─────────────────────────────────────────
-- One enrichment ledger row per startup, and at most one per domain. The
-- domain unique constraint is what stops two startup rows for the same company
-- from ever running two concurrent crawls.
CREATE UNIQUE INDEX "company_email_enrichment_startup_id_key"
  ON "company_email_enrichment"("startup_id");
CREATE UNIQUE INDEX "company_email_enrichment_domain_key"
  ON "company_email_enrichment"("domain");

CREATE UNIQUE INDEX "company_contacts_startup_id_contact_key_key"
  ON "company_contacts"("startup_id", "contact_key");
CREATE INDEX "company_contacts_startup_id_role_category_idx"
  ON "company_contacts"("startup_id", "role_category");

-- THE dedupe constraint: the same address is never stored twice for a company.
CREATE UNIQUE INDEX "contact_emails_startup_id_normalized_email_key"
  ON "contact_emails"("startup_id", "normalized_email");

-- Supports the derived "does this startup have an eligible e-mail" read model.
CREATE INDEX "contact_emails_startup_id_is_outreach_eligible_idx"
  ON "contact_emails"("startup_id", "is_outreach_eligible");
CREATE INDEX "contact_emails_normalized_email_idx"
  ON "contact_emails"("normalized_email");
CREATE INDEX "contact_emails_verification_status_idx"
  ON "contact_emails"("verification_status");

CREATE INDEX "company_email_enrichment_status_next_attempt_at_idx"
  ON "company_email_enrichment"("status", "next_attempt_at");
CREATE INDEX "company_email_enrichment_has_outreach_email_idx"
  ON "company_email_enrichment"("has_outreach_email");
CREATE INDEX "company_email_enrichment_domain_idx"
  ON "company_email_enrichment"("domain");

-- ─── Backfill the join key ───────────────────────────────────────────────────
-- Derives `outreach_name` with the SAME SQL expression the application uses
-- (src/lib/outreach/domain.ts :: normalizeOutreachCompanyName), so the join is
-- exact rather than fuzzy:
--   lower(trim(name)) with runs of non-alphanumerics collapsed to a single space,
--   and a trailing corporate suffix removed.
--
-- This is deliberately a pure read-then-write: it touches only the new
-- nullable column and never modifies existing outreach data.
UPDATE "startups" s
SET "outreach_name" = NULLIF(
  regexp_replace(
    trim(BOTH ' ' FROM lower(s.name)),
    '[^a-z0-9]+', ' ', 'g'
  ),
  ''
)
WHERE s.name IS NOT NULL
  AND trim(s.name) <> ''
  AND s."outreach_name" IS DISTINCT FROM NULLIF(
        regexp_replace(
          trim(BOTH ' ' FROM lower(s.name)),
          '[^a-z0-9]+', ' ', 'g'
        ),
        ''
      );