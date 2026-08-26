-- Composite index for the most common /api/jobs query pattern:
-- Company Careers: WHERE source='careers' AND sourceCategory='COMPANY_CAREER'
--                  AND isActive=true ORDER BY postedAtDate DESC LIMIT 20
-- Also covers Job Portals: source + isActive + sourceCategory + postedAtDate
CREATE INDEX "jobs_source_active_category_date_idx"
  ON "jobs" ("source", "isActive", "sourceCategory", "postedAtDate" DESC);
