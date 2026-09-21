-- CreateEnum
CREATE TYPE "AdvertisingEventType" AS ENUM ('CLICK', 'IMPRESSION');

-- CreateTable
CREATE TABLE "advertising_events" (
    "id" TEXT NOT NULL,
    "adId" TEXT NOT NULL,
    "eventType" "AdvertisingEventType" NOT NULL DEFAULT 'CLICK',
    "placement" TEXT NOT NULL,
    "slot" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "advertising_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex: Total and time-filtered queries
CREATE INDEX "advertising_events_eventType_createdAt_idx" ON "advertising_events"("eventType", "createdAt" DESC);

-- CreateIndex: Per-ad aggregation and filtering
CREATE INDEX "advertising_events_adId_eventType_createdAt_idx" ON "advertising_events"("adId", "eventType", "createdAt" DESC);

-- CreateIndex: Per-placement and per-slot breakdowns (e.g. Map Radar 5 slots)
CREATE INDEX "advertising_events_placement_slot_eventType_createdAt_idx" ON "advertising_events"("placement", "slot", "eventType", "createdAt" DESC);

-- AddForeignKey
ALTER TABLE "advertising_events" ADD CONSTRAINT "advertising_events_adId_fkey" FOREIGN KEY ("adId") REFERENCES "advertising_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;
