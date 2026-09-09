-- Composite index for the optimized /api/jobs non-relevance query path.
-- Covers: WHERE isActive=true AND sourceCategory=X ORDER BY postedAtDate DESC
-- This eliminates the need for a separate sort step after filtering.
-- Cost: minimal write overhead, significant read improvement for the most common query pattern.
CREATE INDEX "jobs_api_jobs_active_category_date_idx"
  ON "jobs"("isActive", "sourceCategory", "postedAtDate" DESC);
