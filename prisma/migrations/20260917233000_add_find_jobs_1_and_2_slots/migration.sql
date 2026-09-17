-- AlterEnum
ALTER TYPE "PromotionSlot" ADD VALUE IF NOT EXISTS 'FIND_JOBS_1';
ALTER TYPE "PromotionSlot" ADD VALUE IF NOT EXISTS 'FIND_JOBS_2';

-- Data Migration: migrate legacy FIND_JOBS assignments to FIND_JOBS_1
UPDATE "advertising_requests" SET "slot" = 'FIND_JOBS_1' WHERE "slot" = 'FIND_JOBS';
