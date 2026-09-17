-- CreateEnum
CREATE TYPE "PromotionSlot" AS ENUM ('TOP_SLOT_1', 'TOP_SLOT_2', 'BOTTOM_SLOT_1', 'BOTTOM_SLOT_2', 'BOTTOM_SLOT_3');

-- AlterEnum
ALTER TYPE "AdStatus" ADD VALUE IF NOT EXISTS 'DRAFT';

-- AlterTable
ALTER TABLE "advertising_requests" ADD COLUMN IF NOT EXISTS "slot" "PromotionSlot";

-- CreateIndex
CREATE INDEX IF NOT EXISTS "advertising_requests_slot_status_idx" ON "advertising_requests"("slot", "status");

-- Data Backfill for Existing Promotions
UPDATE "advertising_requests"
SET "slot" = 'TOP_SLOT_1', "status" = 'APPROVED'
WHERE "companyName" ILIKE '%Lenklyst%' AND ("slot" IS NULL OR "slot" != 'TOP_SLOT_1');

UPDATE "advertising_requests"
SET "slot" = 'BOTTOM_SLOT_1', "status" = 'APPROVED'
WHERE "companyName" ILIKE '%The Elites%' AND ("slot" IS NULL OR "slot" != 'BOTTOM_SLOT_1');

