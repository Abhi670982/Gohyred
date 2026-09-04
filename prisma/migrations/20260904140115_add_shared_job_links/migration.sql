-- CreateTable: shared_job_links
-- Stores opaque short-slug → Job.id mappings for gohyred.com/j/<slug> short URLs.
-- Each slug is globally unique (6-char URL-safe base62 string).
-- Old /shared-job/<uuid> URLs continue to work unchanged.

CREATE TABLE "shared_job_links" (
    "id"        TEXT NOT NULL,
    "slug"      TEXT NOT NULL,
    "jobId"     TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "shared_job_links_pkey" PRIMARY KEY ("id")
);

-- CreateIndex: slug is the lookup key — must be unique
CREATE UNIQUE INDEX "shared_job_links_slug_key" ON "shared_job_links"("slug");

-- CreateIndex: allow efficient lookup of all slugs for a given job
CREATE INDEX "shared_job_links_jobId_idx" ON "shared_job_links"("jobId");
