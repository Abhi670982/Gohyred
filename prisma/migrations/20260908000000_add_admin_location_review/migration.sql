-- Startup Radar — Admin Verified Startup Locations
--
-- Extends the existing location registry with the admin review workflow:
--   1. AdminLocationState overlay on startup_location_enrichment (the admin
--      queue is a DATA VIEW over this state — no new queue table).
--   2. Audit + idempotency columns on startup_locations (source = MANUAL rows
--      record who verified; (startupId, addressHash) makes re-submission of
--      the same address a no-op instead of a duplicate row).
--   3. (createdAt DESC, id DESC) index on startups for bounded keyset
--      pagination of the admin queue.
--
-- Hand-authored (NOT applied automatically). Apply with:
--   npx prisma migrate deploy
--   npx prisma generate

-- CreateEnum
CREATE TYPE "AdminLocationState" AS ENUM ('NONE', 'NEEDS_ADMIN_REVIEW', 'ADMIN_SUBMITTED', 'ADMIN_RESOLVED');

-- AlterTable: admin review overlay on the enrichment state machine
ALTER TABLE "startup_location_enrichment" ADD COLUMN "adminState" "AdminLocationState" NOT NULL DEFAULT 'NONE';
ALTER TABLE "startup_location_enrichment" ADD COLUMN "adminResolvedAt" TIMESTAMP(3);
ALTER TABLE "startup_location_enrichment" ADD COLUMN "adminResolvedBy" TEXT;

-- AlterTable: audit trail + idempotency key for manually verified locations
ALTER TABLE "startup_locations" ADD COLUMN "addressHash" TEXT;
ALTER TABLE "startup_locations" ADD COLUMN "verifiedByAdminId" TEXT;
ALTER TABLE "startup_locations" ADD COLUMN "verifiedByAdminEmail" TEXT;

-- CreateIndex (idempotency: same startup + same normalized address → one row;
-- NULL addressHash rows from legacy data are ignored by Postgres unique
-- indexes, so the constraint never fires on pre-existing data)
CREATE UNIQUE INDEX "startup_locations_startupId_addressHash_key" ON "startup_locations"("startupId", "addressHash");

-- CreateIndex (keyset pagination for the admin queue)
CREATE INDEX "startups_createdAt_id_desc_idx" ON "startups"("createdAt" DESC, "id" DESC);
