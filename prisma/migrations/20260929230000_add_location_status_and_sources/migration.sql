-- Startup Radar — Add Verified Real Location Status & Real-World Source Enum Values
--
-- Adds the LocationStatus enum ('VERIFIED', 'UNVERIFIED', 'INCOMPLETE', 'NEEDS_REVIEW')
-- and extends LocationSource with ('ADMIN', 'OFFICIAL_WEBSITE', 'OFFICIAL_CONTACT_PAGE', 'GEOCODER').
--
-- Invariants preserved:
--   1. Backward compatibility: default locationStatus is 'UNVERIFIED'.
--   2. No table drops, no column removals.
--   3. Existing coordinates and indexes remain untouched.

-- CreateEnum
CREATE TYPE "LocationStatus" AS ENUM ('VERIFIED', 'UNVERIFIED', 'INCOMPLETE', 'NEEDS_REVIEW');

-- AlterEnum
ALTER TYPE "LocationSource" ADD VALUE IF NOT EXISTS 'ADMIN';
ALTER TYPE "LocationSource" ADD VALUE IF NOT EXISTS 'OFFICIAL_WEBSITE';
ALTER TYPE "LocationSource" ADD VALUE IF NOT EXISTS 'OFFICIAL_CONTACT_PAGE';
ALTER TYPE "LocationSource" ADD VALUE IF NOT EXISTS 'GEOCODER';

-- AlterTable
ALTER TABLE "startup_locations" ADD COLUMN IF NOT EXISTS "locationStatus" "LocationStatus" NOT NULL DEFAULT 'UNVERIFIED';
