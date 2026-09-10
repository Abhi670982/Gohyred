-- Startup Radar — Company Location Registry
--
-- Adds the company-level location registry that replaces job/city-level
-- geocoding. Startup.latitude/longitude must NEVER be derived from a job's
-- city text; verified physical locations live here instead and Radar reads
-- markers from isRadarEligible rows only.
--
-- Hand-authored (NOT applied automatically). Apply with:
--   npx prisma migrate deploy
--   npx prisma generate

-- CreateEnum
CREATE TYPE "LocationPrecision" AS ENUM ('EXACT_ADDRESS', 'BUILDING_OFFICE', 'POSTAL_CODE', 'CITY', 'REGION', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "LocationSource" AS ENUM ('WEBSITE_JSONLD', 'WEBSITE_HTML', 'MANUAL', 'SELF_SERVE', 'IMPORTED');

-- CreateEnum
CREATE TYPE "EnrichmentStatus" AS ENUM ('PENDING', 'RUNNING', 'SUCCEEDED', 'FAILED');

-- CreateTable
CREATE TABLE "startup_locations" (
    "id" TEXT NOT NULL,
    "startupId" TEXT NOT NULL,
    "address" TEXT,
    "streetAddress" TEXT,
    "city" TEXT,
    "region" TEXT,
    "postalCode" TEXT,
    "country" TEXT NOT NULL DEFAULT 'India',
    "latitude" DOUBLE PRECISION,
    "longitude" DOUBLE PRECISION,
    "source" "LocationSource" NOT NULL DEFAULT 'WEBSITE_HTML',
    "sourceUrl" TEXT,
    "precision" "LocationPrecision" NOT NULL DEFAULT 'UNKNOWN',
    "confidence" DOUBLE PRECISION,
    "verified" BOOLEAN NOT NULL DEFAULT false,
    "isPrimary" BOOLEAN NOT NULL DEFAULT false,
    "isRadarEligible" BOOLEAN NOT NULL DEFAULT false,
    "geocodeError" TEXT,
    "firstSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastVerifiedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "startup_locations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "startup_location_enrichment" (
    "id" TEXT NOT NULL,
    "startupId" TEXT NOT NULL,
    "status" "EnrichmentStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "lastAttemptAt" TIMESTAMP(3),
    "nextAttemptAt" TIMESTAMP(3),
    "website" TEXT,
    "locationsFound" INTEGER NOT NULL DEFAULT 0,
    "locationsRadarEligible" INTEGER NOT NULL DEFAULT 0,
    "lastError" TEXT,
    "lastErrorCategory" TEXT,
    "cooldownReason" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "startup_location_enrichment_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "startup_location_enrichment_startupId_key" ON "startup_location_enrichment"("startupId");

-- CreateIndex
CREATE INDEX "startup_locations_startupId_idx" ON "startup_locations"("startupId");

-- CreateIndex
CREATE INDEX "startup_locations_startupId_isRadarEligible_idx" ON "startup_locations"("startupId", "isRadarEligible");

-- CreateIndex
CREATE INDEX "startup_locations_isRadarEligible_isPrimary_idx" ON "startup_locations"("isRadarEligible", "isPrimary");

-- CreateIndex
CREATE INDEX "startup_locations_verified_precision_idx" ON "startup_locations"("verified", "precision");

-- CreateIndex
CREATE INDEX "startup_location_enrichment_status_nextAttemptAt_idx" ON "startup_location_enrichment"("status", "nextAttemptAt");

-- CreateIndex
CREATE INDEX "startup_location_enrichment_status_idx" ON "startup_location_enrichment"("status");

-- AddForeignKey
ALTER TABLE "startup_locations" ADD CONSTRAINT "startup_locations_startupId_fkey" FOREIGN KEY ("startupId") REFERENCES "startups"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "startup_location_enrichment" ADD CONSTRAINT "startup_location_enrichment_startupId_fkey" FOREIGN KEY ("startupId") REFERENCES "startups"("id") ON DELETE CASCADE ON UPDATE CASCADE;
