-- AlterTable
ALTER TABLE "jobs" ADD COLUMN "priorityRank" INTEGER NOT NULL DEFAULT 999;

-- CreateIndex
CREATE INDEX "jobs_priorityRank_idx" ON "jobs"("priorityRank");

-- CreateIndex
CREATE INDEX "jobs_source_isActive_priorityRank_postedAtDate_idx" ON "jobs"("source", "isActive", "priorityRank" DESC, "postedAtDate" DESC);
