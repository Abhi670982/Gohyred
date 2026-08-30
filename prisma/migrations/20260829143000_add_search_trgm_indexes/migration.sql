-- Enable pg_trgm extension for fast substring ILIKE pattern matching
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- GIN Trigram Index on Job Title (for search queries on title)
CREATE INDEX IF NOT EXISTS "jobs_title_trgm_idx" ON "jobs" USING gin ("title" gin_trgm_ops)
WHERE "isActive" = true;

-- GIN Trigram Index on Company Name (for search queries on company)
CREATE INDEX IF NOT EXISTS "jobs_company_trgm_idx" ON "jobs" USING gin ("company" gin_trgm_ops)
WHERE "isActive" = true;

-- GIN Trigram Index on Location (for location & city search queries)
CREATE INDEX IF NOT EXISTS "jobs_location_trgm_idx" ON "jobs" USING gin ("location" gin_trgm_ops)
WHERE "isActive" = true;

-- GIN Trigram Index on City & Country (for structured location filters)
CREATE INDEX IF NOT EXISTS "jobs_city_trgm_idx" ON "jobs" USING gin ("city" gin_trgm_ops)
WHERE "isActive" = true AND "city" IS NOT NULL;

-- GIN Trigram Index on Job Description (for deep keyword matching in descriptions)
CREATE INDEX IF NOT EXISTS "jobs_description_trgm_idx" ON "jobs" USING gin ("description" gin_trgm_ops)
WHERE "isActive" = true AND "description" IS NOT NULL;
