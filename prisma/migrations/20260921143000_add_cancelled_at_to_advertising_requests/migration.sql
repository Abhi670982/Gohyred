-- AlterTable
ALTER TABLE "advertising_requests" ADD COLUMN IF NOT EXISTS "cancelledAt" TIMESTAMP(3);
