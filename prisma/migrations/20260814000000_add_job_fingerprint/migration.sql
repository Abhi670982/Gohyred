-- AlterTable
ALTER TABLE "jobs" ADD COLUMN     "fingerprint" TEXT;

-- CreateIndex
CREATE INDEX "jobs_fingerprint_idx" ON "jobs"("fingerprint");
